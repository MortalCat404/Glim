#!/bin/sh
set -eu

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
sandbox_host=
if [ -n "$SANDBOX_ORIGIN" ]; then
  sandbox_host=$(origin_host "$SANDBOX_ORIGIN") || { echo 'Invalid SANDBOX_ORIGIN' >&2; exit 1; }
fi

ancestors=$APP_ORIGIN
if [ "$APP_ORIGIN" = 'http://glim.localhost:8080' ]; then
  ancestors="http://glim.localhost $APP_ORIGIN"
fi

filter=
if [ -z "$sandbox_host" ] || [ "$sandbox_host" = "$app_host" ]; then
  filter='/# BEGIN SANDBOX/,/# END SANDBOX/d'
fi

sed -e "$filter" \
    -e "s|server_name glim\.localhost;|server_name $app_host;|" \
    -e "s|server_name glim-sandbox\.localhost;|server_name $sandbox_host;|" \
    -e "s|frame-ancestors [^;]*;|frame-ancestors $ancestors;|" \
    /etc/nginx/nginx.conf > /tmp/glim-nginx.conf

nginx -t -c /tmp/glim-nginx.conf
exec nginx -c /tmp/glim-nginx.conf -g 'daemon off;'
