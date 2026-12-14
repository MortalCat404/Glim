#!/bin/sh
set -eu
export LC_ALL=C

# Only substitute validated origins into the read-only, standalone local config.
origin_host() {
  case "$1" in
    *[!a-z0-9:./-]*) return 1 ;;
  esac
  printf '%s\n' "$1" | grep -Eq '^https?://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$' || return 1
  authority=${1#*://}
  printf '%s\n' "${authority%%:*}"
}

app_host=$(origin_host "$APP_ORIGIN") || { echo 'Invalid APP_ORIGIN' >&2; exit 1; }
API_UPSTREAM=${API_UPSTREAM:-}
if [ -n "$API_UPSTREAM" ]; then
  case "$API_UPSTREAM" in
    *[!a-zA-Z0-9:.-]*) echo 'Invalid API_UPSTREAM' >&2; exit 1 ;;
  esac
  printf '%s\n' "$API_UPSTREAM" | grep -Eq '^[a-zA-Z0-9][a-zA-Z0-9.-]*:[1-9][0-9]{0,4}$' &&
    [ "${API_UPSTREAM##*:}" -le 65535 ] || { echo 'Invalid API_UPSTREAM' >&2; exit 1; }
fi
SANDBOX_ORIGIN=${SANDBOX_ORIGIN:-}
sandbox_host=
PARENT_FRAME_SRC="'none'"
# Reject newlines before the line-oriented check. Never substitute raw input.
case "$SANDBOX_ORIGIN" in
  ''|*[!A-Za-z0-9:./-]*) ;;
  *)
    if printf '%s\n' "$SANDBOX_ORIGIN" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$'; then
      PARENT_FRAME_SRC="${SANDBOX_ORIGIN}"
      authority=${SANDBOX_ORIGIN#*://}
      sandbox_host=$(printf '%s' "${authority%%:*}" | tr '[:upper:]' '[:lower:]')
    fi ;;
esac
export PARENT_FRAME_SRC

ancestors=$APP_ORIGIN
if [ "$APP_ORIGIN" = 'http://glim.localhost:8080' ]; then
  ancestors="http://glim.localhost $APP_ORIGIN"
fi

filter=
if [ -z "$sandbox_host" ] || [ "$sandbox_host" = "$app_host" ]; then
  filter='/# BEGIN SANDBOX/,/# END SANDBOX/d'
fi

sed -e "$filter" \
    -e 's|set \$api_upstream "";|set $api_upstream "'"$API_UPSTREAM"'";|' \
    -e "s|server_name glim\.localhost;|server_name $app_host;|" \
    -e "s|server_name glim-sandbox\.localhost;|server_name $sandbox_host;|" \
    -e "/# BEGIN SANDBOX/,/# END SANDBOX/s|frame-ancestors [^;]*;|frame-ancestors $ancestors;|" \
    /etc/nginx/nginx.conf | envsubst '${PARENT_FRAME_SRC}' > /tmp/glim-nginx.conf

nginx -t -c /tmp/glim-nginx.conf
exec nginx -c /tmp/glim-nginx.conf -g 'daemon off;'
