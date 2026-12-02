// Package director validates model output with the same compiler as the canvas.
package director

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"
)

//go:generate bun ../../../web/scripts/build-director-validator.mjs
//go:embed validator.cjs
var validator []byte

//go:embed templates.json
var Templates string

type Actor struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Request struct {
	Protocol string          `json:"protocol"`
	SceneID  string          `json:"sceneId"`
	Actors   []Actor         `json:"actors,omitempty"`
	Scene    json.RawMessage `json:"scene,omitempty"`
	Value    json.RawMessage `json:"value"`
}

// The temporary file contains only the embedded program. Project data is supplied on stdin.
func Validate(ctx context.Context, request Request) error {
	payload, err := json.Marshal(request)
	if err != nil {
		return err
	}
	file, err := os.CreateTemp("", "yingxue-director-*.cjs")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(validator)
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", "--max-old-space-size=128", file.Name())
	cmd.Stdin = bytes.NewReader(payload)
	output, err := cmd.Output()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		if len(output) > 0 && len(output) <= 96 {
			return fmt.Errorf("预演计划未通过画布校验 (%s)", strings.TrimSpace(string(output)))
		}
		return fmt.Errorf("导演台校验器无法运行：%w", err)
	}
	if string(output) != "ok" {
		return errors.New("导演台校验器未确认结果")
	}
	return nil
}
