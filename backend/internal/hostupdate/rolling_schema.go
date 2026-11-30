package hostupdate

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"

	"infinite-canvas/backend/internal/rolloutschema"
)

func (m *Manager) migrateForRollout(composePath, version string, images deploymentImages, command string, output io.Writer, args ...string) error {
	return m.composeWithImages(composePath, version, images, m.config.StepTimeout, output,
		append([]string{"run", "--rm", "--no-deps", "-T", "migrate", command}, args...)...)
}

type rollingSchemaChange uint8

const (
	rollingSchemaUnchanged rollingSchemaChange = iota
	rollingSchemaArchive
	rollingSchemaV190
	rollingSchemaAutomatic
)

func (m *Manager) checkRollingSchema(composePath string, release Release, images deploymentImages) (rollingSchemaChange, error) {
	verifyErr := m.migrateForRollout(composePath, release.Version, images, "verify", nil)
	if verifyErr == nil {
		return rollingSchemaUnchanged, nil
	}
	manifest := release.Manifest
	const archiveDigest = "sha256:498273b9e1cc8b63b04883926211055a776febc9ad1e3dda3e41037cbc4d4553"
	var change rollingSchemaChange
	var from, target int
	switch {
	case manifest == nil || !strings.HasSuffix(images.backend, "@"+manifest.BackendDigest):
		return rollingSchemaUnchanged, verifyErr
	case m.config.Repository == "luxueqi123/yingxue" && m.config.UpstreamRepository == "ddcat-ai/open-ai-canvas" &&
		!release.Prerelease && manifest.validFor(release.Version) && manifest.RollingProtocol == 1 && manifest.RollingMigrationProtocol == rolloutschema.Protocol:
		return rollingSchemaAutomatic, nil
	case release.Version == "v2026.11.25-yingxue.278" && manifest.Revision == "674acdf7fb44b2f559fc25f2ba478eab615f5e3a" && manifest.BackendDigest == archiveDigest:
		change, from, target = rollingSchemaArchive, 118, 119
	case m.config.Repository == "luxueqi123/yingxue" && m.config.UpstreamRepository == "ddcat-ai/open-ai-canvas" &&
		!release.Prerelease && manifest.validFor(release.Version) && manifest.RollingProtocol == 1 &&
		manifest.UpstreamVersion == "v1.9.0" && manifest.BackendDigest == m.config.RehearsedV190Digest:
		change, from, target = rollingSchemaV190, 119, 128
	default:
		return rollingSchemaUnchanged, verifyErr
	}
	var output bytes.Buffer
	if err := m.migrateForRollout(composePath, release.Version, images, "status", &output); err != nil {
		return rollingSchemaUnchanged, errors.Join(verifyErr, err)
	}
	var schema struct {
		Current        int  `json:"current"`
		Expected       int  `json:"expected"`
		YingceCurrent  int  `json:"yingceCurrent"`
		YingceExpected int  `json:"yingceExpected"`
		Ready          bool `json:"ready"`
	}
	if err := json.Unmarshal(output.Bytes(), &schema); err != nil {
		return rollingSchemaUnchanged, fmt.Errorf("读取目标数据库迁移状态：%w", err)
	}
	if schema.Current != from || schema.Expected != target || schema.YingceCurrent != 4 || schema.YingceExpected != 4 || schema.Ready {
		return rollingSchemaUnchanged, verifyErr
	}
	return change, nil
}

func (m *Manager) rollingSchemaArgument(composePath string, release Release, images deploymentImages) (string, error) {
	var output bytes.Buffer
	if err := m.migrateForRollout(composePath, release.Version, images, "rolling-plan", &output); err != nil {
		return "", err
	}
	var plan rolloutschema.Plan
	if err := json.Unmarshal(output.Bytes(), &plan); err != nil {
		return "", fmt.Errorf("读取新版镜像的迁移计划：%w", err)
	}
	return plan.Argument()
}

// Keep the additive DDL and concurrent application writes when recovering the old slot.
const restoreArchiveSchemaSQL = `
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(73123910420260830);
DO $rollback$
DECLARE
  schema_version integer;
BEGIN
  SELECT max(version) INTO schema_version FROM yingxue_upstream_schema_migrations;
  IF schema_version = 118 THEN
    RETURN;
  END IF;
  IF schema_version IS DISTINCT FROM 119 THEN
    RAISE EXCEPTION 'Unexpected database schema, refusing rollback';
  END IF;
  LOCK TABLE cloud_agent_executions, cloud_agent_history_archives IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM cloud_agent_history_archives)
     OR EXISTS (SELECT 1 FROM cloud_agent_executions WHERE history_compacted OR compacted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Agent history has been archived, refusing rollback';
  END IF;
  DELETE FROM yingxue_upstream_schema_migrations
  WHERE version = 119 AND name = 'cloud_agent_history_archives'
    AND checksum = 'sha256:cloud-agent-history-archives-v110-20261123';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unexpected migration record, refusing rollback';
  END IF;
END
$rollback$;
COMMIT;
`

// The new slot has not taken public traffic. The added columns, tables, indexes and
// insert-only templates can remain so the old slot can continue its work and retry.
const restoreV190SchemaSQL = `
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(73123910420260830);
DO $rollback$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM yingxue_upstream_schema_migrations WHERE version = 119
      AND name = 'cloud_agent_history_archives'
      AND checksum = 'sha256:cloud-agent-history-archives-v110-20261123'
  ) OR EXISTS (
    SELECT 1 FROM yingxue_upstream_schema_migrations AS applied
    WHERE applied.version > 119 AND NOT EXISTS (
      SELECT 1 FROM (VALUES
        (120, 'redeem_batch_limits_and_capability_pools', 'sha256:redeem-batch-limits-and-capability-pools-v111-20261125'),
        (121, 'drama_cast_category', 'sha256:drama-cast-category-v112'),
        (122, 'drama_episode_rewrite_review', 'sha256:drama-episode-rewrite-review-v113'),
        (123, 'api_log_protocol_snapshot', 'sha256:api-log-protocol-snapshot-v114'),
        (124, 'drama_episode_novel_dialogue_mode', 'sha256:drama-episode-novel-dialogue-mode-v115'),
        (125, 'drama_episode_source_windows', 'sha256:drama-episode-source-windows-v116'),
        (126, 'drama_settings_presets', 'sha256:drama-settings-presets-v117'),
        (127, 'drama_video_edit_points', 'sha256:drama-video-edit-points-v118'),
        (128, 'creative_mcp_market_templates', 'sha256:creative-mcp-market-templates-v119')
      ) AS planned(version, name, checksum)
      WHERE (planned.version, planned.name, planned.checksum) = (applied.version, applied.name, applied.checksum)
    )
  ) THEN
    RAISE EXCEPTION 'Unexpected migration record, refusing rollback';
  END IF;
  DELETE FROM yingxue_upstream_schema_migrations WHERE version > 119;
END
$rollback$;
COMMIT;
`

func (m *Manager) restoreRollingSchema(version string, change rollingSchemaChange) error {
	statements := restoreArchiveSchemaSQL
	if change == rollingSchemaV190 {
		statements = restoreV190SchemaSQL
	}
	values, err := readEnvFile(m.envPath())
	if err != nil {
		return err
	}
	err = m.compose(m.composePath(), version, m.config.StepTimeout, nil, "exec", "-T", "postgres", "psql",
		"-X", "-v", "ON_ERROR_STOP=1", "-U", firstNonEmpty(values["POSTGRES_USER"], "open_ai_canvas"),
		"-d", firstNonEmpty(values["POSTGRES_DB"], "open_ai_canvas"), "-c", statements)
	if err != nil {
		return fmt.Errorf("恢复升级前的迁移记录：%w", err)
	}
	return nil
}
