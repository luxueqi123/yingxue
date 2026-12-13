package hostupdate

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

const cacheTestManifest = `{
	"apiVersion":"yingce.plugin/v1","id":"tagged-payment","name":"Tagged Payment",
	"version":"1.0.0","author":"Test","enabled":true,
	"runtime":{"backend":"rpc","backendEntry":"backend/provider"},
	"contributes":{"paymentProviders":[{"id":"tagged-pay","label":"Tagged","icon":"brand:test",
	"checkoutMode":"qr_code","expiryPolicy":{"defaultMinutes":30,"minMinutes":5,"maxMinutes":1440}}]}
}`

func writeCacheFile(t *testing.T, name string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(name), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(name, data, 0o700); err != nil {
		t.Fatal(err)
	}
}

func cacheFixture(t *testing.T, dir, manifest, platform, content string) (string, string) {
	t.Helper()
	host := "backend/" + platform + "/provider"
	files := map[string]string{
		"manifest.json": manifest, host: content, "backend/provider-other-os": "foreign",
		"backend/config/defaults": "config", "docs/guide": "docs",
	}
	var data bytes.Buffer
	w := zip.NewWriter(&data)
	for name, body := range files {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(data.Bytes())
	digest := hex.EncodeToString(sum[:])
	pkg := filepath.Join(dir, "plugin-packages", digest+".yingce-plugin")
	root := filepath.Join(dir, "plugin-packages", "runtime", digest)
	writeCacheFile(t, pkg, data.Bytes())
	writeCacheFile(t, filepath.Join(root, ".ready"), []byte(digest+"\n"))
	for _, name := range []string{host, "backend/config/defaults"} {
		writeCacheFile(t, filepath.Join(root, name), []byte(files[name]))
	}
	return root, pkg
}

func TestVerifiedPluginRuntimes(t *testing.T) {
	dir := t.TempDir()
	check := func(want ...string) {
		t.Helper()
		got, err := verifiedPluginRuntimes(dir)
		if err != nil || !slices.Equal(got, want) {
			t.Fatalf("got %v, %v; want %v", got, err, want)
		}
	}
	check()
	platform := runtime.GOOS + "-" + runtime.GOARCH
	var want []string
	for _, content := range []string{"binary1", "binary2"} {
		root, _ := cacheFixture(t, dir, cacheTestManifest, platform, content)
		want = append(want, filepath.Base(root))
	}
	slices.Sort(want)
	check(want...)
	cacheFixture(t, dir, cacheTestManifest, "other-arch", "binary")
	cacheFixture(t, dir, "{}", platform, "binary")
	cacheFixture(t, dir, strings.Replace(cacheTestManifest, "rpc", "wasm", 1), platform, "binary")
	check(want...)
}

func TestVerifiedPluginRuntimesRetainsUnprovenData(t *testing.T) {
	for _, change := range []string{
		"missing package", "bad hash", "missing marker", "wrong marker", "modified file",
		"missing auxiliary", "extra file", "empty directory", "hard link", "symlink", "linked package",
	} {
		t.Run(change, func(t *testing.T) {
			dir := t.TempDir()
			platform := runtime.GOOS + "-" + runtime.GOARCH
			root, pkg := cacheFixture(t, dir, cacheTestManifest, platform, "binary")
			marker := filepath.Join(root, ".ready")
			binary := filepath.Join(root, "backend", platform, "provider")
			var err error
			switch change {
			case "missing package":
				err = os.Remove(pkg)
			case "bad hash":
				writeCacheFile(t, pkg, []byte("modified"))
			case "missing marker":
				err = os.Remove(marker)
			case "wrong marker":
				writeCacheFile(t, marker, []byte(filepath.Base(root)))
			case "modified file":
				writeCacheFile(t, binary, []byte("Binary"))
			case "missing auxiliary":
				err = os.Remove(filepath.Join(root, "backend/config/defaults"))
			case "extra file":
				writeCacheFile(t, filepath.Join(root, "backend/state"), nil)
			case "empty directory":
				err = os.Mkdir(filepath.Join(root, "empty"), 0o700)
			case "hard link":
				err = os.Link(binary, filepath.Join(dir, "copy"))
			case "linked package":
				err = os.Link(pkg, filepath.Join(dir, "copy"))
			case "symlink":
				target := filepath.Join(dir, "target")
				if err := os.Rename(binary, target); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(target, binary); err != nil {
					t.Skip(err)
				}
			}
			if err != nil {
				t.Fatal(err)
			}
			if got, err := verifiedPluginRuntimes(dir); err != nil || len(got) != 0 {
				t.Fatalf("got %v, %v; expected no exclusions", got, err)
			}
		})
	}
}
