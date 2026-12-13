package hostupdate

import (
	"archive/tar"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func checkBackupDumpCommand(name string, args []string, input io.Reader) error {
	content, err := io.ReadAll(input)
	if err != nil || string(content) != "PGDMP-fixture" {
		return errors.New("invalid archive")
	}
	if name != "docker" || !strings.HasSuffix(strings.Join(args, " "), "exec -T postgres pg_restore --no-owner --no-privileges --file=/dev/null") {
		return errors.New("unexpected database command")
	}
	return nil
}

type archiveTestRunner struct{ sourceRunner }

func (r archiveTestRunner) RunInput(_ context.Context, name string, args, _ []string, input io.Reader, _, _ io.Writer) error {
	return checkBackupDumpCommand(name, args, input)
}

func TestRollingBackupFailurePreservesPreviousSlot(t *testing.T) {
	m, list := rotationFixture(t, 3)
	m.config.RolloutPorts = [2]int{13001, 13002}
	m.config.NginxUpstreamFile = filepath.Join(m.config.StateDir, "upstream.conf")
	writeCacheFile(t, m.config.NginxUpstreamFile, []byte("server 127.0.0.1:3000;\n"))
	writeCacheFile(t, m.envPath(), []byte("CANVAS_IMAGE_TAG=1.0.3\n"))
	slot := appSlot{Name: "blue", Version: list[2].Version, Port: 13001}
	m.state.RollbackSlot, m.state.RollbackVersion = &slot, slot.Version
	previousCompose := filepath.Join(m.slotDir(slot), "compose.json")
	writeCacheFile(t, previousCompose, []byte("previous slot"))
	dumpAttempted := false
	m.runner = sourceRunner(func(_ context.Context, cmd string, args, _ []string, _, _ io.Writer) error {
		if cmd == "docker" && args[len(args)-1] == "verify" {
			return nil
		}
		if cmd == "docker" && slices.Contains(args, "pg_dump") {
			dumpAttempted = true
			return errors.New("backup failed")
		}
		t.Fatalf("operation before backup was verified: %s %v", cmd, args)
		return nil
	})
	m.runRollingUpdate("v1.0.3", Release{Version: "v1.0.4"}, m.composePath(), "", deploymentImages{})
	data, err := os.ReadFile(previousCompose)
	if !dumpAttempted || err != nil || string(data) != "previous slot" || m.state.Operation.Phase != PhaseFailed ||
		m.state.RollbackSlot == nil || *m.state.RollbackSlot != slot || m.state.RollbackVersion != slot.Version || *m.state.LastBackup != list[2] {
		t.Fatal("failed backup disturbed previous deployment or recovery target")
	}
	assertRetained(t, list)
}

func TestManagedBackupVerifiesOriginalsBeforePublishing(t *testing.T) {
	for _, mode := range []string{"rolling", "missing package", "changed package", "runtime changed", "dump failure", "bad dump", "bad tar", "unknown mount"} {
		t.Run(mode, func(t *testing.T) {
			m, old := rotationFixture(t, 3)
			m.state.ManagedBackups = nil // Existing installation knows only its rollback ZIP.
			writeCacheFile(t, m.envPath(), []byte("CANVAS_IMAGE_TAG=1.0.1\n"))
			dir := t.TempDir()
			root, pkg := cacheFixture(t, dir, cacheTestManifest, runtime.GOOS+"-"+runtime.GOARCH, "verified backend")
			digest := filepath.Base(root)
			m.runner = archiveTestRunner{func(_ context.Context, cmd string, args, _ []string, out, _ io.Writer) error {
				if cmd != "docker" {
					t.Fatalf("unexpected %s", cmd)
				}
				switch {
				case slices.Contains(args, "pg_dump"):
					if mode == "dump failure" {
						return errors.New("dump error")
					}
					if mode == "bad dump" {
						_, err := io.WriteString(out, "PGDMP-truncated")
						return err
					}
					_, err := io.WriteString(out, "PGDMP-fixture")
					return err
				case slices.Contains(args, "ps"):
					if args[len(args)-1] != "slot-backend" {
						t.Fatal("wrong service")
					}
					_, err := io.WriteString(out, strings.Repeat("a", 64))
					return err
				case args[0] == "inspect":
					if mode == "unknown mount" {
						return errors.New("no local mount")
					}
					return json.NewEncoder(out).Encode([]map[string]string{{"Destination": "/data", "Source": dir}})
				case slices.Contains(args, "tar"):
					if !slices.Contains(args, "--exclude=./database-backups") || slices.Contains(args, "--exclude=./plugin-packages/runtime/"+digest) != (mode != "unknown mount") {
						t.Fatal("wrong tar exclusions", args)
					}
					if mode == "bad tar" {
						_, err := io.WriteString(out, "not tar")
						return err
					}
					tw := tar.NewWriter(out)
					body, err := os.ReadFile(pkg)
					if err != nil {
						return err
					}
					if mode == "changed package" {
						body[0] ^= 1
					}
					if mode == "runtime changed" {
						writeCacheFile(t, filepath.Join(root, "new-data"), []byte("extra"))
					}
					name := "./plugin-packages/" + filepath.Base(pkg)
					if mode == "missing package" {
						name = "./unrelated"
					}
					if err := tw.WriteHeader(&tar.Header{Name: name, Size: int64(len(body)), Mode: 0600}); err != nil {
						return err
					}
					if _, err := tw.Write(body); err != nil {
						return err
					}
					return tw.Close()
				default:
					t.Fatalf("unexpected docker args %v", args)
				}
				return nil
			}}
			b, err := m.createManagedBackup(appSlot{Name: "blue", Version: "v1.0.1"})
			success := mode == "rolling" || mode == "unknown mount"
			if (err == nil) != success {
				t.Fatalf("success=%v err=%v", success, err)
			}
			files, err := os.ReadDir(m.config.BackupDir)
			if err != nil {
				t.Fatal(err)
			}
			want := len(old)
			if success {
				want++
				if !slices.Equal(m.state.ManagedBackups, []Backup{old[2], b}) {
					t.Fatal("did not enroll the verified previous rollback and newly created package")
				}
				if err := verifyZipBackup(b.Path, b.Checksum); err != nil {
					t.Fatal(err)
				}
			} else if len(m.state.ManagedBackups) > 0 {
				t.Fatal("failed backup enrolled")
			}
			if len(files) != want || *m.state.LastBackup != old[2] {
				t.Fatalf("unexpected archives or changed recovery target: %v", files)
			}
			assertRetained(t, old)
		})
	}
}
