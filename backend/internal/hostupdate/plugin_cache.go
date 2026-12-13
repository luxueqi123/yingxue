package hostupdate

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"slices"
	"strings"

	"infinite-canvas/backend/internal/payment"
	"infinite-canvas/backend/internal/protocol"
)

// verifiedPluginRuntimes 只返回能由旁边的原包完整重建的目录名。调用方须在
// 同一静止的数据目录上打包，读取失败时不得使用部分结果。
func verifiedPluginRuntimes(dataDir string) ([]string, error) {
	packages := filepath.Join(dataDir, "plugin-packages")
	runtimes := filepath.Join(packages, "runtime")
	for _, dir := range []string{dataDir, packages, runtimes} {
		info, err := os.Lstat(dir)
		if errors.Is(err, fs.ErrNotExist) {
			return nil, nil
		}
		if err != nil || !info.IsDir() {
			return nil, err
		}
	}
	entries, err := os.ReadDir(runtimes)
	if err != nil {
		return nil, err
	}
	var verified []string
	for _, entry := range entries { // os.ReadDir 按文件名排序。
		digest := entry.Name()
		if !entry.IsDir() || len(digest) != sha256.Size*2 || strings.ToLower(digest) != digest {
			continue
		}
		if _, err := hex.DecodeString(digest); err != nil {
			continue
		}
		ok, err := verifyPluginRuntime(packages, digest)
		if err != nil {
			return nil, err
		}
		if ok {
			verified = append(verified, digest)
		}
	}
	return verified, nil
}

func verifyPluginRuntime(packages, digest string) (bool, error) {
	name := filepath.Join(packages, digest+".yingce-plugin")
	info, err := os.Lstat(name)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > protocol.PluginPackageMaxBytes {
		return false, err
	}
	file, err := os.Open(name)
	if err != nil {
		return false, err
	}
	defer file.Close()
	if ok, err := pluginSingleLink(file); !ok || err != nil {
		return false, err
	}
	data := make([]byte, info.Size())
	if _, err := io.ReadFull(file, data); err != nil {
		return false, err
	}
	sum := sha256.Sum256(data)
	if hex.EncodeToString(sum[:]) != digest {
		return false, nil
	}
	pkg, err := protocol.InspectPluginPackage(data)
	if err != nil || strings.TrimSpace(pkg.Manifest.Runtime.Backend) != "rpc" || len(pkg.Manifest.Contributes.PaymentProviders) == 0 {
		return false, nil
	}
	entry := strings.TrimSpace(pkg.Manifest.Runtime.BackendEntry)
	candidates := protocol.PaymentRPCBackendCandidates(entry, runtime.GOOS, runtime.GOARCH)
	// Inspect 已校验路径、重复项和单文件上限。逐个流式比对，避免同时解压
	// 多个平台或大量辅助文件。nil 只表示必须存在的父目录。
	reader, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return false, nil
	}
	expected := make(map[string]*zip.File)
	var total uint64
	hasHost := false
	for _, item := range reader.File {
		if !item.Mode().IsRegular() || item.Name != strings.TrimSpace(item.Name) {
			return false, nil
		}
		if !strings.HasPrefix(item.Name, "backend/") {
			continue
		}
		if slices.Contains(candidates, item.Name) {
			hasHost = true
		} else if protocol.IsPaymentRPCBackendArtifact(entry, item.Name) {
			continue
		}
		total += item.UncompressedSize64
		if total > protocol.PluginPackageMaxBytes {
			return false, nil
		}
		if _, exists := expected[item.Name]; exists {
			return false, nil
		}
		expected[item.Name] = item
		for dir := path.Dir(item.Name); dir != "."; dir = path.Dir(dir) {
			if expected[dir] != nil {
				return false, nil
			}
			expected[dir] = nil
		}
	}
	if !hasHost {
		return false, nil
	}
	root := filepath.Join(packages, "runtime", digest)
	ready := false
	mismatch := errors.New("plugin runtime differs from package")
	err = filepath.WalkDir(root, func(filename string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if filename == root && d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, filename)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		item, exists := expected[rel]
		if rel == ".ready" {
			ready = true
		} else if !exists || d.IsDir() != (item == nil) {
			return mismatch
		}
		delete(expected, rel)
		if !d.Type().IsRegular() {
			if d.IsDir() && rel != ".ready" {
				return nil
			}
			return mismatch
		}
		ok, err := matchPluginFile(filename, digest, item)
		if err != nil {
			return err
		}
		if !ok {
			return mismatch
		}
		return nil
	})
	if errors.Is(err, mismatch) {
		return false, nil
	}
	if err != nil || !ready || len(expected) != 0 {
		return false, err
	}
	_, err = payment.ResolveRPCBackendPath(root, entry)
	return err == nil, nil
}

func matchPluginFile(filename, digest string, item *zip.File) (bool, error) {
	file, err := os.Open(filename)
	if err != nil {
		return false, err
	}
	defer file.Close()
	if ok, err := pluginSingleLink(file); !ok || err != nil {
		return false, err
	}
	if item == nil {
		marker, err := io.ReadAll(io.LimitReader(file, int64(len(digest)+2)))
		return string(marker) == digest+"\n", err
	}
	stream, err := item.Open()
	if err != nil {
		return false, nil
	}
	defer stream.Close()
	expected, actual := sha256.New(), sha256.New()
	limit := int64(item.UncompressedSize64) + 1
	if n, err := io.Copy(expected, io.LimitReader(stream, limit)); err != nil || n != limit-1 {
		return false, nil
	}
	n, err := io.Copy(actual, io.LimitReader(file, limit))
	return n == limit-1 && bytes.Equal(expected.Sum(nil), actual.Sum(nil)), err
}
