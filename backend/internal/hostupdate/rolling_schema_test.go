package hostupdate

import (
	"context"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"
)

func TestRollingSchemaAllowsOnlyRehearsedCandidate(t *testing.T) {
	const digest = "sha256:498273b9e1cc8b63b04883926211055a776febc9ad1e3dda3e41037cbc4d4553"
	release := Release{Version: "v2026.11.25-yingxue.278", Manifest: &releaseManifest{
		Revision: "674acdf7fb44b2f559fc25f2ba478eab615f5e3a", BackendDigest: digest,
	}}
	images := deploymentImages{backend: "ghcr.io/luxueqi123/open-ai-canvas-backend@" + digest}
	for _, c := range []struct {
		name         string
		status       string
		pinned       bool
		wantMigrate  bool
		wantCommands []string
	}{
		{"rehearsed", `{"current":118,"expected":119,"yingceCurrent":4,"yingceExpected":4,"ready":false}`, true, true, []string{"verify", "status"}},
		{"wrong schema", `{"current":117,"expected":119,"yingceCurrent":4,"yingceExpected":4,"ready":false}`, true, false, []string{"verify", "status"}},
		{"wrong image", "", false, false, []string{"verify"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			manager := sourceManager(t)
			var commands []string
			manager.runner = sourceRunner(func(_ context.Context, _ string, args, _ []string, output, _ io.Writer) error {
				command := args[len(args)-1]
				commands = append(commands, command)
				if command == "verify" {
					return errors.New("schema mismatch")
				}
				_, err := io.WriteString(output, c.status)
				return err
			})
			selected := images
			if !c.pinned {
				selected.backend = "ghcr.io/luxueqi123/open-ai-canvas-backend:test"
			}
			migrate, err := manager.checkRollingSchema(manager.composePath(), release, selected)
			if (migrate == rollingSchemaArchive) != c.wantMigrate || (err == nil) != c.wantMigrate || !reflect.DeepEqual(commands, c.wantCommands) {
				t.Fatalf("migration=%v error=%v commands=%v", migrate, err, commands)
			}
		})
	}
}

func TestRollingSchemaV190RequiresTheRehearsedArtifact(t *testing.T) {
	digest := "sha256:" + strings.Repeat("c", 64)
	release := Release{Version: "v2026.11.30-yingxue.940", Manifest: &releaseManifest{
		Version: "v2026.11.30-yingxue.940", UpstreamVersion: "v1.9.0",
		Revision: strings.Repeat("a", 40), BackendDigest: digest, WebDigest: digest, AgentDigest: digest, RollingProtocol: 1,
	}}
	images := deploymentImages{backend: "ghcr.io/luxueqi123/open-ai-canvas-backend@" + digest}
	for _, tc := range []struct {
		name, approval, status string
		want                   rollingSchemaChange
	}{
		{"exact image and ledger", digest, `{"current":119,"expected":128,"yingceCurrent":4,"yingceExpected":4}`, rollingSchemaV190},
		{"missing rehearsal", "", "", rollingSchemaUnchanged},
		{"different candidate", "sha256:" + strings.Repeat("b", 64), "", rollingSchemaUnchanged},
		{"different ledger", digest, `{"current":119,"expected":129,"yingceCurrent":4,"yingceExpected":4}`, rollingSchemaUnchanged},
		{"different Yingce ledger", digest, `{"current":119,"expected":128,"yingceCurrent":3,"yingceExpected":4}`, rollingSchemaUnchanged},
	} {
		t.Run(tc.name, func(t *testing.T) {
			manager := sourceManager(t)
			manager.config.Repository, manager.config.UpstreamRepository = "luxueqi123/yingxue", "ddcat-ai/open-ai-canvas"
			manager.config.RehearsedV190Digest = tc.approval
			manager.runner = sourceRunner(func(_ context.Context, _ string, args, _ []string, output, _ io.Writer) error {
				if args[len(args)-1] == "verify" {
					return errors.New("schema mismatch")
				}
				if tc.status == "" {
					t.Fatal("unrehearsed candidate reached schema status")
				}
				_, err := io.WriteString(output, tc.status)
				return err
			})
			change, err := manager.checkRollingSchema(manager.composePath(), release, images)
			if change != tc.want || (err == nil) != (tc.want == rollingSchemaV190) {
				t.Fatalf("migration=%v error=%v", change, err)
			}
		})
	}
}

func TestAutomaticRollingSchemaUsesExactPublishedImagePlan(t *testing.T) {
	const version = "v2026.12.1-yingxue.910"
	digest := "sha256:" + strings.Repeat("c", 64)
	manager := sourceManager(t)
	manager.config.Repository, manager.config.UpstreamRepository = "luxueqi123/yingxue", "ddcat-ai/open-ai-canvas"
	release := Release{Version: version, Manifest: &releaseManifest{
		Version: version, UpstreamVersion: "v1.9.1", Revision: strings.Repeat("a", 40),
		BackendDigest: digest, WebDigest: digest, AgentDigest: digest, RollingProtocol: 1, RollingMigrationProtocol: 1,
	}}
	images := (Sources{ImageSource: "nju"}).releaseImages(manager.config.Repository, release)
	var planCalls int
	manager.runner = sourceRunner(func(_ context.Context, _ string, args, _ []string, output, _ io.Writer) error {
		switch args[len(args)-1] {
		case "verify":
			return errors.New("schema upgrade needed")
		case "rolling-plan":
			planCalls++
			_, err := io.WriteString(output, `{"from":{"main":128,"yingce":4},"to":{"main":129,"yingce":4},"main":[{"version":129,"name":"next_additive_change","checksum":"sha256:fixture"}],"yingce":[]}`)
			return err
		default:
			t.Fatalf("unexpected command: %v", args)
			return nil
		}
	})
	change, err := manager.checkRollingSchema(manager.composePath(), release, images)
	if change != rollingSchemaAutomatic || err != nil {
		t.Fatalf("automatic schema selection = %v, %v", change, err)
	}
	plan, err := manager.rollingSchemaArgument(manager.composePath(), release, images)
	if err != nil || !strings.Contains(plan, `"version":129`) || planCalls != 1 {
		t.Fatalf("automatic schema argument = %q, %v, %d", plan, err, planCalls)
	}
	images.backend = strings.Replace(images.backend, digest, "sha256:"+strings.Repeat("b", 64), 1)
	if _, err := manager.checkRollingSchema(manager.composePath(), release, images); err == nil {
		t.Fatal("accepted database migration from a different backend image")
	}
}

func TestReleasePullRecoversMirrorTransferFailureWithIdenticalDigests(t *testing.T) {
	const version = "v2026.12.1-yingxue.910"
	digest := "sha256:" + strings.Repeat("d", 64)
	manager := sourceManager(t)
	manager.config.Repository = "luxueqi123/yingxue"
	release := Release{Version: version, Manifest: &releaseManifest{
		Version: version, UpstreamVersion: "v1.9.1", Revision: strings.Repeat("a", 40), BackendDigest: digest,
		WebDigest: digest, AgentDigest: digest, RollingProtocol: 1, RollingMigrationProtocol: 1,
	}}
	selected := Sources{GitHubSource: "gh_proxy", ImageSource: "nju"}
	manager.state.Sources = selected
	for _, test := range []struct {
		message string
		recover bool
	}{{"Download failed: expected HTTP 206 from byte range request", true}, {"manifest unknown", false}} {
		var overrides []string
		manager.runner = sourceRunner(func(_ context.Context, _ string, _ []string, env []string, _, stderr io.Writer) error {
			overrides = append(overrides, strings.Join(env, "\n"))
			if len(overrides) == 1 {
				_, _ = io.WriteString(stderr, test.message)
				return errors.New("pull failed")
			}
			return nil
		})
		images, err := manager.pullReleaseImages(manager.composePath(), release, selected, selected.releaseImages(manager.config.Repository, release))
		if (err == nil) != test.recover {
			t.Fatalf("%s retry outcome = %v", test.message, err)
		}
		if test.recover && (len(overrides) != 2 || !strings.Contains(overrides[1], "ghcr.io/luxueqi123/") || !strings.Contains(images.web, digest)) {
			t.Fatalf("bad mirror recovery: %v %+v", overrides, images)
		}
		if !test.recover && len(overrides) != 1 {
			t.Fatalf("retried an unrelated failure: %v", overrides)
		}
		if manager.state.Sources != selected {
			t.Fatalf("saved mirror preferences changed: %+v", manager.state.Sources)
		}
	}
}
