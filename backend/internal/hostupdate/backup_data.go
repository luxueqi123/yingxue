package hostupdate

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

type pluginCachePlan struct {
	dataDir string
	digests []string
}

// 只认正在备份的那个后端容器的 /data。挂载有歧义时仍按原路径完整打包。
func (m *Manager) pluginCachePlan(slot appSlot) (pluginCachePlan, error) {
	service := "slot-backend"
	if slot.Name == legacySlot {
		service = "backend"
	}
	var container, mounts bytes.Buffer
	if err := m.composeSlot(slot, &container, "ps", "--all", "-q", service); err != nil {
		return pluginCachePlan{}, err
	}
	id := strings.TrimSpace(container.String())
	if !validHex(id, 32) {
		return pluginCachePlan{}, errors.New("无法唯一定位后端容器")
	}
	ctx, cancel := context.WithTimeout(context.Background(), m.config.StepTimeout)
	defer cancel()
	if err := m.runner.Run(ctx, "docker", []string{"inspect", "--format", "{{json .Mounts}}", id}, nil, &mounts, io.Discard); err != nil {
		return pluginCachePlan{}, err
	}
	var entries []struct{ Source, Destination string }
	if err := json.Unmarshal(mounts.Bytes(), &entries); err != nil {
		return pluginCachePlan{}, err
	}
	var source string
	for _, entry := range entries {
		if entry.Destination == "/data" {
			source = entry.Source
		} else if entry.Destination == "/data/plugin-packages" || strings.HasPrefix(entry.Destination, "/data/plugin-packages/") {
			return pluginCachePlan{}, errors.New("插件目录使用了单独的挂载")
		}
	}
	if !filepath.IsAbs(source) {
		return pluginCachePlan{}, errors.New("没有可核对的后端数据目录")
	}
	verified, err := verifiedPluginRuntimes(source)
	if err != nil {
		return pluginCachePlan{}, err
	}
	return pluginCachePlan{source, verified}, nil
}

func (m *Manager) archiveBackendData(slot appSlot, out io.Writer) (pluginCachePlan, error) {
	plan, err := m.pluginCachePlan(slot)
	if err != nil {
		m.mu.Lock()
		m.appendLogLocked(PhaseBackingUp, "无法确认插件缓存是否可重建，保留完整插件目录")
		m.mu.Unlock()
	}
	args := []string{"exec", "-T", "--user", "root", "slot-backend", "tar"}
	if slot.Name == legacySlot {
		args = []string{"run", "--rm", "--no-deps", "--pull", "never", "-T", "--user", "root", "--entrypoint", "tar", "backend"}
	}
	args = append(args, "-C", "/data", "--exclude=./database-backups")
	for _, digest := range plan.digests {
		args = append(args, "--exclude=./plugin-packages/runtime/"+digest)
	}
	if err := m.composeSlot(slot, out, append(args, "-cf", "-", ".")...); err != nil {
		return pluginCachePlan{}, fmt.Errorf("备份数据目录：%w", err)
	}
	return plan, nil
}

// 只解析转储，不传 -d，也不执行其中的 SQL。完整读取数据块才能发现目录表以后的损坏。
func (m *Manager) verifyBackupDump(dump io.Reader, version string) error {
	ctx, cancel := context.WithTimeout(context.Background(), m.config.StepTimeout)
	defer cancel()
	args := []string{"compose", "--project-name", composeProjectName(m.config.InstallDir), "--env-file", m.envPath(), "-f", m.composePath(),
		"exec", "-T", "postgres", "pg_restore", "--no-owner", "--no-privileges", "--file=/dev/null"}
	command := execCommandWithInput{runner: m.runner, input: dump}
	if err := command.Run(ctx, "docker", args, []string{"CANVAS_IMAGE_TAG=" + strings.TrimPrefix(version, "v")}, io.Discard, io.Discard); err != nil {
		return fmt.Errorf("PostgreSQL 转储无法完整解析：%w", err)
	}
	return nil
}

// ZIP 中的 tar 按原样存储。SectionReader 可跳过无关的大文件，只重读需要保留的原包。
func (m *Manager) verifyBackupPayload(filename, version string, p pluginCachePlan) error {
	file, err := os.Open(filename)
	if err != nil {
		return err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return err
	}
	archive, err := zip.NewReader(file, info.Size())
	if err != nil {
		return err
	}
	var data *zip.File
	var dumpEntry *zip.File
	for _, entry := range archive.File {
		switch entry.Name {
		case "database.dump":
			dumpEntry = entry
		case "backend-data.tar":
			data = entry
		}
	}
	if dumpEntry == nil || data == nil || data.Method != zip.Store || data.UncompressedSize64 > uint64(info.Size()) {
		return errors.New("备份缺少有效的 PostgreSQL 转储或后端数据归档")
	}
	dump, err := dumpEntry.Open()
	if err != nil {
		return err
	}
	defer dump.Close()
	if err := m.verifyBackupDump(dump, version); err != nil {
		return err
	}
	offset, err := data.DataOffset()
	if err != nil {
		return err
	}
	if err := p.verifyTar(io.NewSectionReader(file, offset, int64(data.UncompressedSize64))); err != nil {
		return fmt.Errorf("复核后端数据归档：%w", err)
	}
	if len(p.digests) > 0 {
		// 在线更新不暂停写入。排除的目录若在打包时发生变化，不允许用此包替换回退点。
		current, err := verifiedPluginRuntimes(p.dataDir)
		if err != nil {
			return fmt.Errorf("重新检查插件缓存：%w", err)
		}
		for _, digest := range p.digests {
			if _, ok := slices.BinarySearch(current, digest); !ok {
				return errors.New("打包期间插件缓存发生变化，已中止本次备份")
			}
		}
	}
	return nil
}

func (p pluginCachePlan) verifyTar(reader io.Reader) error {
	required := make(map[string]string, len(p.digests))
	for _, digest := range p.digests {
		required["plugin-packages/"+digest+".yingce-plugin"] = digest
	}
	archive := tar.NewReader(reader)
	hasEntry := false
	for {
		header, err := archive.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}
		hasEntry = true
		name := path.Clean(header.Name)
		digest, needed := required[name]
		if !needed {
			continue
		}
		hash := sha256.New()
		if _, err := io.Copy(hash, archive); err != nil {
			return err
		}
		if header.Typeflag != tar.TypeReg || hex.EncodeToString(hash.Sum(nil)) != digest {
			return errors.New("归档中的插件原包与缓存摘要不匹配")
		}
		delete(required, name)
	}
	if !hasEntry || len(required) > 0 {
		return errors.New("数据归档为空或缺少被省略缓存所需的插件原包")
	}
	return nil
}
