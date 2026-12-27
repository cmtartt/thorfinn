# shellcheck shell=bash
# Shared by the scripts here. Not run directly.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
fail() { echo "$*" >&2; exit 1; }
[ -f deploy/site.conf ] || fail "First copy deploy/site.conf.example to deploy/site.conf and fill it in."
# shellcheck disable=SC1091
source deploy/site.conf
for name in SITE SITE_PACK DOMAIN ALERT_EMAIL AWS_REGION; do [ -n "${!name:-}" ] || fail "deploy/site.conf is missing $name"; done
case "$DOMAIN$ALERT_EMAIL" in *your-domain.com*) fail "deploy/site.conf still has the example domain in it.";; esac
case "${AI_CHECK:-off}" in on|off) ;; *) fail "AI_CHECK in deploy/site.conf must be on or off";; esac
export AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION" AWS_PAGER=""
command -v aws >/dev/null || fail "The AWS command line tool isn't installed. See deploy/GUIDE.md."
aws sts get-caller-identity >/dev/null 2>&1 || fail "You aren't signed in to AWS. Run 'aws login' (or 'aws sso login'), then try again."
STACK="site-$SITE"

output() { # one value from the stack
  aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
# Runs a command on the server and shows what it printed. No SSH and no open ports.
on_server() {
  local id status server
  server=$(output ServerId)
  # A new server takes a minute or two to report in.
  for _ in $(seq 60); do
    [ "$(aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$server" --query 'InstanceInformationList[0].PingStatus' --output text)" = Online ] && break
    printf . >&2; sleep 5
  done
  id=$(aws ssm send-command --instance-ids "$server" --document-name AWS-RunShellScript --comment "$1" \
    --parameters "$(node -e 'console.log(JSON.stringify({ commands: [process.argv[1]], executionTimeout: ["900"] }))' "$2")" --query Command.CommandId --output text)
  while :; do
    sleep 3
    status=$(aws ssm get-command-invocation --command-id "$id" --instance-id "$server" --query Status --output text 2>/dev/null || echo Pending)
    case "$status" in Pending|InProgress|Delayed) printf . >&2;; *) echo >&2; break;; esac
  done
  aws ssm get-command-invocation --command-id "$id" --instance-id "$server" --query StandardOutputContent --output text
  [ "$status" = Success ] || { aws ssm get-command-invocation --command-id "$id" --instance-id "$server" --query StandardErrorContent --output text >&2; return 1; }
}
