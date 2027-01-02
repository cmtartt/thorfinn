#!/usr/bin/env bash
# Runs an admin command on the server:
#   deploy/admin.sh make-admin <handle>
#   deploy/admin.sh make-official <handle>  gives that account the official handle
#   deploy/admin.sh invite                 a single-use code, only if the site is invite-only
#   deploy/admin.sh run-bots               run the site's bots now (they also run every day)
#   deploy/admin.sh check-samples          test the automatic check on made-up posts
#   deploy/admin.sh try-pictures           score each version of the picture rules on the drawings
#   deploy/admin.sh check-stats            how often it was right
#   deploy/admin.sh holds                  accounts kept as evidence, with what a report about them needs
#   deploy/admin.sh release-hold <handle>  stop keeping one, once the law no longer needs it
#   deploy/admin.sh purge                  erase deleted accounts now (it also runs every night)
#   deploy/admin.sh logs                   the server's last 100 log lines
source "$(dirname "$0")/common.sh"
case "${1:-}" in
  logs) on_server "Show logs" "journalctl -u site -u site-purge -u site-bots -n 100 --no-pager";;
  invite|purge|holds|run-bots|check-samples|try-pictures|check-stats) on_server "Admin: $1" "/usr/local/bin/site-admin $1";;
  make-admin|make-official|release-hold)
    [[ "${2:-}" =~ ^[A-Za-z0-9_]{3,30}$ ]] || fail "Usage: deploy/admin.sh $1 <handle>"
    on_server "Admin: $1" "/usr/local/bin/site-admin $1 $2";;
  *) sed -n '2,14s/^# \{0,1\}//p' "$0"; exit 1;;
esac
