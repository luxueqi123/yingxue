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
