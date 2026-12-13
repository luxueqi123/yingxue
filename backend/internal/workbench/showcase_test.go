package workbench

import (
	"errors"
	"slices"
	"testing"

	"infinite-canvas/backend/internal/model"
)

type catalogAccessRecorder struct {
	batches  [][]string
	singles  []string
	failID   string
	batchErr error
}

func (r *catalogAccessRecorder) WorkbenchCatalogCovers(ids []string) (map[string]string, error) {
	r.batches = append(r.batches, slices.Clone(ids))
	return map[string]string{"shared": "/public/shared.jpg"}, r.batchErr
}

func (r *catalogAccessRecorder) WorkbenchResourceAccess(id string) (string, error) {
	r.singles = append(r.singles, id)
	if id == r.failID {
		return "", errors.New("media unavailable")
	}
	return "/checked/" + id, nil
}

func TestShowcaseIssuesOnlyPublishedVideoCovers(t *testing.T) {
	s, db, _ := newWorkbenchTest(t)
	tools := []model.WorkbenchTool{
		{ID: "ordinary", Name: "A", Kind: KindVideo, Enabled: true, CoverResourceID: "irrelevant"},
		{ID: "with-preview", Name: "B", Kind: KindVideo, Enabled: true, CoverResourceID: "shared", GuideJSON: `{"resultExample":{"videoResourceId":"preview"}}`},
		{ID: "unpublished", Name: "C", Kind: KindVideo, CoverResourceID: "disabled"},
		{ID: "library", Name: "D", Kind: KindVideo, Enabled: true, CreatedBy: CatalogOwner, CoverResourceID: "unused", GuideJSON: `{"videoTemplate":{"clips":[{"videoUrl":"/original.mp4","coverUrl":"/original.jpg"}]}}`},
	}
	if err := db.Create(&tools).Error; err != nil {
		t.Fatal(err)
	}
	r := &catalogAccessRecorder{failID: "irrelevant"}
	s.access = r
	cards, err := s.Showcase(KindVideo, true)
	if err != nil || len(cards) != 2 || cards[0].ID != "library" || cards[0].CoverURL != "/original.jpg" || cards[1].ID != "with-preview" || cards[1].CoverURL != "/public/shared.jpg" || cards[1].VideoURL != "/checked/preview" {
		t.Fatalf("unexpected published cards %#v, err %v", cards, err)
	}
	if len(r.batches) != 1 || !slices.Equal(r.batches[0], []string{"shared"}) || !slices.Equal(r.singles, []string{"preview"}) {
		t.Fatalf("unexpected media requests %#v", r)
	}
	if _, err := s.Showcase(KindVideo, false); err == nil {
		t.Fatal("regular toolbox lost its cover access check")
	}
	r.failID = "preview"
	if _, err := s.Showcase(KindVideo, true); err == nil {
		t.Fatal("selected preview must propagate access failure")
	}
	r.failID = ""
	r.batchErr = errors.New("cover query failed")
	if _, err := s.Showcase(KindVideo, true); !errors.Is(err, r.batchErr) {
		t.Fatalf("cover query failure not propagated: %v", err)
	}
	r.batchErr = nil
	if err := db.Model(&model.WorkbenchTool{}).Where("id = ?", "ordinary").Update("guide_json", "{").Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.Showcase(KindVideo, true); err == nil {
		t.Fatal("malformed template settings must not be treated as a hidden card")
	}
}

func TestWorkbenchPublicToolsUsesVerifiedCoversOnly(t *testing.T) {
	s, db, _ := newWorkbenchTest(t)
	tools := []model.WorkbenchTool{
		{ID: "catalog", Kind: KindImage, Name: "A", Enabled: true, CoverResourceID: "shared", IconResourceID: "icon"},
		{ID: "admin", Kind: KindImage, Name: "B", Enabled: true, CoverResourceID: "custom"},
	}
	if err := db.Create(&tools).Error; err != nil {
		t.Fatal(err)
	}
	r := &catalogAccessRecorder{}
	s.access = r
	rows, err := s.PublicTools(KindImage)
	if err != nil || len(rows) != 2 || rows[0].CoverURL != "/public/shared.jpg" || rows[0].IconURL != "/checked/icon" || rows[1].CoverURL != "/checked/custom" {
		t.Fatalf("unexpected catalog %#v, err %v", rows, err)
	}
	if len(r.batches) != 1 || !slices.Equal(r.batches[0], []string{"shared", "custom"}) || !slices.Equal(r.singles, []string{"icon", "custom"}) {
		t.Fatalf("unexpected media requests %#v", r)
	}
	r.failID = "custom"
	if _, err := s.PublicTools(KindImage); err == nil {
		t.Fatal("selected cover must propagate access failure")
	}
}
