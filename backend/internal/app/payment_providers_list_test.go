package app

import (
	"encoding/json"
	"path/filepath"
	"slices"
	"testing"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/payment"
	"infinite-canvas/backend/internal/protocol"
	"infinite-canvas/backend/internal/repository"
	paymentplugins "infinite-canvas/backend/payment-plugins"
	_ "modernc.org/sqlite"
)

func newPaymentListService(t testing.TB) (*Service, *gorm.DB) {
	t.Helper()
	db, err := gorm.Open(sqlite.Dialector{DriverName: "sqlite", DSN: ":memory:"}, &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	conn, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	if err := db.AutoMigrate(&model.PaymentProviderConfig{}, &model.PluginPlatformState{}); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	runtime, err := newPluginRuntime(dir)
	if err != nil {
		t.Fatal(err)
	}
	registry, err := payment.NewRegistry(paymentplugins.NewEpayProvider(nil), paymentplugins.NewCloudCatEPayProvider(nil))
	if err != nil {
		t.Fatal(err)
	}
	for _, descriptor := range registry.Descriptors() {
		enabled := descriptor.ID == PaymentProviderEpay
		if err := db.Create(&model.PluginPlatformState{PluginID: descriptor.PluginID, Available: true}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&model.PaymentProviderConfig{ID: newID(), ProviderID: descriptor.ID, PluginID: descriptor.PluginID, Version: 1, Enabled: enabled, ConfigCipher: "{}"}).Error; err != nil {
			t.Fatal(err)
		}
	}
	return &Service{repo: repository.New(db), dataDir: dir, pluginRuntime: runtime, paymentRegistry: registry}, db
}

func TestPaymentProviderListsRefresh(t *testing.T) {
	s, db := newPaymentListService(t)
	actor := &model.User{ID: "buyer"}
	if _, err := s.PaymentProviders(nil); err == nil {
		t.Fatal("anonymous request accepted")
	}
	if _, err := s.AdminPaymentProviders(actor); err == nil {
		t.Fatal("ordinary user accessed provider settings")
	}
	items, err := s.PaymentProviders(actor)
	if err != nil || len(items) != 1 || items[0].ID != PaymentProviderEpay || !slices.Equal(items[0].PaymentMethods, []string{"alipay", "wxpay"}) {
		t.Fatalf("default methods: %+v, %v", items, err)
	}
	config := model.PaymentProviderConfig{ID: newID(), ProviderID: PaymentProviderEpay, PluginID: PaymentPluginEpay, Version: 2, Enabled: true, ConfigCipher: `{"payTypes":"wxpay","settlementCurrency":"USD"}`}
	if err := db.Create(&config).Error; err != nil {
		t.Fatal(err)
	}
	items, err = s.PaymentProviders(actor)
	if err != nil || len(items) != 1 || items[0].SettlementCurrency != "USD" || !slices.Equal(items[0].PaymentMethods, []string{"wxpay"}) {
		t.Fatalf("updated methods: %+v, %v", items, err)
	}
	if err := db.Model(&model.PluginPlatformState{}).Where("plugin_id = ?", PaymentPluginEpay).Update("available", false).Error; err != nil {
		t.Fatal(err)
	}
	if items, err := s.PaymentProviders(actor); err != nil || len(items) != 0 {
		t.Fatalf("unlisted provider: %+v, %v", items, err)
	}
	admin, err := s.AdminPaymentProviders(&model.User{ID: "admin", Role: model.UserRoleAdmin})
	if err != nil || len(admin) != 2 {
		t.Fatalf("admin list: count=%d, %v", len(admin), err)
	}
	for _, item := range admin {
		if item.ID == PaymentProviderEpay && (item.Enabled || !item.ConfigEnabled || item.Version != 2 || item.Values["payTypes"] != "wxpay" || len(item.ConfigFields) == 0) {
			t.Fatal("admin list lost the latest configuration or platform state")
		}
	}
}

func TestPaymentPluginViewsReload(t *testing.T) {
	runtime := &pluginRuntime{registryPath: filepath.Join(t.TempDir(), "registry.json")}
	s := &Service{pluginRuntime: runtime}
	descriptors := []payment.Descriptor{{PluginID: "associated"}}
	manifest := bundledPaymentPluginManifests()[0]
	manifest.Metadata.ID = "extra"
	manifest.Metadata.Enabled = false
	reload := func() {
		t.Helper()
		raw, err := json.Marshal(manifest)
		if err != nil {
			t.Fatal(err)
		}
		if err := runtime.writeRegistry([]pluginRegistryRecord{
			{ID: "extra", Raw: raw, Source: PluginOriginOfficial},
			{ID: "associated", Raw: json.RawMessage(`{"id":"associated"}`)},
			{ID: "unrelated", Raw: json.RawMessage(`{"id":"unrelated"}`)},
		}); err != nil {
			t.Fatal(err)
		}
		if err := runtime.reload(); err != nil {
			t.Fatal(err)
		}
	}
	reload()
	views := s.paymentPluginViews(descriptors)
	if len(s.Plugins()) != 3 || len(views) != 2 || views[0].Manifest.ID != "associated" || views[1].Manifest.ID != "extra" || views[1].Status != "disabled" {
		t.Fatalf("unexpected filtered plugins: %+v", views)
	}
	manifest.Contributes.PaymentProviders = nil
	reload()
	if views := s.paymentPluginViews(descriptors); len(views) != 1 || views[0].Manifest.ID != "associated" {
		t.Fatalf("stale payment contribution: %+v", views)
	}
	// 手工构造的运行时记录没有经过 reload 分类。
	runtime.plugins["manual"] = pluginRecord{Metadata: protocol.Metadata{ID: "manual"}, Status: "disabled"}
	if views := s.paymentPluginViews(descriptors); len(views) != 2 || views[1].Manifest.ID != "manual" {
		t.Fatalf("unclassified plugin dropped: %+v", views)
	}
}

func BenchmarkPaymentProviderList(b *testing.B) {
	s, _ := newPaymentListService(b)
	actor := &model.User{ID: "buyer"}
	b.ReportAllocs()
	for b.Loop() {
		if items, err := s.PaymentProviders(actor); err != nil || len(items) != 1 {
			b.Fatalf("list: count=%d, %v", len(items), err)
		}
	}
}
