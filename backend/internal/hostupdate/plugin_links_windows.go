package hostupdate

import (
	"os"
	"syscall"
)

func pluginSingleLink(file *os.File) (bool, error) {
	var info syscall.ByHandleFileInformation
	err := syscall.GetFileInformationByHandle(syscall.Handle(file.Fd()), &info)
	return info.NumberOfLinks == 1, err
}
