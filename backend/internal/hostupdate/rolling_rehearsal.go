package hostupdate

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"
)

const rehearsalDatabase = "yingxue_rehearsal"

func (m *Manager) rehearseRollingMigration(active appSlot, candidateImage string, backup Backup, plan string) (err error) {
	archive, err := zip.OpenReader(backup.Path)
	if err != nil {
		return err
	}
	defer archive.Close()
	dump, err := archive.Open("database.dump")
	if err != nil {
		return err
	}
	defer dump.Close()

	var postgres, backend bytes.Buffer
	if err := m.compose(m.composePath(), active.Version, m.config.StepTimeout, &postgres, "ps", "-q", "postgres"); err != nil {
		return err
	}
	if active.Name == legacySlot {
		err = m.compose(m.composePath(), active.Version, m.config.StepTimeout, &backend, "ps", "-q", "backend")
	} else {
		err = m.composeSlot(active, &backend, "ps", "-q", "slot-backend")
	}
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), m.config.StepTimeout)
	defer cancel()
	postgresImage, err := m.runningImageID(ctx, postgres.String())
	if err != nil {
		return err
	}
	oldImage, err := m.runningImageID(ctx, backend.String())
	if err != nil {
		return err
	}

	trial := "yingxue-db-rehearsal-" + strings.ToLower(rand.Text())
	if err := m.rehearsalDocker(ctx, m.runner, nil, "run", "-d", "--pull", "never", "--network", "none", "--name", trial,
		"-e", "POSTGRES_HOST_AUTH_METHOD=trust", "-e", "POSTGRES_DB="+rehearsalDatabase, postgresImage); err != nil {
		return err
	}
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		err = errors.Join(err, m.rehearsalDocker(cleanupCtx, m.runner, nil, "rm", "-fv", trial))
	}()
	readyCtx, stopWaiting := context.WithTimeout(ctx, 45*time.Second)
	defer stopWaiting()
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		if m.runner.Run(readyCtx, "docker", []string{"exec", trial, "pg_isready", "-q", "-h", "127.0.0.1", "-U", "postgres", "-d", rehearsalDatabase}, nil, io.Discard, io.Discard) == nil {
			break
		}
		select {
		case <-readyCtx.Done():
			return fmt.Errorf("隔离 PostgreSQL 未就绪：%w", readyCtx.Err())
		case <-ticker.C:
		}
	}
	if err := m.checkRehearsalSpace(ctx, strings.TrimSpace(postgres.String()), trial); err != nil {
		return err
	}
	input := execCommandWithInput{runner: m.runner, input: dump}
	if err := m.rehearsalDocker(ctx, input, nil, "exec", "-i", trial, "pg_restore", "-U", "postgres", "-d", rehearsalDatabase,
		"--no-owner", "--no-privileges", "--exit-on-error"); err != nil {
		return err
	}
	for _, step := range []struct {
		image string
		args  []string
	}{
		{oldImage, []string{"verify"}},
		{candidateImage, []string{"rolling-up", plan}},
		{candidateImage, []string{"verify"}},
		{candidateImage, []string{"rolling-revert", plan}},
		{oldImage, []string{"verify"}},
		{candidateImage, []string{"rolling-up", plan}},
		{candidateImage, []string{"verify"}},
	} {
		args := []string{"run", "--rm", "--pull", "never", "--network", "container:" + trial,
			"-e", "CANVAS_DATABASE_DRIVER=postgres", "-e", "CANVAS_BACKEND_DATA_DIR=/tmp",
			"-e", "DATABASE_URL=postgres://postgres@127.0.0.1:5432/" + rehearsalDatabase + "?sslmode=disable",
			"--entrypoint", "/usr/local/bin/migrate-schema", step.image}
		if err := m.rehearsalDocker(ctx, m.runner, nil, append(args, step.args...)...); err != nil {
			return fmt.Errorf("隔离库 %s：%w", step.args[0], err)
		}
	}
	return nil
}

// Measure the disposable PostgreSQL volume itself: the backup directory may be on another disk.
func (m *Manager) checkRehearsalSpace(ctx context.Context, source, trial string) error {
	var sourceSize, scratchKiB bytes.Buffer
	if err := m.rehearsalDocker(ctx, m.runner, &sourceSize, "exec", source, "sh", "-ec",
		`exec psql -XAt -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-${POSTGRES_USER:-postgres}}" -c 'SELECT pg_database_size(current_database())'`); err != nil {
		return fmt.Errorf("读取正式数据库占用：%w", err)
	}
	if err := m.rehearsalDocker(ctx, m.runner, &scratchKiB, "exec", trial, "sh", "-ec",
		`usage=$(LC_ALL=C df -Pk "$PGDATA"); printf '%s\n' "$usage" | awk 'NR == 2 {print $4}'`); err != nil {
		return fmt.Errorf("读取演练数据库可用空间：%w", err)
	}
	dbBytes, err := strconv.ParseUint(strings.TrimSpace(sourceSize.String()), 10, 63)
	if err != nil || dbBytes == 0 {
		return errors.New("无法确定正式数据库大小")
	}
	availableKiB, err := strconv.ParseUint(strings.TrimSpace(scratchKiB.String()), 10, 63)
	if err != nil {
		return fmt.Errorf("无法确定演练磁盘剩余空间：%w", err)
	}
	// Leave the same 2 GiB operating reserve used by the backup preflight.
	requiredKiB := (dbBytes+1023)/1024 + 2*1024*1024
	if availableKiB < requiredKiB {
		return fmt.Errorf("演练磁盘剩余 %.2f GiB，正式数据库占用 %.2f GiB，含 2 GiB 运行余量还需释放 %.2f GiB", float64(availableKiB)/(1<<20), float64(dbBytes)/(1<<30), float64(requiredKiB-availableKiB)/(1<<20))
	}
	return nil
}

func (m *Manager) runningImageID(ctx context.Context, output string) (string, error) {
	id := strings.TrimSpace(output)
	if !validHex(id, 32) {
		return "", errors.New("无法唯一定位当前运行的容器")
	}
	var image bytes.Buffer
	if err := m.rehearsalDocker(ctx, m.runner, &image, "inspect", "--format", "{{.Image}}", id); err != nil {
		return "", err
	}
	value := strings.TrimSpace(image.String())
	if !validDigest(value) {
		return "", errors.New("当前运行容器没有有效镜像摘要")
	}
	return value, nil
}

func (m *Manager) rehearsalDocker(ctx context.Context, runner commandRunner, stdout io.Writer, arguments ...string) error {
	if stdout == nil {
		stdout = io.Discard
	}
	var stderr bytes.Buffer
	if err := runner.Run(ctx, "docker", arguments, nil, stdout, &stderr); err != nil {
		return fmt.Errorf("docker %s：%w %s", arguments[0], err, strings.TrimSpace(stderr.String()))
	}
	return nil
}
