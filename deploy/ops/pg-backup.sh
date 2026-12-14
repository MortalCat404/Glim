#!/usr/bin/env sh
# PostgreSQL 17. Configure libpq with PGHOST, PGUSER, PGDATABASE and PGPASSFILE.
set -eu
umask 077
unset CDPATH
export LC_ALL=C

fail() { printf '%s\n' "$1" >&2; exit 1; }
usage() {
  echo 'pg-backup.sh [--mode base] [--format base|dump] [--backup-dir DIR] [--dry-run]'
  echo 'pg-backup.sh --mode wal-archive WAL_PATH WAL_NAME [--wal-dir DIR] [--dry-run]'
}
mode=base
format=base
root=${BACKUP_DIR:-./deploy/backups}
wal_dir=${WAL_ARCHIVE_DIR:-}
dry=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --mode)
      mode=${2:?missing mode}; shift 2
      if [ "$mode" = wal-archive ]; then
        source_file=${1:?missing WAL path}; name=${2:?missing WAL name}; shift 2
      fi ;;
    --format) format=${2:?missing format}; shift 2 ;;
    --backup-dir) root=${2:?missing directory}; shift 2 ;;
    --wal-dir) wal_dir=${2:?missing directory}; shift 2 ;;
    --dry-run) dry=true; shift ;;
    --help|-h) usage; exit 0 ;;
    *) usage >&2; exit 1 ;;
  esac
done
wal_dir=${wal_dir:-$root/wal}
case "$root:$wal_dir" in -*|*:-*) fail 'Invalid backup path' ;; esac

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
if [ -n "${PGDATA:-}" ]; then check_overlap "$PGDATA" "$wal_dir"; fi

sha() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"
  else shasum -a 256 "$1"; fi
}
# Custom command is one executable, never evaluated as shell text.
upload() {
  if [ -n "${BACKUP_UPLOAD_CMD:-}" ]; then
    command "$BACKUP_UPLOAD_CMD" "$1" "$2"
  elif [ -n "${BACKUP_S3_URI:-}" ]; then
    aws s3 cp "$1" "${BACKUP_S3_URI%/}/$2" --only-show-errors
  elif [ -n "${BACKUP_OSS_URI:-}" ]; then
    ossutil cp "$1" "${BACKUP_OSS_URI%/}/$2" -f
  fi >/dev/null 2>&1 || fail 'Backup upload failed. Local copy retained.'
}
stage=
cleanup() { if [ -n "$stage" ]; then rm -rf "$stage"; fi; }
trap cleanup 0
trap 'exit 1' HUP INT TERM

case "$mode:$format" in
  wal-archive:base)
    case "$name" in ''|*[!A-Za-z0-9.]*|.*) fail 'Invalid WAL filename' ;; esac
    printf '%s\n' "$name" | grep -Eq '^([0-9A-F]{24}(\.partial|\.[0-9A-F]{8}\.backup)?|[0-9A-F]{8}\.history)$' ||
      fail 'Invalid WAL filename'
    if "$dry"; then echo 'dry-run: checksum, archive WAL atomically and upload if configured'; exit 0; fi
    case "$wal_dir" in /*) ;; *) fail 'Set an absolute WAL archive path outside PGDATA' ;; esac
    [ -f "$source_file" ] && [ -s "$source_file" ] || fail 'Missing WAL input'
    mkdir -p "$wal_dir"
    # Serialize writers of the same name, including PostgreSQL retries.
    dest=$wal_dir/$name
    mkdir "$dest.lock" 2>/dev/null || fail 'WAL archive locked. Retry later.'
    stage=$dest.lock
    cp "$source_file" "$stage/data"
    digest=$(sha "$stage/data")
    digest=${digest%% *}
    if [ -e "$dest" ] || [ -L "$dest" ]; then
      [ -f "$dest" ] && [ ! -L "$dest" ] || fail 'Unsafe WAL destination'
      existing=$(sha "$dest")
      [ "${existing%% *}" = "$digest" ] || fail 'WAL checksum conflict. Refusing overwrite.'
    fi
    printf '%s  %s\n' "$digest" "$name" > "$stage/checksum"
    if [ -e "$dest.sha256" ] || [ -L "$dest.sha256" ]; then
      [ -f "$dest.sha256" ] && [ ! -L "$dest.sha256" ] &&
        cmp -s "$dest.sha256" "$stage/checksum" || fail 'WAL checksum conflict'
    else
      mv "$stage/checksum" "$dest.sha256"
    fi
    if [ ! -e "$dest" ]; then mv "$stage/data" "$dest"; fi
    # Flush the file and directory entries before reporting success to postgres.
    sync -f "$wal_dir" 2>/dev/null || sync
    # Content-address remote copies so different bytes cannot overwrite a segment.
    upload "$dest" "wal/$name/$digest"
    exit 0 ;;
  base:base) tool=pg_basebackup; files='base.tar pg_wal.tar backup_manifest' ;;
  base:dump) tool=pg_dump; files=glim.dump ;;
  *) usage >&2; exit 1 ;;
esac

if "$dry"; then echo "dry-run: $tool, backup-meta.json, SHA256SUMS and optional upload"; exit 0; fi
case "${PGDATABASE:-}" in ''|*[!a-zA-Z0-9_-]*) fail 'Set PGDATABASE to a simple database name' ;; esac
version=$(psql -X -w -qAt -v ON_ERROR_STOP=1 -c 'SHOW server_version_num' 2>/dev/null) ||
  fail 'Cannot query PostgreSQL version'
case "$version" in 17[0-9][0-9][0-9][0-9]) ;; *) fail 'PostgreSQL 17 required' ;; esac
mkdir -p "$root"
stamp=$(date -u '+%Y%m%dT%H%M%SZ')
stage=$(mktemp -d "$root/.partial.XXXXXXXX")
dest=$root/$stamp-$format-${stage##*.}
if [ "$format" = dump ]; then
  pg_dump --no-password --format=custom --no-owner --no-privileges --file="$stage/glim.dump" 2>/dev/null ||
    fail 'pg_dump failed'
else
  pg_basebackup --no-password --pgdata="$stage" --format=tar --wal-method=stream \
    --manifest-checksums=SHA256 2>/dev/null || fail 'pg_basebackup failed'
  # Refuse extra tablespace archives rather than silently losing them on restore.
  set -- "$stage"/*.tar
  [ "$#" -eq 2 ] || fail 'Expected only the default PostgreSQL tablespaces'
fi
(
  cd "$stage"
  bytes=0
  for file in $files; do
    [ -f "$file" ] && [ -s "$file" ] || fail 'Incomplete backup'
    size=$(wc -c < "$file")
    bytes=$((bytes + size))
  done
  printf '{"timestamp":"%s","pgVersion":%s,"mode":"base","format":"%s","sizeBytes":%s}\n' \
    "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$version" "$format" "$bytes" > .meta.tmp
  mv .meta.tmp backup-meta.json
  for file in $files backup-meta.json; do sha "$file" || exit 1; done > SHA256SUMS
)
mv "$stage" "$dest"
stage=
for file in $files backup-meta.json SHA256SUMS; do
  upload "$dest/$file" "base/${dest##*/}/$file"
done
printf 'Backup complete: %s\n' "${dest##*/}"
