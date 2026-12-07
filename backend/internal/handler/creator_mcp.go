package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/service"
)

type creatorMCPIdentity struct{}

func registerCreatorMCP(api *gin.RouterGroup, svc *service.Service) {
	keys := api.Group("/creator/access-keys", RequireFeature(svc, service.FeatureCreatorMCP))
	keys.GET("", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		rows, err := svc.CreatorKeys(user.ID)
		if err != nil {
			failService(c, err)
			return
		}
		c.Header("Cache-Control", "no-store")
		ok(c, gin.H{"items": rows})
	})
	save := func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if !enforceRateLimit(c, "creator-keys:"+user.ID, 30, time.Hour) {
			return
		}
		var input service.CreatorKeyInput
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
		if err := decodeWorkbenchJSON(c, &input); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		c.Header("Cache-Control", "no-store")
		if id := c.Param("id"); id != "" {
			if err := svc.ChangeCreatorKey(user.ID, id, &input); err != nil {
				failService(c, err)
				return
			}
			ok(c, gin.H{"saved": true})
			return
		}
		key, token, err := svc.CreateCreatorKey(user.ID, input)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"key": key, "token": token})
	}
	keys.POST("", save)
	keys.PATCH("/:id", save)
	keys.DELETE("/:id", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if err = svc.ChangeCreatorKey(user.ID, c.Param("id"), nil); err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"revoked": true})
	})
	server := mcp.NewServer(&mcp.Implementation{Name: "yingxue", Version: "1"}, nil)
	registerCreatorTools(server, svc)
	endpoint := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true})
	api.Match([]string{"POST", "GET", "DELETE"}, "/mcp", func(c *gin.Context) {
		if origin := c.GetHeader("Origin"); origin != "" {
			u, err := url.Parse(origin)
			if err != nil || !strings.EqualFold(u.Host, c.Request.Host) || (u.Scheme != "http" && u.Scheme != "https") {
				c.AbortWithStatus(http.StatusForbidden)
				return
			}
		}
		if err := svc.RequireFeature(service.FeatureCreatorMCP); err != nil {
			failService(c, err)
			return
		}
		scheme, token, _ := strings.Cut(c.GetHeader("Authorization"), " ")
		if !strings.EqualFold(scheme, "Bearer") {
			token = ""
		}
		key, err := svc.CreatorKeyForBearer(token)
		if err != nil {
			var appErr *service.AppError
			if errors.As(err, &appErr) && appErr.Status == 401 {
				c.Header("WWW-Authenticate", `Bearer realm="yingxue"`)
			}
			failService(c, err)
			return
		}
		if !enforceRateLimit(c, "creator-mcp:"+key.ID, 120, time.Minute) {
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 256<<10)
		c.Header("Cache-Control", "no-store")
		endpoint.ServeHTTP(c.Writer, c.Request.WithContext(context.WithValue(c.Request.Context(), creatorMCPIdentity{}, key)))
	})
}

func creatorTool[In any](server *mcp.Server, name, description string, run func(*model.CreatorAccessKey, In) (any, error)) {
	mcp.AddTool(server, &mcp.Tool{Name: name, Description: description}, func(ctx context.Context, _ *mcp.CallToolRequest, input In) (*mcp.CallToolResult, any, error) {
		key, ok := ctx.Value(creatorMCPIdentity{}).(*model.CreatorAccessKey)
		if !ok {
			return nil, nil, errors.New("需要创作密钥")
		}
		out, err := run(key, input)
		if err != nil {
			var appErr *service.AppError
			if errors.As(err, &appErr) {
				return nil, nil, errors.New(appErr.Message)
			}
			return nil, nil, errors.New("请求未完成，请核对参数或稍后重试")
		}
		payload, err := json.Marshal(out)
		if err != nil {
			return nil, nil, err
		}
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(payload)}}}, nil, nil
	})
}

func registerCreatorTools(server *mcp.Server, s *service.Service) {
	type empty struct{}
	type idInput struct {
		ID string `json:"id"`
	}
	creatorTool(server, "list_tools_catalog", "List published creative templates with their tool and preset IDs.", func(_ *model.CreatorAccessKey, _ empty) (any, error) { return s.WorkbenchShowcase() })
	creatorTool(server, "list_models", "List the account's available model capabilities and prices.", func(k *model.CreatorAccessKey, _ empty) (any, error) { return s.CreatorModelCatalog(k) })
	creatorTool(server, "list_canvases", "List your personal canvases. Pages hold up to 50 items.", func(k *model.CreatorAccessKey, q struct {
		Page   int    `json:"page,omitempty"`
		Search string `json:"search,omitempty"`
	}) (any, error) {
		return s.UserCanvasProjectsPage(k.UserID, max(1, q.Page), 50, "", q.Search, "")
	})
	creatorTool(server, "get_canvas", "Read one of your canvases, including its nodes, connections and revision.", func(k *model.CreatorAccessKey, q idInput) (any, error) { return s.UserCanvasProject(k.UserID, q.ID) })
	creatorTool(server, "get_task", "Read the status and results of one of your generation tasks.", func(k *model.CreatorAccessKey, q idInput) (any, error) { return s.Task(k.UserID, q.ID) })
	creatorTool(server, "create_project", "Import a novel, script or storyboard into a new short-drama draft. Headings such as 第1集 or Chapter 1 separate episodes. A retry with the same idempotencyKey returns the same project. No model runs on import.", func(k *model.CreatorAccessKey, q service.CreatorProjectRequest) (any, error) {
		id, err := s.CreatorProject(k, q)
		return gin.H{"projectId": id}, err
	})
	creatorTool(server, "render_timeline", "Render a saved project's timeline with FFmpeg. Use tracks and clips with directMedia.storageKey set to resource:<owned media id>, and times in milliseconds. Poll get_task for the output.", func(k *model.CreatorAccessKey, q service.CreatorRenderRequest) (any, error) {
		id, err := s.CreatorRender(k, q)
		return gin.H{"taskId": id}, err
	})
	creatorTool(server, "agent_start", "Delegate a turn to the site's creative agent on your saved canvas. Requires production, canvas editing and generation. The run and key spending limits both apply. Review requested edits in the canvas.", func(k *model.CreatorAccessKey, q service.CreatorAgentRequest) (any, error) {
		run, err := s.CreatorAgentStart(k, q)
		if err != nil {
			return nil, err
		}
		return gin.H{"runId": run.ID, "status": run.Status, "canvasId": run.CanvasID}, nil
	})
	creatorTool(server, "agent_status", "Read the progress, answer and approval requests of a turn delegated with this key.", func(k *model.CreatorAccessKey, q idInput) (any, error) {
		return s.CreatorAgentStatus(k, q.ID)
	})
	type media struct {
		Task service.WorkbenchTaskInput `json:"task"`
	}
	creatorTool(server, "quote_media", "Quote an image or video before generation. One credit is 1,000,000 microcredits.", func(k *model.CreatorAccessKey, q media) (any, error) {
		v, e := s.CreatorMediaQuote(k, q.Task)
		return gin.H{"microcredits": v}, e
	})
	creatorTool(server, "generate_media", "Queue a priced image or video using a template, idempotency key and maximum spend in microcredits.", func(k *model.CreatorAccessKey, q service.CreatorMediaRequest) (any, error) {
		id, e := s.CreatorGenerate(k, q)
		return gin.H{"taskId": id}, e
	})
	type edit struct {
		CanvasID     string           `json:"canvasId"`
		MutationID   string           `json:"mutationId"`
		BaseRevision *int64           `json:"baseRevision,omitempty"`
		Operations   []map[string]any `json:"operations"`
	}
	creatorTool(server, "apply_canvas_operations", "Create or edit a canvas with the native canvas operations API. Reuse mutationId on retries. Start a new canvas with create_canvas; add nodes and connections to build storyboards.", func(k *model.CreatorAccessKey, q edit) (any, error) {
		if !k.EditCanvas {
			return nil, service.Forbidden("密钥未获画布编辑权限")
		}
		if err := s.RequireStorageWritable(k.UserID); err != nil {
			return nil, err
		}
		if len(q.MutationID) < 8 || len(q.MutationID) > 128 || len(q.Operations) == 0 || len(q.Operations) > 200 {
			return nil, service.BadAuthRequest("请提供有效的变更标识及 1 至 200 个画布操作")
		}
		req := service.CanvasOperationsRequest{MutationID: q.MutationID, BaseRevision: q.BaseRevision}
		data, err := json.Marshal(q.Operations)
		if err != nil {
			return nil, err
		}
		if err = json.Unmarshal(data, &req.Operations); err != nil {
			return nil, service.BadAuthRequest("画布操作格式无效")
		}
		return s.ApplyUserCanvasOperations(k.UserID, q.CanvasID, req)
	})
}
