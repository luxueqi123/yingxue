package hostupdate

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
)

const routineBackupCount = 2
const backupTimeLayout = "20060102-150405"

// 只有更新器自己创建且校验通过的归档才进清单。早期版本只知道当前回退包，
// 不根据目录中的文件名猜测其它归档的来源。
func (m *Manager) createManagedBackup(slot appSlot) (Backup, error) {
	backup, err := m.createBackup(slot)
	if err != nil {
		return Backup{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	previous := m.state.ManagedBackups
	if previous == nil && m.state.LastBackup != nil && m.state.LastBackup.managedAt(m.config.BackupDir) {
		m.state.ManagedBackups = []Backup{*m.state.LastBackup}
	}
	m.state.ManagedBackups = append(m.state.ManagedBackups, backup)
	if err := m.saveStateLocked(); err != nil {
		m.state.ManagedBackups = previous
		return Backup{}, fmt.Errorf("保存已校验备份清单：%w", err)
	}
	return backup, nil
}

func (b Backup) managedAt(directory string) bool {
	return !b.CreatedAt.IsZero() && b.ID == "backup-"+b.CreatedAt.UTC().Format(backupTimeLayout) &&
		b.Path == filepath.Join(directory, b.ID+".zip") && b.Size > 0 && validDigest(b.Checksum) && b.Version != ""
}

// 只在新版已稳定、回退指针已落盘后执行。磁盘校验不占用状态查询的锁，
// 期间操作仍处于活动阶段，不能启动第二次更新或回退。
func (m *Manager) rotateBackups() {
	m.mu.Lock()
	managed := slices.Clone(m.state.ManagedBackups)
	current := m.state.LastBackup
	if current == nil || len(managed) == 0 || managed[len(managed)-1] != *current {
		m.appendLogLocked(m.state.Operation.Phase, "备份清单与回退记录不一致，已跳过轮换")
		m.mu.Unlock()
		return
	}
	if err := m.saveStateLocked(); err != nil {
		m.appendLogLocked(m.state.Operation.Phase, "回退记录未能写入，已跳过备份轮换")
		m.mu.Unlock()
		return
	}
	m.mu.Unlock()

	// Linux 的文件 fsync 不覆盖新增硬链接和状态文件的原子更名。
	// 删除旧文件前确保新归档和回退指针的目录项均已持久化。
	if runtime.GOOS == "linux" && len(managed) > routineBackupCount {
		for _, dir := range []string{m.config.BackupDir, m.config.StateDir} {
			if err := syncBackupDirectory(dir); err != nil {
				m.mu.Lock()
				m.appendLogLocked(m.state.Operation.Phase, "备份或状态目录未能同步，已跳过备份轮换")
				m.mu.Unlock()
				return
			}
		}
	}
	remaining, removed, err := pruneManagedBackups(m.config.BackupDir, managed)
	m.mu.Lock()
	defer m.mu.Unlock()
	m.state.ManagedBackups = remaining
	if err != nil {
		m.appendLogLocked(m.state.Operation.Phase, "备份轮换中止，请核查保留包和清单："+safeOperationError(err))
		return
	}
	m.appendLogLocked(m.state.Operation.Phase, fmt.Sprintf("保留最近 %d 份常规备份和所有标记保护的备份，本次清理 %d 份", routineBackupCount, removed))
}

func syncBackupDirectory(name string) error {
	dir, err := os.Open(name)
	if err != nil {
		return err
	}
	defer dir.Close()
	return dir.Sync()
}

type rotationFile struct {
	name string
	info os.FileInfo
}

func (f rotationFile) unchanged(root *os.Root) bool {
	now, err := root.Lstat(f.name)
	return err == nil && now.Mode().IsRegular() && os.SameFile(f.info, now) &&
		f.info.Size() == now.Size() && f.info.ModTime().Equal(now.ModTime())
}

func (f rotationFile) verify(root *os.Root, record Backup) error {
	file, err := root.Open(f.name)
	if err != nil {
		return err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !os.SameFile(f.info, info) {
		return errors.New("备份文件已更换")
	}
	return verifyBackupFile(file, record.Checksum, &record)
}

func pinned(root *os.Root, name string) (bool, error) {
	_, err := root.Lstat(name + ".keep")
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	return err == nil, err
}

// 清单按创建顺序写入，时钟回拨和文件时间戳变化都不能改变最新回退点。
// 完整核对两份留存包与每份候选后才进行第一次删除。
func pruneManagedBackups(directory string, managed []Backup) ([]Backup, int, error) {
	if len(managed) <= routineBackupCount {
		return managed, 0, nil
	}
	root, err := os.OpenRoot(directory)
	if err != nil {
		return managed, 0, err
	}
	defer root.Close()
	dropped := map[string]bool{}
	var files []rotationFile
	seen := map[string]bool{}
	for i := len(managed) - 1; i >= 0; i-- {
		b := managed[i]
		if !b.managedAt(directory) || seen[b.ID] {
			return managed, 0, errors.New("归档名称、目录或校验记录不符合要求")
		}
		seen[b.ID] = true
		name := b.ID + ".zip"
		keep, err := pinned(root, name)
		if err != nil {
			return managed, 0, err
		}
		info, err := root.Lstat(name)
		if errors.Is(err, os.ErrNotExist) && i != len(managed)-1 && !keep {
			dropped[b.ID] = true
			continue
		}
		if err != nil || !info.Mode().IsRegular() || info.Size() != b.Size {
			return managed, 0, fmt.Errorf("%s 文件缺失或已变化", b.ID)
		}
		if keep && i != len(managed)-1 {
			continue
		}
		file := rotationFile{name, info}
		if err := file.verify(root, b); err != nil {
			return managed, 0, fmt.Errorf("%s 未通过复核：%w", b.ID, err)
		}
		if !keep {
			files = append(files, file)
		}
	}

	removed := 0
	for i := routineBackupCount; i < len(files); i++ {
		target := files[i]
		keep, pinErr := pinned(root, target.name)
		if pinErr != nil || keep || !target.unchanged(root) || !files[0].unchanged(root) || !files[1].unchanged(root) {
			err = fmt.Errorf("轮换期间文件或保护标记已变化，保留 %s", target.name)
			break
		}
		if err = root.Remove(target.name); err != nil {
			break
		}
		removed++
		dropped[strings.TrimSuffix(target.name, ".zip")] = true
	}
	return slices.DeleteFunc(managed, func(b Backup) bool { return dropped[b.ID] }), removed, err
}
