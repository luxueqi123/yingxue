package handler

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"infinite-canvas/backend/internal/model"
)

func TestCreatorMCPHTTPIdentityCanvasAndRevocation(t *testing.T) {
	f := newCommunityHTTPFixture(t, "")
	var created struct {
		Key   model.CreatorAccessKey
		Token string
	}
	communityHTTPData(t, f.request(t, "POST", "/api/creator/access-keys", gin.H{"name": "storyboard editor", "editCanvas": true}, "author", nil), 200, &created)
	if created.Token == "" || created.Key.ID == "" {
		t.Fatal("empty credential")
	}
	list := f.request(t, "GET", "/api/creator/access-keys", nil, "author", nil)
	if list.Code != 200 || strings.Contains(list.Body.String(), created.Token) || strings.Contains(list.Body.String(), "tokenHash") {
		t.Fatal("invalid public key list")
	}
	communityHTTPData(t, f.request(t, "DELETE", "/api/creator/access-keys/"+created.Key.ID, nil, "viewer", nil), 404, nil)
	headers := map[string]string{"Authorization": "Bearer " + created.Token, "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25"}
	rpc := func(method string, params any) json.RawMessage {
		t.Helper()
		rec := f.request(t, "POST", "/api/mcp", gin.H{"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, "", headers)
		var msg struct {
			Result json.RawMessage
			Error  *struct{ Message string }
		}
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &msg) != nil || msg.Error != nil {
			t.Fatalf("%s HTTP %d: %.260s", method, rec.Code, rec.Body.String())
		}
		return msg.Result
	}
	init := rpc("initialize", gin.H{"protocolVersion": "2025-11-25", "capabilities": gin.H{}, "clientInfo": gin.H{"name": "integration", "version": "1"}})
	if !strings.Contains(string(init), "yingxue") {
		t.Fatal("wrong server")
	}
	if !strings.Contains(string(rpc("tools/list", gin.H{})), "quote_media") {
		t.Fatal("missing billing tool")
	}
	communityHTTPData(t, f.request(t, "PATCH", "/api/admin/settings/features", gin.H{"creatorMcpEnabled": false}, "admin", nil), 200, nil)
	communityHTTPData(t, f.request(t, "GET", "/api/creator/access-keys", nil, "author", nil), 403, nil)
	communityHTTPData(t, f.request(t, "POST", "/api/creator/access-keys", gin.H{"name": "disabled"}, "author", nil), 403, nil)
	communityHTTPData(t, f.request(t, "POST", "/api/mcp", gin.H{"jsonrpc": "2.0", "method": "ping", "id": 1}, "", headers), 403, nil)
	var guest struct {
		Features struct {
			CreatorMCPEnabled *bool `json:"creatorMcpEnabled"`
		}
	}
	communityHTTPData(t, f.request(t, "GET", "/api/auth/session", nil, "", nil), 200, &guest)
	if guest.Features.CreatorMCPEnabled == nil || *guest.Features.CreatorMCPEnabled {
		t.Fatal("guest session must advertise that MCP / API is disabled")
	}
	communityHTTPData(t, f.request(t, "PATCH", "/api/admin/settings/features", gin.H{"creatorMcpEnabled": true}, "admin", nil), 200, nil)
	call := func(name string, args any, wantError bool) string {
		t.Helper()
		var result struct {
			IsError bool
			Content []struct{ Text string }
		}
		raw := rpc("tools/call", gin.H{"name": name, "arguments": args})
		if err := json.Unmarshal(raw, &result); err != nil || result.IsError != wantError || len(result.Content) == 0 {
			t.Fatalf("%s: %.360s", name, raw)
		}
		return result.Content[0].Text
	}
	args := gin.H{"canvasId": "mcp-story", "mutationId": "mcp-create-001", "operations": []gin.H{{"type": "create_canvas", "id": "mcp-story", "patch": gin.H{"title": "分镜"}}}}
	call("apply_canvas_operations", args, false)
	call("apply_canvas_operations", args, false)
	if !strings.Contains(call("get_canvas", gin.H{"id": "mcp-story"}, false), "分镜") {
		t.Fatal("canvas not saved")
	}
	project := gin.H{"idempotencyKey": "source-import-01", "title": "MCP 分集", "sourceFormat": "script", "sourceText": "第1集\n她打开门。\n第2集\n春天来了。"}
	call("create_project", project, true)
	communityHTTPData(t, f.request(t, "PATCH", "/api/creator/access-keys/"+created.Key.ID, gin.H{"name": "production", "produce": true}, "author", nil), 200, nil)
	var imported struct{ ProjectID string }
	text := call("create_project", project, false)
	if err := json.Unmarshal([]byte(text), &imported); err != nil || imported.ProjectID == "" || call("create_project", project, false) != text {
		t.Fatalf("project receipt %s: %v", text, err)
	}
	project["title"] = "changed"
	call("create_project", project, true)
	timeline := gin.H{"version": 1, "durationMs": 1000, "tracks": []gin.H{{"id": "visual", "kind": "video"}}, "clips": []gin.H{{"id": "c", "kind": "video", "trackId": "visual", "startMs": 0, "durationMs": 1000, "directMedia": gin.H{"storageKey": "resource:fixture-video", "kind": "video"}}}}
	render := gin.H{"idempotencyKey": "render-project-01", "projectId": imported.ProjectID, "timeline": timeline}
	receipt := call("render_timeline", render, false)
	if !strings.Contains(receipt, "taskId") || call("render_timeline", render, false) != receipt {
		t.Fatal(receipt)
	}
	render["projectId"] = "unknown-project"
	render["idempotencyKey"] = "render-foreign-01"
	call("render_timeline", render, true)
	call("agent_start", gin.H{"canvasId": "mcp-story", "prompt": "整理分镜", "maxMicrocredits": 1000000, "idempotencyKey": "agent-start-01"}, true)
	communityHTTPData(t, f.request(t, "PATCH", "/api/creator/access-keys/"+created.Key.ID, gin.H{"name": "read only"}, "author", nil), 200, nil)
	call("apply_canvas_operations", args, true)
	communityHTTPData(t, f.request(t, "DELETE", "/api/creator/access-keys/"+created.Key.ID, nil, "author", nil), 200, nil)
	if rec := f.request(t, "POST", "/api/mcp", gin.H{"jsonrpc": "2.0", "method": "ping", "id": 1}, "", headers); rec.Code != 401 {
		t.Fatalf("revoked credential HTTP %d", rec.Code)
	}
}
