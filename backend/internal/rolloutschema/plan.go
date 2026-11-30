package rolloutschema

import (
	"encoding/json"
	"errors"
)

const Protocol = 1

type Version struct {
	Main   int64 `json:"main"`
	Yingce int64 `json:"yingce"`
}

type Migration struct {
	Version  int64  `json:"version"`
	Name     string `json:"name"`
	Checksum string `json:"checksum"`
}

type Plan struct {
	From   Version     `json:"from"`
	To     Version     `json:"to"`
	Main   []Migration `json:"main"`
	Yingce []Migration `json:"yingce"`
}

func (p Plan) Validate() error {
	if p.From.Main <= 0 || p.From.Yingce <= 0 || p.From == p.To ||
		!validSuffix(p.From.Main, p.To.Main, p.Main) || !validSuffix(p.From.Yingce, p.To.Yingce, p.Yingce) {
		return errors.New("在线迁移需要可核对的连续新增记录")
	}
	return nil
}

func validSuffix(from, to int64, records []Migration) bool {
	if to < from || to-from != int64(len(records)) {
		return false
	}
	for i, record := range records {
		if record.Version != from+int64(i)+1 || record.Name == "" || record.Checksum == "" {
			return false
		}
	}
	return true
}

func (p Plan) Argument() (string, error) {
	if err := p.Validate(); err != nil {
		return "", err
	}
	data, err := json.Marshal(p)
	return string(data), err
}
