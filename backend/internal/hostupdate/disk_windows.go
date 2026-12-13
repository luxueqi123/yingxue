//go:build windows

package hostupdate

import (
	"fmt"

	"golang.org/x/sys/windows"
)

func backupDiskFree(directory string) (int64, error) {
	path, err := windows.UTF16PtrFromString(directory)
	if err != nil {
		return 0, err
	}
	var available uint64
	if err := windows.GetDiskFreeSpaceEx(path, &available, nil, nil); err != nil {
		return 0, fmt.Errorf("检查备份磁盘空间：%w", err)
	}
	return int64(available), nil
}
