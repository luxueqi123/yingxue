package app

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

type CreatorKeyInput struct {
	Name              string `json:"name"`
	EditCanvas        bool   `json:"editCanvas"`
	Generate          bool   `json:"generate"`
	Produce           bool   `json:"produce"`
	LimitMicrocredits *int64 `json:"limitMicrocredits"`
}

var creatorRequestID = regexp.MustCompile(`^[A-Za-z0-9_.:-]{8,128}$`)

func creatorKeyHash(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(sum[:])
}

func validateCreatorKeyInput(req CreatorKeyInput) error {
	if strings.TrimSpace(req.Name) == "" || len([]rune(req.Name)) > 80 {
		return BadAuthRequest("请填写 1 至 80 字的密钥名称")
	}
	if req.LimitMicrocredits != nil && (*req.LimitMicrocredits < 0 || *req.LimitMicrocredits > maxTopupCreditsMicrocredits) {
		return BadAuthRequest("密钥消费上限无效")
	}
	return nil
}

func (s *Service) CreatorKeys(userID string) ([]repository.CreatorAccessKeyView, error) {
	return s.repo.CreatorKeysForUser(userID)
}

func (s *Service) CreateCreatorKey(userID string, req CreatorKeyInput) (*model.CreatorAccessKey, string, error) {
	if err := validateCreatorKeyInput(req); err != nil {
		return nil, "", err
	}
	var raw [32]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return nil, "", err
	}
	secret := "yxk_" + base64.RawURLEncoding.EncodeToString(raw[:])
	key := &model.CreatorAccessKey{ID: newID(), UserID: userID, TokenHash: creatorKeyHash(secret), Name: strings.TrimSpace(req.Name), Generate: req.Generate, Produce: req.Produce, EditCanvas: req.EditCanvas, LimitMicrocredits: req.LimitMicrocredits}
	if err := s.repo.InsertCreatorKey(key); err != nil {
		return nil, "", err
	}
	return key, secret, nil
}

func (s *Service) ChangeCreatorKey(userID, id string, req *CreatorKeyInput) error {
	changes := map[string]any{"revoked_at": time.Now().UTC()}
	if req != nil {
		if err := validateCreatorKeyInput(*req); err != nil {
			return err
		}
		changes = map[string]any{"name": strings.TrimSpace(req.Name), "generate": req.Generate, "produce": req.Produce, "edit_canvas": req.EditCanvas, "limit_microcredits": req.LimitMicrocredits}
	}
	err := s.repo.ChangeCreatorKey(userID, id, changes)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return NotFound("密钥不存在")
	}
	return err
}

func (s *Service) CreatorKeyForBearer(token string) (*model.CreatorAccessKey, error) {
	if len(token) != 47 || !strings.HasPrefix(token, "yxk_") {
		return nil, Unauthorized("需要有效的创作密钥")
	}
	key, err := s.repo.CreatorKeyForToken(creatorKeyHash(token))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, Unauthorized("创作密钥已失效")
	}
	return key, err
}

func (s *Service) CreatorModelCatalog(key *model.CreatorAccessKey) (*ModelCatalogResponse, error) {
	user, err := s.repo.User(key.UserID)
	if err != nil {
		return nil, err
	}
	return s.ModelCatalogForUser(user, nil)
}

type CreatorMediaRequest struct {
	IdempotencyKey  string             `json:"idempotencyKey"`
	MaxMicrocredits int64              `json:"maxMicrocredits"`
	Task            WorkbenchTaskInput `json:"task"`
}

func (s *Service) CreatorMediaQuote(key *model.CreatorAccessKey, input WorkbenchTaskInput) (int64, error) {
	spec, err := s.preparePricedWorkbenchTask(key.UserID, input)
	if err != nil {
		return 0, err
	}
	return spec.Billing.AmountMicrocredits, nil
}

func (s *Service) CreatorGenerate(key *model.CreatorAccessKey, req CreatorMediaRequest) (string, error) {
	if !key.Generate {
		return "", Forbidden("密钥未获生成权限")
	}
	if !creatorRequestID.MatchString(req.IdempotencyKey) || req.MaxMicrocredits < 0 {
		return "", BadAuthRequest("请提供有效的幂等键和本次消费上限")
	}
	encoded, err := json.Marshal(req)
	if err != nil {
		return "", err
	}
	fingerprint := creatorKeyHash(string(encoded))
	existing, err := s.repo.CreatorJob(key.ID, req.IdempotencyKey)
	if err == nil {
		if existing.Fingerprint != fingerprint {
			return "", NewAppError(http.StatusConflict, "重复的幂等键对应不同的生成参数")
		}
		return existing.TaskID, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return "", err
	}
	spec, err := s.preparePricedWorkbenchTask(key.UserID, req.Task)
	if err != nil {
		return "", err
	}
	if spec.Billing.AmountMicrocredits > req.MaxMicrocredits {
		return "", BadAuthRequest("报价超过此次授权的积分上限")
	}
	policy, err := s.RuntimePolicy()
	if err != nil {
		return "", err
	}
	s.storageMu.Lock()
	id, err := s.repo.RunCreatorJob(key.ID, key.UserID, model.CreatorAccessJob{RequestID: req.IdempotencyKey, Fingerprint: fingerprint, TaskID: spec.Task.ID, BillingOrderID: spec.Billing.ID, QuotedMicrocredits: spec.Billing.AmountMicrocredits}, func(tx *repository.Repository) error {
		return createTaskWithStorageQuotaRepository(tx, &spec.Task, &spec.Billing, policy)
	})
	s.storageMu.Unlock()
	switch {
	case errors.Is(err, repository.ErrCreatorKeyBudget), errors.Is(err, repository.ErrCreatorKeyUnavailable):
		return "", Forbidden(err.Error())
	case errors.Is(err, repository.ErrPurchaseIdentity):
		return "", NewAppError(http.StatusConflict, "重复的幂等键对应不同的生成参数")
	case errors.Is(err, repository.ErrInsufficientCredits):
		return "", BadAuthRequest("钱包积分不足")
	case errors.Is(err, repository.ErrActiveTaskLimit):
		return "", BadAuthRequest("同时进行的任务已达上限")
	case err != nil:
		return "", err
	}
	s.wakeTaskDispatcher()
	return id, nil
}
