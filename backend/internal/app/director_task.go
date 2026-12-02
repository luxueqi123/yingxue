package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/director"
	"infinite-canvas/backend/internal/model"
)

const (
	directorCreate = "director_scene"
	directorPlan   = "director_plan"
)

func isDirectorOperation(op string) bool { return op == directorCreate || op == directorPlan }

type directorTaskSpec struct {
	Protocol string           `json:"protocol"`
	SceneID  string           `json:"sceneId"`
	Digest   string           `json:"digest,omitempty"`
	Actors   []director.Actor `json:"actors,omitempty"`
}

type directorDeliveryError struct{ error }

func (e directorDeliveryError) Unwrap() error { return e.error }

type directorCanvas struct {
	PrevisScenes []struct {
		ID       string          `json:"id"`
		Director json.RawMessage `json:"director"`
	} `json:"previsScenes"`
	Nodes []struct {
		ID, Type, Title string
		Metadata        struct {
			PrevisSceneID string `json:"previsSceneId"`
			Content       string `json:"content"`
			Storyboard    struct {
				Rows []map[string]any `json:"rows"`
			} `json:"storyboard"`
		} `json:"metadata"`
	} `json:"nodes"`
	Connections []struct{ FromNodeID, ToNodeID string } `json:"connections"`
}

var directorActorID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,80}$`)

func (s *Service) QuoteDirectorTask(userID string, req CreateTaskRequest) (*LogicalModelQuote, error) {
	if !isDirectorOperation(req.Operation) {
		return nil, BadAuthRequest("请选择导演台生成或修改计划")
	}
	prepared := &creationTaskPreparation{}
	req.creationPrepare = prepared
	_, err := s.CreateTask(userID, req)
	if err != nil {
		return nil, err
	}
	if prepared.Order == nil {
		return &LogicalModelQuote{BillingMode: "fixed_request", Quantity: 1}, nil
	}
	return quoteFromOrder(req.LogicalModelID, prepared.Order, tokenBillingEstimate{}), nil
}

func authorizeDirectorCharge(task *model.Task, order *model.BillingOrder, maximum *int64) error {
	if maximum == nil || *maximum < 0 {
		return BadAuthRequest("请先确认导演台模型报价")
	}
	if order == nil {
		return nil
	}
	if order.Capability != "text" || (order.BillingMode != "token" && order.BillingMode != "fixed_request") {
		return BadAuthRequest("请选择按次或 Token 计费的文本模型")
	}
	if order.AmountMicrocredits > *maximum {
		return BadAuthRequest("导演台报价已变，请重新确认后提交")
	}
	task.AuthorizedChargeMicrocredits = order.AmountMicrocredits
	order.ChargeLimitSet = true
	order.ChargeLimitMicrocredits = order.AmountMicrocredits
	return nil
}

func (s *Service) prepareDirectorTask(userID string, req CreateTaskRequest, input map[string]any) (map[string]any, error) {
	if req.Type != "canvas_text" || input["mode"] != "text" || req.ProjectID == "" || len(req.Prompt) == 0 || utf8.RuneCountInString(req.Prompt) > 2000 {
		return nil, BadAuthRequest("导演台需要选择画布，并填写不超过 2000 字的描述")
	}
	p := stringField(input, "protocol")
	if p != "previs-v2" && (p != "previs-v2-edit" || req.Operation != directorPlan) {
		return nil, BadAuthRequest("导演台仅支持预演 v2 计划或对已有计划的修改")
	}
	cfg, _ := input["config"].(map[string]any)
	channel, modelKey := stringField(cfg, "channelId"), stringField(cfg, "model")
	if req.LogicalModelID == "" && (channel == "" || modelKey == "") {
		return nil, BadAuthRequest("请选择可报价的系统文本模型")
	}
	project, err := s.repo.CanvasProjectForUser(userID, req.ProjectID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("画布不存在")
	}
	if err != nil {
		return nil, err
	}
	spec := directorTaskSpec{Protocol: p}
	modelContext := map[string]any{}
	if req.Operation == directorCreate {
		spec.SceneID = newID()
		if raw, supplied := input["actors"]; supplied {
			encoded, err := json.Marshal(raw)
			if err != nil || json.Unmarshal(encoded, &spec.Actors) != nil || len(spec.Actors) < 1 || len(spec.Actors) > 16 {
				return nil, BadAuthRequest("预演选角需要 1 到 16 个角色")
			}
			names, ids := map[string]bool{}, map[string]bool{}
			for _, actor := range spec.Actors {
				if !directorActorID.MatchString(actor.ID) || actor.Name == "" || strings.TrimSpace(actor.Name) != actor.Name || utf8.RuneCountInString(actor.Name) > 160 || names[actor.Name] || ids[actor.ID] {
					return nil, BadAuthRequest("预演角色名称或标识无效或重复")
				}
				names[actor.Name], ids[actor.ID] = true, true
			}
			modelContext["actors"] = spec.Actors
		}
	} else {
		spec.SceneID = stringField(input, "directorSceneId")
		var canvas directorCanvas
		if err := json.Unmarshal([]byte(project.PayloadJSON), &canvas); err != nil {
			return nil, err
		}
		_, payload, err := canvas.scene(spec.SceneID)
		if err != nil {
			return nil, err
		}
		supplied, _ := input["directorSnapshot"].(map[string]any)
		if !reflect.DeepEqual(supplied, payload) {
			return nil, BadAuthRequest("导演台场景已变化，请保存后重新报价")
		}
		if p == "previs-v2-edit" && payload["previs"] == nil {
			return nil, BadAuthRequest("当前场景没有可修改的预演计划")
		}
		spec.Digest = directorSceneDigest(payload)
		modelContext["scene"] = directorModelScene(payload)
		sources, err := canvas.sourceTexts(stringField(input, "directorNodeId"), spec.SceneID, stringField(input, "sourceNodeId"), stringField(input, "sourceRowId"))
		if err != nil {
			return nil, err
		}
		if len(sources) > 0 {
			modelContext["sources"] = sources
		}
	}
	contextJSON, err := json.Marshal(modelContext)
	if err != nil {
		return nil, err
	}
	if len(contextJSON) > 128<<10 {
		return nil, BadAuthRequest("导演台上下文过大，请选择单个分镜或精简场景")
	}
	systemPrompt := directorSystemInstructions(p) + "\n当前场景与剧本资料：\n" + string(contextJSON)
	config := map[string]any{"systemPrompt": systemPrompt}
	if channel != "" {
		config["channelId"], config["model"] = channel, modelKey
	}
	return map[string]any{"mode": "text", "config": config, "prompt": strings.TrimSpace(req.Prompt), "director": spec, "textOptions": map[string]any{"stream": false}}, nil
}

func (canvas directorCanvas) scene(id string) (json.RawMessage, map[string]any, error) {
	for _, scene := range canvas.PrevisScenes {
		if scene.ID != id || id == "" {
			continue
		}
		var obj map[string]any
		if err := json.Unmarshal(scene.Director, &obj); err != nil || obj["id"] != id || obj["version"] != float64(1) {
			return nil, nil, BadAuthRequest("画布尚未保存有效的导演台场景")
		}
		return scene.Director, obj, nil
	}
	return nil, nil, NotFound("画布中没有该导演台场景")
}

func directorSceneDigest(scene map[string]any) string {
	// The map was parsed from JSON. Canonical key order avoids conflicts on whitespace-only saves.
	raw, _ := json.Marshal(scene)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func directorFields(row map[string]any, names ...string) map[string]any {
	out := map[string]any{}
	for _, k := range names {
		if v, ok := row[k]; ok {
			out[k] = v
		}
	}
	return out
}

// Only staging data needed by the model is sent to the provider. Project media URLs stay in the canvas.
func directorModelScene(scene map[string]any) map[string]any {
	out := directorFields(scene, "id", "title", "activeShotId")
	var actors []any
	objects, _ := scene["objects"].([]any)
	for _, v := range objects {
		obj, _ := v.(map[string]any)
		if obj["kind"] == "actor" {
			actors = append(actors, directorFields(obj, "id", "name", "transform"))
		}
	}
	out["actors"] = actors
	previs, _ := scene["previs"].(map[string]any)
	if previs != nil {
		sequence := directorFields(previs, "revision", "fps", "sceneTemplateId")
		for key, fields := range map[string][]string{
			"actions":  {"id", "actorId", "kind", "startFrame", "endFrameExclusive", "pathId", "destinationAnchor", "seatAnchor"},
			"segments": {"id", "targetIds", "move", "side", "framing", "startFrame", "endFrameExclusive", "endRule", "transitionIn", "transitionFrames", "legacyShotId"},
			"paths":    {"id", "ownerId", "space", "points", "timingPolicy"},
		} {
			items, _ := previs[key].([]any)
			filtered := make([]any, 0, len(items))
			for _, item := range items {
				row, _ := item.(map[string]any)
				filtered = append(filtered, directorFields(row, fields...))
			}
			sequence[key] = filtered
		}
		out["previs"] = sequence
	}
	return out
}

func (c directorCanvas) sourceTexts(nodeID, sceneID, sourceID, rowID string) ([]any, error) {
	ids := map[string]bool{}
	if nodeID != "" {
		linked := false
		for _, node := range c.Nodes {
			if node.ID == nodeID && node.Metadata.PrevisSceneID == sceneID {
				linked = true
				break
			}
		}
		if !linked {
			return nil, BadAuthRequest("导演台节点不属于当前场景")
		}
	}
	if sourceID != "" {
		ids[sourceID] = true
	} else if nodeID != "" {
		ids[nodeID] = true
		for depth := 0; depth < 8; depth++ {
			next := []string{}
			for _, edge := range c.Connections {
				if ids[edge.ToNodeID] && !ids[edge.FromNodeID] {
					next = append(next, edge.FromNodeID)
				}
			}
			if len(next) == 0 {
				break
			}
			for _, id := range next {
				ids[id] = true
			}
		}
		delete(ids, nodeID)
	}
	var texts []any
	foundSource, foundRow := sourceID == "", rowID == ""
	for _, node := range c.Nodes {
		if !ids[node.ID] || !slices.Contains([]string{"script", "text"}, node.Type) {
			continue
		}
		foundSource = true
		source := map[string]any{"id": node.ID, "title": node.Title}
		if rowID == "" && node.Metadata.Content != "" {
			source["text"] = node.Metadata.Content
		}
		var rows []any
		for _, row := range node.Metadata.Storyboard.Rows {
			if rowID != "" && row["id"] != rowID {
				continue
			}
			foundRow = true
			rows = append(rows, directorFields(row, "id", "shotNumber", "plotDescription", "shotSize", "cameraMovement", "dialogue", "duration", "visualDescription"))
		}
		if len(rows) > 0 {
			source["rows"] = rows
		}
		texts = append(texts, source)
	}
	if !foundSource || !foundRow {
		return nil, BadAuthRequest("所选剧本节点或分镜已不存在")
	}
	return texts, nil
}

func directorSystemInstructions(protocol string) string {
	if protocol == "previs-v2-edit" {
		return `按用户指令修改既有 3D 预演。只输出单个 JSON 对象，不输出 Markdown。结构 {"schemaVersion":2,"kind":"previsEdit","baseRevision":当前 revision,"intents":[...],"warnings":[]}。只引用已存在的 ID。每条 intent 有 op，只允许 setSegmentBoundary(leftSegmentId,rightSegmentId,frame)、setCameraIntent(segmentId,可选 move/side/framing/transitionIn/transitionFrames)、setCameraTarget(segmentId,targetIds)、addPathPoint(pathId,position)、movePathPoint(pathId,pointId,position)、setPathTiming(actionId,可选 startFrame/endFrameExclusive/timingPolicy)。不得修改旧式 legacy 段或重复编辑同一属性。move 为 fixed/follow/push/pull/orbit/crane，side 为 front/back/left/right，framing 为 full/half/face/group/wide，transitionIn 为 cut/continuous。地面路径坐标 [x,0,z]。不要输出场景、素材地址、代码或额外字段。`
	}
	return `根据剧本与镜头语言生成可编译的 3D 预演，只输出单个 JSON 对象，不输出 Markdown。结构 {"schemaVersion":2,"sceneTemplateId":"模板 ID","fps":24,"actors":[{"id":"唯一ID","name":"角色名"}],"actions":[],"segments":[{"id":"shot1","targetIds":["角色ID"],"move":"fixed","framing":"half","range":[0,48],"transitionIn":"cut"}],"warnings":[]}。给定演员时，id 与姓名必须全部原样保留。未指定时生成 1–16 个演员。fps 为 24/25/30。镜头从 0 开始且首尾相接，最多 60 秒；move 为 fixed/follow/push/pull/orbit/crane，framing 为 full/half/face/group/wide，side 可选 front/back/left/right。动作字段为 id,actorId,kind,startFrame,endFrameExclusive；kind 为 idle/walk/run/turn/sit。走跑必须带有效地面 destinationAnchor，坐下必须带 seatAnchor。轨迹避开障碍。不要输出代码、链接或额外字段。模板与允许锚点：` + director.Templates
}

func (s *Service) directorResult(ctx context.Context, task model.Task, spec *directorTaskSpec, result map[string]any) (map[string]any, error) {
	if spec == nil {
		return nil, errors.New("导演台任务缺少固定的生成协议")
	}
	raw := json.RawMessage(strings.TrimSpace(stringField(result, "text")))
	if len(raw) == 0 || len(raw) > 192<<10 || !json.Valid(raw) {
		return nil, errors.New("模型未返回有效的预演 JSON")
	}
	request := director.Request{Protocol: spec.Protocol, SceneID: spec.SceneID, Actors: spec.Actors, Value: raw}
	if task.Operation == directorPlan {
		project, err := s.repo.CanvasProjectForUser(task.UserID, task.ProjectID)
		if err != nil {
			return nil, err
		}
		var canvas directorCanvas
		if err := json.Unmarshal([]byte(project.PayloadJSON), &canvas); err != nil {
			return nil, err
		}
		scene, parsed, err := canvas.scene(spec.SceneID)
		if err != nil {
			return nil, err
		}
		if directorSceneDigest(parsed) != spec.Digest {
			return nil, errors.New("生成期间导演台已修改，请按最新场景重新提交")
		}
		request.Scene = scene
	}
	if err := director.Validate(ctx, request); err != nil {
		return nil, err
	}
	key := "plan"
	if spec.Protocol == "previs-v2-edit" {
		key = "edit"
	}
	delete(result, "text")
	result["sceneId"], result[key] = spec.SceneID, raw
	return result, nil
}
