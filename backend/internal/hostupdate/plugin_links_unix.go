//go:build !windows

package hostupdate

import (
	"os"
	"syscall"
)

func pluginSingleLink(file *os.File) (bool, error) {
	info, err := file.Stat()
	if err != nil {
		return false, err
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	return ok && stat.Nlink == 1, nil
}
