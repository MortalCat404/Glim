# Backup, point-in-time recovery and alerts

[中文速查](#中文速查) · [Daily backup](#daily-job) · [Restore drill](#blank-host-drill) · [Alerts](#alerts)

A recovery point needs **PostgreSQL, media and keys**. A physical backup plus a continuous run of write-ahead log (WAL) files restores the cluster. A custom dump restores one database at dump time. Neither includes the local media volume or cloud bucket.

Keep a dated inventory of the application revision, database version, cluster identity, media versions, configuration and key references. Store `AUTH_SECRET` and `MASTER_ENCRYPTION_KEY` separately in protected escrow. Encrypt backup storage, restrict access and use an independent, versioned off-site copy. Checksums detect corruption. They cannot authenticate an archive replaced together with its checksums. Only restore trusted files.

## Prepare the archive

Use [PostgreSQL 17 continuous archiving](https://www.postgresql.org/docs/17/continuous-archiving.html) on the primary. The scripts need POSIX sh, `mktemp`, `tar`, `awk`, `cmp`, `sync`, `sha256sum` or `shasum`, and PostgreSQL 17 tools on `PATH`. Provision a backup role with database connection and replication privileges, matching `pg_hba.conf` rules and two free WAL sender slots for streamed base backups. A logical dump also requires read access to all application data. Use libpq environment settings and a private password file (0600), never a password in a command argument.

Keep `PGDATA` and `WAL_ARCHIVE_DIR` separate. Neither directory may contain the other. On the database host, set `PGDATA` to the actual cluster path and check both paths with `deploy/ops/pg-backup.sh --wal-dir "$WAL_ARCHIVE_DIR" --dry-run`. Both scripts resolve existing ancestors through symlinks, including when the destination has yet to be created. Restrict write access to these directories and their parents throughout the operation.

The storage overlays leave archiving off until a durable destination exists. For Compose, add the following to your private site override, alongside the HTTPS settings. Pre-create the external directory for the container's PostgreSQL OS user, with mode 0700. Use a separate destination per cluster and timeline history. Keep the mount outside PGDATA. The Compose `command` replaces the base list, so retain its durability settings.

```yaml
services:
  postgres:
    environment:
      WAL_ARCHIVE_DIR: /archive/wal
    volumes:
      - ./ops/pg-backup.sh:/opt/glim/pg-backup.sh:ro
      - "${GLIM_ARCHIVE_ROOT:?Choose dedicated persistent storage}:/archive"
    command:
      - postgres
      - -c
      - timezone=UTC
      - -c
      - password_encryption=scram-sha-256
      - -c
      - fsync=on
      - -c
      - synchronous_commit=on
      - -c
      - wal_level=replica
      - -c
      - archive_mode=on
      - -c
      - "archive_command=/opt/glim/pg-backup.sh --mode wal-archive %p %f"
      - -c
      - archive_timeout=300s
```

On a managed host use the same PostgreSQL settings with the installed script path. Plan a restart to enable archiving. Before the first base backup, have a database operator run `SELECT pg_switch_wal();` on an active primary. Check for a new segment and its `.sha256` sidecar, then monitor the archiver.

```sql
SELECT archived_count, last_archived_time, failed_count, last_failed_time
FROM pg_stat_archiver;
```

The helper locks a segment name, stages a copy on the destination filesystem and renames it atomically. An identical retry is safe. A conflict fails without replacing the archived bytes. Failed uploads return nonzero so PostgreSQL retries. Monitor free space in `pg_wal` and the archive. After a hard crash inspect any stale `.lock` directory and confirm no archiver owns it before removing that lock. Never delete unarchived segments to clear an alarm.

## Daily job

Use a protected scheduler environment. Set `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` (a simple name), `PGPASSFILE` and an absolute `BACKUP_DIR`. Example for a job whose working directory is the checkout, with `GLIM_ARCHIVE_ROOT` already set on the host.

```sh
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=glim PGDATABASE=glim
export BACKUP_DIR="${GLIM_ARCHIVE_ROOT:?}/snapshots"
deploy/ops/pg-backup.sh --dry-run
deploy/ops/pg-backup.sh --mode base
```

Schedule the last command once a day, for example at 02:00 UTC. Prevent overlapping jobs. The default [pg_basebackup](https://www.postgresql.org/docs/17/app-pgbasebackup.html) streams WAL and produces `base.tar`, `pg_wal.tar` and `backup_manifest`. This procedure supports the default tablespaces only. For a lighter export, use `deploy/ops/pg-backup.sh --format dump` to produce `glim.dump`. A dump cannot be used for WAL replay.

Each completed directory has a UTC name with a unique suffix, `backup-meta.json` (completion time, numeric server version, mode, format and payload bytes) and `SHA256SUMS`. Ignore partial directories. The script publishes locally before uploading. Check the exit status and remote manifest before declaring off-site success.

### Remote copies and retention

Select one upload method in each relevant job's environment. Installing a cloud CLI on the host does not install it inside PostgreSQL. For containerized archiving, use a reviewed image with the required executable and identity, or replicate the local archive independently and monitor replication lag.

| Setting | Behavior |
| --- | --- |
| `BACKUP_UPLOAD_CMD` | One trusted executable name or path receiving the local file and relative object key as two arguments. Return zero only on durable success. No shell expressions. |
| `BACKUP_S3_URI` | `aws s3 cp` to a dedicated `s3://` bucket/prefix using a scoped role or profile. |
| `BACKUP_OSS_URI` | `ossutil cp` to a dedicated `oss://` bucket/prefix using an independent identity. |

The order in the table is the selection order. Keep secrets and signed queries out of URIs. A snapshot uploads under `base/<directory>/` with `SHA256SUMS` last. WAL uploads under `wal/<filename>/<sha256>` so a conflicting upload cannot replace different bytes. On retrieval, reject ambiguous digests for the same segment. Verify the downloaded bytes against the object key, then rebuild the local layout with upload settings **unset**.

```sh
unset BACKUP_UPLOAD_CMD BACKUP_S3_URI BACKUP_OSS_URI
export WAL_ARCHIVE_DIR="${RESTORE_ROOT:?}/wal"
deploy/ops/pg-backup.sh --mode wal-archive "$DOWNLOADED_FILE" "$WAL_NAME"
```

Repeat for every required segment, backup history and timeline history file. Replicating the whole local archive with sidecars is also supported. Keep the oldest retained base plus **all** WAL needed from its start through the newest target. Account for replication delays and legal holds before expiring anything. Retain recoverable object versions for at least the same period, including originals and derivatives. Snapshot `glim_local_storage` separately for local deployments. Use lifecycle expiry on abandoned temporary uploads only after the upload window has closed.

## Blank-host drill

1. Isolate an empty host from production traffic and outgoing jobs. Install the same PG17 binaries, extensions, platform and locale. Restore trusted backups and media into independent storage. Keep API and worker stopped. Record start time, expected recovery point and recent reference codes for comparison.
2. Set `SNAPSHOT` to **one** downloaded backup directory. Set `RESTORE_ROOT` to a private absolute path owned by the database OS user, outside the original cluster. Use simple paths without spaces or shell metacharacters. Supply the restored database name and a role authorized to read all 30 tables. For physical recovery the role must be able to authenticate on a temporary local socket.
3. Choose the matching procedure below. Both verify all files against `SHA256SUMS` before running any PostgreSQL command. Dry runs with a snapshot perform checksum checks without connecting to a database. A dry run without a snapshot checks for overlap if both paths are supplied, then prints a plan.

### Logical restore

Create a fresh, isolated empty database from `template0` first. Set the connection variables explicitly for that destination and ensure the restoring role can create the required extensions.

```sh
export PGDATABASE=glim_drill
deploy/ops/pg-restore.sh --backup-dir "$SNAPSHOT" --dry-run
deploy/ops/pg-restore.sh --backup-dir "$SNAPSHOT"
```

The live check refuses an occupied database unless you add `--confirm-destructive`. Use that flag only after checking the target identity, fencing writers and securing a separate rollback copy. [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html) runs `--clean --if-exists --no-owner --no-privileges` in a single transaction. Reapply ownership and grants as appropriate. Unrelated objects can survive a clean restore. Prefer a fresh database.

### Physical restore and PITR

Run as the PostgreSQL OS account. Do **not** run `initdb` on the destination. Place the complete WAL archive under `$RESTORE_ROOT/wal`. Set `RECOVERY_TIME` to a real UTC timestamp after the base backup completed and within available WAL, for example `2026-01-15T08:30:00Z`. Omit the target flag to recover through the available end of WAL. A gap can look like the end of the archive, so independently verify continuity and the last expected transaction.

```sh
export PGDATABASE=glim
deploy/ops/pg-restore.sh --backup-dir "$SNAPSHOT" --data-dir "$RESTORE_ROOT/data" \
  --wal-dir "$RESTORE_ROOT/wal" --target-time "$RECOVERY_TIME" --dry-run
deploy/ops/pg-restore.sh --backup-dir "$SNAPSHOT" --data-dir "$RESTORE_ROOT/data" \
  --wal-dir "$RESTORE_ROOT/wal" --target-time "$RECOVERY_TIME"
```

The script rejects a running cluster and symlink targets. Before extracting anything, even during a dry run, it lists the members of both `base.tar` and `pg_wal.tar`. Only regular files and directories with relative paths and no `..` component are accepted. Links, devices, FIFOs and unreadable listings stop recovery. Keep the verified archives read-only during recovery.

With explicit `--confirm-destructive` a stopped PG17 directory is moved to a sibling ending in `.previous`. An existing rollback directory blocks replacement. Use a sibling directory on the same filesystem, never a volume mount point as the rename target.

The script extracts both archives, runs [pg_verifybackup](https://www.postgresql.org/docs/17/app-pgverifybackup.html), writes `recovery.signal` and a checksumming `restore_command`, and starts on a private Unix socket with TCP and archiving disabled. A time target promotes at the target. Set `PG_RECOVERY_TIMEOUT` in seconds for large restores (default 900). Inspect the protected `glim-recovery.log` if startup fails. Check the cluster is stopped before retrying in a fresh directory.

### Acceptance and cutover

A successful run prints `30/30` and counts by table. Physical recovery stops the verification server. Before exposing it, review the recovered configuration, remove completed recovery settings, configure a fresh WAL destination and re-enable archiving. Start the recovered server with its verified data directory. Keep the previous primary fenced.

Compare asset and user counts with the inventory, check an original checksum and a derivative, review restored job state and reconcile user disables, grants, sessions and one-time links issued or revoked since the target. Restoring old database state can undo a revocation. Invalidate stale access before permitting traffic. Confirm secrets, storage and application revision, then test login, search, media authorization and a new backup. Resume workers and traffic only after acceptance. Record elapsed time, the latest confirmed transaction and any data gap.

## Alerts

A scheduler or monitor must invoke the standalone Node 24 notifier. Set `WEBHOOK_URL` using secret injection. Optionally set `WEBHOOK_SECRET`, `WEBHOOK_PROVIDER` and `WEBHOOK_CHANNEL`. The channel is display context for chat cards. The webhook URL determines actual routing. The CLI does not read Compose files or poll the database.

```sh
if ! deploy/ops/pg-backup.sh --mode base; then
  node deploy/ops/webhook-alert.mjs --provider slack --severity warning \
    --event backup.failed --title "Glim backup failed" --message "Check archive health and free space."
  exit 1
fi
```

Use `generic` for JSON and optional `X-Glim-Signature-256` (HMAC-SHA256 over the exact request bytes with a `sha256=` prefix), [Feishu](https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot?lang=en-US) for signed interactive cards, [Slack](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/) for Block Kit or `discord` for embeds. Keep clocks synchronized for Feishu. Generic receivers should verify signatures in constant time and check timestamps for replay. Severity can be `info`, `warning`, `error` or `critical`.

Alert text is sanitized before formatting and signing. HTTP(S) and PostgreSQL URLs lose credentials, query strings and fragments. The notifier masks bearer tokens, credential assignments and key blocks. Generic JSON accepts only scalar details under `backupDir`, `format`, `exitCode`, `component`, `host`, `database`, `durationMs`, `tableCount`, `version`, `stage`, `reason` and `attempt`. Keep sensitive data out of URL paths and free text.

Use public HTTPS destinations. Mixed private/public DNS answers and redirects fail closed. The deadline is ten seconds including lookup. `--allow-http-local` permits HTTP only on explicit loopback test destinations. Never put credentials, signed links, personal data or raw failure logs in alerts. Monitor missed backups and notification failures independently.

For a local code check without PostgreSQL or cloud credentials run `node_modules/.bin/vitest run deploy/ops/__tests__/ops.spec.ts --config deploy/ops/vitest.config.mjs`. The suite uses command doubles. Schedule real restore drills separately.

## 中文速查

**备份范围**包括数据库、媒体和独立保管的密钥。数据库备份不会包含本地媒体卷或云端对象。对备份加密，限制访问，异地保留带版本的副本。校验和只能发现内容变化，恢复时必须确认备份来源可信。

1. **先启用 WAL 归档。** 按[归档配置](#prepare-the-archive)为 PostgreSQL 17 挂载脚本和独立持久目录。切换 WAL 后，确认归档目录中出现文件及其 `.sha256` 校验文件，并检查 `pg_stat_archiver`。持续监控失败次数和剩余空间。
2. **每天执行基础备份。** 设置 libpq 连接参数与权限为 0600 的密码文件，指定绝对路径 `BACKUP_DIR`。默认物理备份配合连续 WAL 可做时间点恢复。使用 `--format dump` 可导出单库，恢复点固定在导出时。上传方式从自定义程序、S3 和 OSS 中任选一种。最早保留的基础备份所需的 WAL、时间线历史和媒体版本必须一起保留。
3. **在隔离的新主机上演练。** 停止 API 和 Worker，先用 `--backup-dir` 和 `--dry-run` 校验完整性。备份和恢复都会解析已有祖先目录的符号链接，拒绝数据目录与 WAL 归档目录相同或互相包含。逻辑恢复使用空库。物理恢复会先检查两份 tar，仅接受不含 `..` 分量的相对路径普通文件和目录。使用独立的空目录和完整 WAL，按需指定带时区的 `--target-time`。确认目标和回退副本后才可使用 `--confirm-destructive`。物理恢复成功后，脚本会停止临时数据库。
4. **验收后再切流。** 核对 30 张表的行数、最近一笔已知业务、原件摘要和预览文件。恢复旧快照可能使已撤销的授权重新生效，需要核对账号、会话、授权和一次性链接。恢复归档并验证新备份，再启动 Worker 和业务流量。
5. **告警独立调度。** 将 `WEBHOOK_URL` 和可选密钥私下注入监控任务。脚本支持通用 JSON、飞书、Slack 和 Discord，格式化及签名前先过滤详情字段并脱敏。只发送事件摘要，禁止附带原始日志、凭据或签名链接。
