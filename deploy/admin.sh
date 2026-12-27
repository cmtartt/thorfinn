#!/usr/bin/env bash
# Runs an admin command on the server:
#   deploy/admin.sh invite                 a single-use invite code
#   deploy/admin.sh make-admin <handle>
#   deploy/admin.sh purge                  erase deleted accounts now (it also runs every night)
#   deploy/admin.sh logs                   the server's last 100 log lines
source "$(dirname "$0")/common.sh"
case "${1:-}" in
  logs) on_server "Show logs" "journalctl -u site -u site-purge -n 100 --no-pager";;
  invite|purge) on_server "Admin: $1" "/usr/local/bin/site-admin $1";;
  make-admin)
    [[ "${2:-}" =~ ^[A-Za-z0-9_]{3,30}$ ]] || fail "Usage: deploy/admin.sh make-admin <handle>"
    on_server "Admin: make-admin" "/usr/local/bin/site-admin make-admin $2";;
  *) sed -n '2,7s/^# \{0,1\}//p' "$0"; exit 1;;
esac
