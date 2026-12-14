#!/usr/bin/env sh
# Blank-host restore. Run physical recovery as the PostgreSQL OS account.
set -eu
umask 077
unset CDPATH TAR_OPTIONS QUOTING_STYLE
export LC_ALL=C
fail() { printf '%s\n' "$1" >&2; exit 1; }
usage() {
  echo 'pg-restore.sh --backup-dir DIR [--dry-run] [--confirm-destructive]'
  echo '  Physical only: --data-dir ABS_DIR --wal-dir ABS_DIR [--target-time ISO-8601]'
}
sha() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"
  else shasum -a 256 "$1"; fi
}

# PostgreSQL restore_command calls a private copy of this script from PGDATA.
# Missing WAL is normal at end of archive. Corrupt WAL must abort startup.
if [ "${1:-}" = --fetch-wal ]; then
  [ "$#" = 4 ] || exit 126
  case "$3" in ''|.*|*[!A-Za-z0-9.]*) exit 126 ;; esac
  case "$4" in pg_wal/RECOVERYXLOG|pg_wal/RECOVERYHISTORY) ;; *) exit 126 ;; esac
  [ -d "$2" ] && [ -r "$2" ] && [ -x "$2" ] || exit 126
  if [ ! -e "$2/$3" ] && [ ! -e "$2/$3.sha256" ]; then exit 1; fi
  [ -f "$2/$3" ] && [ ! -L "$2/$3" ] && [ -f "$2/$3.sha256" ] && [ ! -L "$2/$3.sha256" ] || exit 126
  expect=$(cat "$2/$3.sha256") || exit 126
  cp "$2/$3" "$4" || exit 126
  actual=$(sha "$4") || exit 126
  [ "${actual%% *}  $3" = "$expect" ] || exit 126
  exit 0
fi

backup=
data=
wal=${WAL_ARCHIVE_DIR:-}
target=
confirm=false
dry=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --backup-dir|--backup) backup=${2:?missing backup directory}; shift 2 ;;
    --data-dir|--pgdata) data=${2:?missing target directory}; shift 2 ;;
    --wal-dir) wal=${2:?missing archive directory}; shift 2 ;;
    --target-time) target=${2:?missing recovery target}; shift 2 ;;
    --confirm-destructive) confirm=true; shift ;;
    --dry-run) dry=true; shift ;;
    --help|-h) usage; exit 0 ;;
    *) usage >&2; exit 1 ;;
  esac
done

# Compare physical paths with a trailing slash, even for a future directory.
# Resolve the deepest existing ancestor and reject dangling symlinks.
physical_dir() {
  dir=$1
  case "$dir" in /*) ;; *) dir="$(pwd -P)/$dir" ;; esac
  suffix=
  while [ ! -d "$dir" ]; do
    [ ! -L "$dir" ] && [ ! -e "$dir" ] || return 1
    case "${dir##*/}" in
      ''|.) ;;
      ..) return 1 ;;
      *) suffix="/${dir##*/}$suffix" ;;
    esac
    dir=${dir%/*}
    dir=${dir:-/}
  done
  prefix=$(cd -P "$dir" && pwd -P) || return 1
  printf '%s%s/\n' "${prefix%/}" "$suffix"
}
check_overlap() {
  data_path=$(physical_dir "$1") || fail 'Cannot resolve PGDATA'
  wal_path=$(physical_dir "$2") || fail 'Cannot resolve WAL archive'
  case "$wal_path" in "$data_path"*) fail 'Keep the WAL archive outside PGDATA' ;; esac
  case "$data_path" in "$wal_path"*) fail 'Keep PGDATA outside the WAL archive' ;; esac
}
if [ -n "$data" ] && [ -n "$wal" ]; then check_overlap "$data" "$wal"; fi
if [ -z "$backup" ] && "$dry"; then
  echo 'dry-run: verify SHA256SUMS, check destination, restore and count 30 tables'
  exit 0
fi
[ -d "$backup" ] && [ ! -L "$backup" ] || fail 'Provide a backup directory'
case "$backup" in -*) fail 'Invalid backup directory' ;; esac
if [ -f "$backup/glim.dump" ]; then
  format=dump
  files=glim.dump
else
  format=base
  files='base.tar pg_wal.tar backup_manifest'
fi
# Reconstruct the *complete* manifest from fixed filenames. Never open a path
# supplied by a manifest, accept an incomplete list or follow payload symlinks.
(
  cd "$backup" || exit 1
  [ -s SHA256SUMS ] && [ -f SHA256SUMS ] && [ ! -L SHA256SUMS ] || exit 1
  manifest=$(cat SHA256SUMS) || exit 1
  actual=$(
    for file in $files backup-meta.json; do
      [ -s "$file" ] && [ -f "$file" ] && [ ! -L "$file" ] || exit 1
      sha "$file" || exit 1
    done
  ) || exit 1
  [ "$manifest" = "$actual" ]
) || fail 'SHA256SUMS verification failed. Restore stopped.'
echo 'SHA256SUMS verified.'

# Inspect both archives before staging either. GNU and BSD tar use different
# metadata columns. Match path boundaries without assuming a filename column.
inspect_archive() {
  listing=$(tar -tvf "$1" 2>&1) || fail 'Cannot inspect tar archive'
  printf '%s\n' "$listing" | awk '
    !/^[-d]/ || / link to / { exit 1 }
    /[[:space:]]\// || /[[:space:]\/]\.\.(\/|$)/ { exit 1 }
  ' || fail 'Unsafe tar member. Restore stopped.'
}
if [ "$format" = base ]; then
  inspect_archive "$backup/base.tar"
  inspect_archive "$backup/pg_wal.tar"
fi
if ! "$dry"; then
  case "${PGDATABASE:-}" in ''|*[!a-zA-Z0-9_-]*) fail 'Set PGDATABASE to a simple database name' ;; esac
fi

query() {
  psql -X -w -qAt -v ON_ERROR_STOP=1 -c "$1" 2>/dev/null || fail 'PostgreSQL query failed'
}
verify() {
  [ "$(query 'SELECT pg_is_in_recovery()')" = f ] || fail 'Still recovering'
  tables='users user_invites password_resets external_identities agent_grants spaces space_members
    domains techniques technique_relations assets asset_versions annotations collections collection_items
    citations upload_sessions audit_logs system_settings domain_events accounts oauth_access_tokens
    oauth_client_assertions oauth_client_resources oauth_clients oauth_consents oauth_refresh_tokens
    oauth_resources sessions verifications'
  sql=
  for table in $tables; do
    sql="${sql}${sql:+ UNION ALL }SELECT '$table', count(*) FROM public.$table
      HAVING EXISTS (SELECT FROM pg_catalog.pg_tables WHERE schemaname='public' AND tablename='$table')"
  done
  counts=$(query "$sql")
  [ "$(printf '%s\n' "$counts" | grep -Ec '^[a-z_]+\|[0-9]+$')" = 30 ] ||
    fail 'Expected 30 readable Glim tables'
  printf 'Recovery verified (%s), 30/30 tables. Table|rows\n%s\n' "$format" "$counts"
}

if [ "$format" = dump ]; then
  [ -z "$data$target" ] || fail 'Logical dumps cannot perform PITR or populate PGDATA'
  if "$dry"; then echo 'dry-run: check database, pg_restore and verify 30 tables'; exit 0; fi
  case "$(query 'SHOW server_version_num')" in 17[0-9][0-9][0-9][0-9]) ;; *) fail 'PostgreSQL 17 required' ;; esac
  # Include objects outside public and non-table objects such as functions.
  occupied=$(query "SELECT EXISTS (
    SELECT 1 FROM pg_catalog.pg_namespace n
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND
      (n.nspname <> 'public' OR EXISTS (SELECT FROM pg_catalog.pg_class WHERE relnamespace=n.oid)
       OR EXISTS (SELECT FROM pg_catalog.pg_proc WHERE pronamespace=n.oid)
       OR EXISTS (SELECT FROM pg_catalog.pg_type WHERE typnamespace=n.oid))
    UNION ALL SELECT 1 FROM pg_catalog.pg_largeobject_metadata)")
  case "$occupied" in
    f) ;;
    t) "$confirm" || fail 'Non-empty database. Refusing restore without --confirm-destructive.' ;;
    *) fail 'Cannot determine whether the database is empty' ;;
  esac
  pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction \
    --exit-on-error --no-password --dbname="$PGDATABASE" "$backup/glim.dump" 2>/dev/null ||
    fail 'pg_restore failed'
  verify
  exit 0
fi

# These paths are also consumed by PostgreSQL configuration and a shell.
for path in "$data" "$wal"; do
  case "$path" in
    *[!a-zA-Z0-9_/.-]*|*/../*|*/..|*/./*|*/.|*/|*//*) fail 'Unsafe recovery path' ;;
    /*) ;;
    *) fail 'Physical recovery needs absolute --data-dir and --wal-dir' ;;
  esac
done
[ -d "$wal" ] && [ -r "$wal" ] && [ -x "$wal" ] || fail 'Missing WAL archive'
[ ! -L "$data" ] && [ ! -e "$data/postmaster.pid" ] || fail 'Unsafe or running PGDATA'
if [ -n "$target" ]; then
  case "$target" in *[!0-9TZ:.+-]*) fail 'Unsafe target time' ;; esac
  printf '%s\n' "$target" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' ||
    fail 'Expected an ISO-8601 target with time zone'
fi
occupied=false
if [ -e "$data" ]; then
  [ -d "$data" ] && [ -r "$data" ] && [ -x "$data" ] || fail 'Invalid PGDATA directory'
  entries=$(ls -A "$data") || fail 'Cannot inspect PGDATA'
  if [ -n "$entries" ]; then
    "$confirm" || fail 'Non-empty PGDATA. Refusing restore without --confirm-destructive.'
    [ -f "$data/PG_VERSION" ] && [ "$(cat "$data/PG_VERSION")" = 17 ] || fail 'Expected a stopped PG17 cluster'
    occupied=true
  fi
fi
if "$dry"; then echo 'dry-run: assemble base + recovery.signal, replay WAL and verify 30 tables'; exit 0; fi
[ "$(id -u)" != 0 ] || fail 'Run as the PostgreSQL OS account'
work=$(mktemp -d "$data.restore.XXXXXXXX")
socket=
started=false
cleanup() {
  if "$started"; then
    pg_ctl -D "$data" -m fast -w stop >/dev/null 2>&1 || echo 'Check recovery server status' >&2
  fi
  if [ -n "$socket" ]; then rmdir "$socket" 2>/dev/null || :; fi
  if [ -n "$work" ]; then rm -rf "$work"; fi
}
trap cleanup 0
trap 'exit 1' HUP INT TERM
tar -xf "$backup/base.tar" -C "$work"
[ "$(cat "$work/PG_VERSION")" = 17 ] || fail 'Expected PG17 backup'
mkdir -p "$work/pg_wal"
tar -xf "$backup/pg_wal.tar" -C "$work/pg_wal"
cp "$backup/backup_manifest" "$work/backup_manifest"
pg_verifybackup "$work" >/dev/null 2>&1 || fail 'PostgreSQL backup verification failed'
cp "$0" "$work/glim-restore.sh"
{
  # Do not inherit a previous drill's recovery point or cleanup hooks.
  printf "\narchive_mode = off\narchive_cleanup_command = ''\nrecovery_end_command = ''\n"
  printf "recovery_target = ''\nrecovery_target_lsn = ''\nrecovery_target_name = ''\nrecovery_target_xid = ''\n"
  printf "recovery_target_time = ''\nrecovery_target_timeline = 'latest'\nrecovery_target_inclusive = on\n"
  printf "restore_command = 'sh ./glim-restore.sh --fetch-wal %s %%f %%p'\n" "$wal"
  if [ -n "$target" ]; then
    printf "recovery_target_time = '%s'\nrecovery_target_action = 'promote'\n" "$target"
  fi
} >> "$work/postgresql.auto.conf"
touch "$work/recovery.signal"
[ ! -L "$data" ] && [ ! -e "$data/postmaster.pid" ] || fail 'PGDATA changed during staging'
if "$occupied"; then
  [ ! -e "$data.previous" ] && [ ! -L "$data.previous" ] || fail 'Previous cluster already exists'
  mv "$data" "$data.previous"
elif [ -d "$data" ]; then
  rmdir "$data"
fi
[ ! -e "$data" ] || fail 'PGDATA changed during staging'
mv "$work" "$data"
work=
# Isolate first startup from other instances, clients and the original archive.
socket=$(mktemp -d "${TMPDIR:-/tmp}/glim-pg.XXXXXXXX")
case "$socket" in *[!a-zA-Z0-9_/.-]*) fail 'Use a simple TMPDIR path' ;; esac
unset PGHOSTADDR PGSERVICE PGOPTIONS
export PGHOST="$socket" PGPORT=5432
started=true
pg_ctl -D "$data" -l "$data/glim-recovery.log" -t "${PG_RECOVERY_TIMEOUT:-900}" -w start \
  -o "-k $socket -p 5432 -c data_directory=$data -c listen_addresses='' -c archive_mode=off -c hot_standby=off" >/dev/null 2>&1 ||
  fail 'Recovery startup failed. Inspect the private recovery log.'
verify
pg_ctl -D "$data" -m fast -w stop >/dev/null 2>&1 || fail 'Recovery shutdown failed'
started=false
echo 'Cluster stopped. Review configuration and enable a fresh archive before cutover.'
