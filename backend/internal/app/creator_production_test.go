package app

import (
	"errors"
	"testing"

	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

func TestCreatorMCPAgentDelegationChargesKeyAndRequiresApproval(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	s.legacyCloudAgentRootTask = false
	if err := db.Create(&model.CanvasProject{ID: "agent-canvas", UserID: "user", PayloadJSON: `{"nodes":[],"connections":[],"chatSessions":[]}`}).Error; err != nil {
		t.Fatal(err)
	}
	limit := int64(100)
	key, _, err := s.CreateCreatorKey("user", CreatorKeyInput{Name: "studio", Produce: true, EditCanvas: true, Generate: true, LimitMicrocredits: &limit})
	if err != nil {
		t.Fatal(err)
	}
	input := CreatorAgentRequest{IdempotencyKey: "director-task-01", CanvasID: "agent-canvas", Prompt: "整理现有分镜", ChannelID: "channel", ChannelModelKey: "text-test", MaxMicrocredits: 1000000}
	run, err := s.CreatorAgentStart(key, input)
	if err != nil {
		t.Fatal(err)
	}
	again, err := s.CreatorAgentStart(key, input)
	if err != nil || again.ID != run.ID || run.PermissionMode != "request_approval" {
		t.Fatalf("delegation replay %+v %v", again, err)
	}
	_, stored, err := s.cloudAgentTask("user", run.ID)
	if err != nil || stored.Request.WorkspaceAdmin || stored.Request.CreatorKeyID != key.ID {
		t.Fatalf("wrong delegated scope: %v", err)
	}
	other := *key
	other.ID = "other-key"
	if _, err := s.CreatorAgentStatus(&other, run.ID); err == nil {
		t.Fatal("unrelated key read a delegated run")
	}
	child := func(id string) error {
		req := creationTextRequest()
		req.admission = &taskAdmission{ID: id, AgentRunID: run.ID, CreatorKeyID: stored.Request.CreatorKeyID, MaxCharge: 100}
		_, err := s.CreateTask("user", req)
		return err
	}
	if err := child("delegated-one"); err != nil {
		t.Fatal(err)
	}
	if err := child("delegated-two"); !errors.Is(err, repository.ErrCreatorKeyBudget) {
		t.Fatalf("budget %v", err)
	}
	rows, err := s.CreatorKeys("user")
	if err != nil || len(rows) != 1 || rows[0].SpentMicrocredits != 100 {
		t.Fatal(rows, err)
	}
	if err := s.ChangeCreatorKey("user", key.ID, nil); err != nil {
		t.Fatal(err)
	}
	if err := child("delegated-three"); !errors.Is(err, repository.ErrCreatorKeyUnavailable) {
		t.Fatalf("revoked key %v", err)
	}
}
