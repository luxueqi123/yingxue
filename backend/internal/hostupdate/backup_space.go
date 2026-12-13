package hostupdate

import (
	"errors"
	"fmt"
	"io"
)

const (
	backupReserve     = 2 << 30 // 留给数据库与在线服务
	backupWriteWindow = 32 << 20
)

// 状态查询只读文件系统统计。按上次实际归档预留 25% 增长空间，写入时再按实际余量把关。
func backupSpaceCheck(available int64, previous *Backup) Check {
	estimate := int64(2 << 30)
	if previous != nil && previous.Size > 0 {
		estimate = max(estimate, previous.Size+previous.Size/4)
	}
	check := Check{Key: "backup_space", Label: "备份磁盘空间", Status: "passed", Blocking: true}
	check.Detail = fmt.Sprintf("可用 %.2f GiB，预计备份 %.2f GiB，另留 2 GiB 运行空间", float64(available)/(1<<30), float64(estimate)/(1<<30))
	if available < estimate+backupReserve {
		check.Status = "failed"
		check.Detail += fmt.Sprintf("。空间不足，至少还需释放 %.2f GiB，已阻止更新", float64(estimate+backupReserve-available)/(1<<30))
	} else if available < max(10<<30, estimate*2+backupReserve) {
		check.Label = "备份磁盘空间预警"
		check.Detail += "。当前可以备份，建议及时释放空间"
	}
	return check
}

func (m *Manager) backupSpaceLocked() Check {
	free, err := backupDiskFree(m.config.BackupDir)
	if err != nil {
		return Check{Key: "backup_space", Label: "备份磁盘空间", Status: "failed", Detail: "无法读取备份分区可用空间，请检查挂载和权限", Blocking: true}
	}
	return backupSpaceCheck(free, m.state.LastBackup)
}

func (m *Manager) requireBackupSpace() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	check := m.backupSpaceLocked()
	if check.Status == "failed" {
		return errors.New(check.Detail)
	}
	return nil
}

// 历史包不能反映本次新增的素材量。每写一段重新检查，超出预算只中止新包。
type backupWriter struct {
	dst       io.Writer
	directory string
	budget    int64
}

func (w *backupWriter) Write(p []byte) (int, error) {
	size := int64(len(p))
	if size > w.budget {
		free, err := backupDiskFree(w.directory)
		if err != nil {
			return 0, err
		}
		if free-backupReserve < size {
			return 0, errors.New("备份磁盘已到 2 GiB 运行预留线，停止写入新备份")
		}
		w.budget = min(free-backupReserve, max(backupWriteWindow, size))
	}
	w.budget -= size
	return w.dst.Write(p)
}
