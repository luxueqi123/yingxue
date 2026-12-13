//go:build !windows

package hostupdate

import (
	"fmt"
	"syscall"
)

func backupDiskFree(directory string) (int64, error) {
	var disk syscall.Statfs_t
	if err := syscall.Statfs(directory, &disk); err != nil {
		return 0, fmt.Errorf("检查备份磁盘空间：%w", err)
	}
	return int64(disk.Bavail) * int64(disk.Bsize), nil
}
