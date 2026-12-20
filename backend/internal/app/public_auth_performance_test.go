package app

import (
	"testing"

	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/sms"
)

func publicAuthSMSFixture(t testing.TB) (*Service, *gorm.DB) {
	t.Helper()
	s, db := newPaymentListService(t)
	db.Logger = logger.Default.LogMode(logger.Silent)
	if err := db.AutoMigrate(&model.User{}, &model.SystemSetting{}, &model.SMSChannel{}); err != nil {
		t.Fatal(err)
	}
	for _, row := range []any{
		&model.User{ID: "registered", Username: "member"},
		&model.PluginPlatformState{PluginID: sms.PluginAliyun, Available: true},
		&model.SMSChannel{ID: "test-channel", Enabled: true, Provider: sms.Aliyun, TemplatesJSON: `[{"purpose":"bind"},{"purpose":"login"},{"purpose":"register"}]`},
	} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	record, ok := s.pluginRuntime.plugins[sms.PluginAliyun]
	if !ok {
		t.Fatal("bundled SMS descriptor missing")
	}
	record.Status = "enabled"
	s.pluginRuntime.plugins[sms.PluginAliyun] = record
	s.auth = s.authDomain()
	return s, db
}

func TestPublicAuthSettingsFollowsSMSState(t *testing.T) {
	s, db := publicAuthSMSFixture(t)
	check := func(want bool) {
		t.Helper()
		got, err := s.PublicAuthSettings()
		if err != nil || got.FirstUser || got.SMSBindingAvailable != want {
			t.Fatalf("SMS availability want %v, err=%v", want, err)
		}
	}
	check(true)
	if err := db.Model(&model.PluginPlatformState{}).Where("plugin_id = ?", sms.PluginAliyun).Update("available", false).Error; err != nil {
		t.Fatal(err)
	}
	check(false)
	if err := db.Model(&model.PluginPlatformState{}).Where("plugin_id = ?", sms.PluginAliyun).Update("available", true).Error; err != nil {
		t.Fatal(err)
	}
	check(true)
	record := s.pluginRuntime.plugins[sms.PluginAliyun]
	record.Status = "disabled"
	s.pluginRuntime.plugins[sms.PluginAliyun] = record
	check(false)
}

func TestPublicAuthSettingsReadsOneFreshSettingsSnapshot(t *testing.T) {
	s, db := publicAuthSMSFixture(t)
	// Supplying the title isolates auth queries from the separate brand fallback.
	if err := db.Create(&model.SystemSetting{Key: "registration", ValueJSON: `{"agreementTitle":"Terms"}`}).Error; err != nil {
		t.Fatal(err)
	}
	var reads int
	if err := db.Callback().Query().Before("gorm:query").Register("test:public-settings", func(tx *gorm.DB) {
		if tx.Statement.Table == "system_settings" {
			reads++
		}
	}); err != nil {
		t.Fatal(err)
	}
	first, err := s.PublicAuthSettings()
	if err != nil || first.FirstUser || first.AgreementTitle != "Terms" || reads != 1 {
		t.Fatalf("initial read: queries=%d err=%v", reads, err)
	}
	policy := model.SystemSetting{Key: "auth_verification_policy", ValueJSON: "{"}
	if err := db.Create(&policy).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.PublicAuthSettings(); err == nil || reads != 2 {
		t.Fatalf("malformed fresh policy must fail: queries=%d err=%v", reads, err)
	}
	if err := db.Model(&policy).Update("value_json", "{}").Error; err != nil {
		t.Fatal(err)
	}
	got, err := s.PublicAuthSettings()
	if err != nil || !got.RegistrationWithoutVerificationAllowed || reads != 3 {
		t.Fatalf("fixed policy not visible: queries=%d err=%v", reads, err)
	}
	if err := db.Where("id = ?", "registered").Delete(&model.User{}).Error; err != nil {
		t.Fatal(err)
	}
	got, err = s.PublicAuthSettings()
	if err != nil || !got.FirstUser {
		t.Fatalf("first-user state must stay live: err=%v", err)
	}
}

func BenchmarkPublicAuthSettingsWithSMS(b *testing.B) {
	s, _ := publicAuthSMSFixture(b)
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		view, err := s.PublicAuthSettings()
		if err != nil || !view.SMSBindingAvailable {
			b.Fatalf("SMS availability check failed: %v", err)
		}
	}
}
