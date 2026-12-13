package hostupdate

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"
)

func rotationFixture(t *testing.T, count int) (*Manager, []Backup) {
	t.Helper()
	dir := t.TempDir()
	m, err := NewManager(Config{InstallDir: dir, StateDir: filepath.Join(dir, "state")})
	if err != nil {
		t.Fatal(err)
	}
	var list []Backup
	for i := 0; i < count; i++ {
		date := time.Date(2026, 1, 2, 3, 4, i, 0, time.UTC)
		id := "backup-" + date.Format(backupTimeLayout)
		file := filepath.Join(m.config.BackupDir, id+".zip")
		version := fmt.Sprintf("v1.0.%d", i)
		var buf bytes.Buffer
		w := zip.NewWriter(&buf)
		meta := fmt.Sprintf(`{"id":%q,"version":%q,"format":1,"createdAt":%q}`, id, version, date.Format(time.RFC3339))
		for name, content := range map[string]string{"metadata.json": meta, "database.dump": "PGDMP-test", "backend-data.tar": "data"} {
			if err := writeZipBytes(w, name, []byte(content)); err != nil {
				t.Fatal(err)
			}
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, buf.Bytes(), 0600); err != nil {
			t.Fatal(err)
		}
		list = append(list, Backup{ID: id, Path: file, Checksum: fmt.Sprintf("sha256:%x", sha256.Sum256(buf.Bytes())), CreatedAt: date, Size: int64(buf.Len()), Version: version})
	}
	m.state.ManagedBackups = slices.Clone(list)
	m.state.LastBackup = &list[count-1]
	m.state.Operation.Phase = PhaseVerifying
	return m, list
}

func assertRetained(t *testing.T, list []Backup, removed ...int) {
	t.Helper()
	for i, b := range list {
		_, err := os.Lstat(b.Path)
		if slices.Contains(removed, i) {
			if !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("file %d should be gone, stat=%v", i, err)
			}
		} else if err != nil {
			t.Fatalf("file %d must remain: %v", i, err)
		}
	}
}

func TestUpdateRetentionKeepsOnlyVerifiedRoutineBackupsAndPins(t *testing.T) {
	m, list := rotationFixture(t, 7)
	// The manual backup has precisely the same file name format and metadata.
	m.state.ManagedBackups = slices.Clone(list[1:])
	for _, name := range []string{list[1].Path + ".keep", list[4].Path + ".keep", list[2].Path + ".partial", filepath.Join(m.config.BackupDir, "manual.zip"), filepath.Join(m.config.BackupDir, "database-backup.zip.age")} {
		writeCacheFile(t, name, []byte("keep"))
	}
	m.finishUpdate("v2.0.0", "")
	assertRetained(t, list, 2, 3)
	for _, name := range []string{list[1].Path + ".keep", list[4].Path + ".keep", list[2].Path + ".partial", filepath.Join(m.config.BackupDir, "manual.zip"), filepath.Join(m.config.BackupDir, "database-backup.zip.age")} {
		if _, err := os.Stat(name); err != nil {
			t.Fatal(err)
		}
	}
	reloaded, err := NewManager(m.config)
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.Snapshot().LastBackup.Path != "" {
		t.Fatal("private backup directory exposed in status")
	}
	want := []Backup{list[1], list[4], list[5], list[6]}
	if !slices.Equal(reloaded.state.ManagedBackups, want) || *reloaded.state.LastBackup != list[6] || reloaded.state.Operation.Phase != PhaseSucceeded {
		t.Fatal("lost rotation index or recovery point on restart")
	}
}

func TestBackupRetentionAbortsBeforeAnyRemoval(t *testing.T) {
	for _, reason := range []string{"old corrupt", "new corrupt", "fallback corrupt", "wrong metadata", "duplicate", "external", "symlink", "missing current", "stale pointer", "state write failed", "upgrade failed", "binary replacement failed"} {
		t.Run(reason, func(t *testing.T) {
			m, list := rotationFixture(t, 5)
			bad := m.state.ManagedBackups
			var missing []int
			binary := ""
			switch reason {
			case "old corrupt", "new corrupt", "fallback corrupt":
				idx := map[string]int{"old corrupt": 0, "new corrupt": 4, "fallback corrupt": 3}[reason]
				writeCacheFile(t, list[idx].Path, make([]byte, list[idx].Size))
			case "wrong metadata":
				bad[0].Version = "v8.9.1"
			case "duplicate":
				bad[0] = bad[1]
			case "external":
				bad[0].Path = filepath.Join(t.TempDir(), filepath.Base(bad[0].Path))
			case "symlink":
				outside := filepath.Join(t.TempDir(), "actual.zip")
				if err := os.Rename(list[0].Path, outside); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(outside, list[0].Path); err != nil {
					t.Skip(err)
				}
			case "missing current":
				if err := os.Remove(list[4].Path); err != nil {
					t.Fatal(err)
				}
				missing = []int{4}
			case "stale pointer":
				m.state.LastBackup = &list[1]
			case "state write failed":
				m.config.StateDir = filepath.Join(t.TempDir(), "missing")
			case "upgrade failed":
				m.failWithoutRollback(PhaseFailed, errors.New("fixture"))
				assertRetained(t, list)
				return
			case "binary replacement failed":
				binary = filepath.Join(t.TempDir(), "missing")
			}
			m.finishUpdate("v2.0.0", binary)
			assertRetained(t, list, missing...)
			if reason != "binary replacement failed" && m.state.Operation.Phase != PhaseSucceeded {
				t.Fatalf("cleanup must not roll back the website: %v", m.state.Operation.Phase)
			}
			if reason != "binary replacement failed" && !slices.ContainsFunc(m.state.Operation.Logs, func(log LogEntry) bool {
				return strings.Contains(log.Message, "轮换") && (strings.Contains(log.Message, "中止") || strings.Contains(log.Message, "跳过"))
			}) {
				t.Fatal("missing rotation warning")
			}
		})
	}
}

func TestRotationSkipsRemovalIfDirectorySyncFails(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("directory sync applies to Linux deployments")
	}
	m, list := rotationFixture(t, 3)
	m.config.BackupDir = filepath.Join(t.TempDir(), "unmounted")
	m.finishUpdate("v2.0.0", "")
	assertRetained(t, list)
	if !slices.ContainsFunc(m.state.Operation.Logs, func(log LogEntry) bool {
		return strings.Contains(log.Message, "目录未能同步")
	}) {
		t.Fatal("missing synchronization warning")
	}
}

func TestBackupRetentionDoesNotCountMissingOrPinnedFiles(t *testing.T) {
	m, list := rotationFixture(t, 5)
	if err := os.Remove(list[3].Path); err != nil {
		t.Fatal(err)
	}
	writeCacheFile(t, list[4].Path+".keep", []byte("owner pin"))
	m.finishUpdate("v2.0.0", "")
	assertRetained(t, list, 0, 3)
	if !slices.Equal(m.state.ManagedBackups, []Backup{list[1], list[2], list[4]}) {
		t.Fatal("missing file was counted as a fallback")
	}
}

func TestBackupSpacePreflightAndStatus(t *testing.T) {
	for _, tt := range []struct {
		free, size  int64
		block, warn bool
	}{
		{3, 0, true, false}, {4, 0, false, true}, {6, 4, true, false}, {7, 4, false, true}, {10, 4, false, true}, {12, 4, false, false}, {62, 2, false, false},
	} {
		check := backupSpaceCheck(tt.free<<30, &Backup{Size: tt.size << 30})
		if check.Key != "backup_space" || (check.Status == "failed" && check.Blocking) != tt.block || strings.Contains(check.Label, "预警") != tt.warn {
			t.Errorf("%+v => %+v", tt, check)
		}
	}
	m, _ := rotationFixture(t, 1)
	writeCacheFile(t, m.envPath(), []byte("CANVAS_IMAGE_TAG=1.0.1\n"))
	m.state.LatestRelease = &Release{Version: "v2.0.0"}
	m.state.Operation.Phase = PhaseReady
	m.state.LastBackup.Size = 1 << 56
	status, err := m.StartUpdate("v2.0.0")
	if err == nil || !strings.Contains(err.Error(), "空间不足") || status.Operation.Phase != PhaseReady {
		t.Fatalf("update not stopped in preflight: %v", err)
	}
	if !slices.ContainsFunc(status.Checks, func(c Check) bool { return c.Key == "backup_space" && c.Status == "failed" && c.Blocking }) {
		t.Fatal("missing blocking UI check")
	}
	var output bytes.Buffer
	w := backupWriter{dst: &output, directory: filepath.Join(t.TempDir(), "missing")}
	if _, err := w.Write([]byte("not written")); err == nil || output.Len() != 0 {
		t.Fatal("backup wrote without a space reading")
	}
}
