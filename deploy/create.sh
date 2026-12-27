#!/usr/bin/env bash
# Creates the site in AWS, or applies changes to site.conf and site.yaml. Safe to run again.
# With --new-server it also replaces the server with one on the latest Amazon Linux; run ship.sh right after.
source "$(dirname "$0")/common.sh"

echo "AWS account: $(aws sts get-caller-identity --query Account --output text), region $AWS_REGION"
echo "Site:        $SITE at https://$DOMAIN, using the $SITE_PACK pack"
IMAGE=""; NEW_SITE=""
STATUS=$(aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].StackStatus" --output text 2>/dev/null || echo NONE)
if [ "$STATUS" = ROLLBACK_COMPLETE ]; then
  echo "Clearing away the last attempt, which didn't finish..."
  aws cloudformation delete-stack --stack-name "$STACK"
  aws cloudformation wait stack-delete-complete --stack-name "$STACK"
  STATUS=NONE
fi
if [ "$STATUS" != NONE ]; then
  IMAGE=$(aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Parameters[?ParameterKey=='ImageId'].ParameterValue" --output text)
  echo "This updates the site that's already there."
else
  NEW_SITE=yes
  echo "This creates a server, a database and storage that AWS bills for until you delete them."
fi
if [ -z "$IMAGE" ] || [ "${1:-}" = --new-server ]; then
  IMAGE=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64 --query Parameter.Value --output text)
  [ "${1:-}" != --new-server ] || echo "The server will be replaced. The site is down until you run ship.sh."
fi
read -r -p "Go ahead? (y/N) " yes
[ "$yes" = y ] || [ "$yes" = Y ] || fail "Nothing was changed."

apply() {
  aws cloudformation deploy --stack-name "$STACK" --template-file deploy/site.yaml --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset \
    --tags "site=$SITE" --parameter-overrides "SiteName=$SITE" "Domain=$DOMAIN" "AlertEmail=$ALERT_EMAIL" "MonthlyBudget=${MONTHLY_BUDGET:-60}" "ImageId=$IMAGE" \
    "HostedZoneId=${HOSTED_ZONE_ID:-}" "SesIdentityArn=${SES_IDENTITY_ARN:-}" "SenderEmail=${SENDER_EMAIL:-}" "Protected=$1" && return
  aws cloudformation describe-stack-events --stack-name "$STACK" --query "StackEvents[?contains(ResourceStatus,'FAILED')].[LogicalResourceId,ResourceStatusReason]" --output table >&2 || true
  fail "AWS couldn't finish. The table above says why; the earliest reason is at the bottom."
}
# The first time, protection goes on last, so a failed start can clean up after itself.
if [ -n "$NEW_SITE" ]; then echo "This takes about 10 minutes, mostly the database."; apply false; fi
apply true

ADDRESS=$(output ServerAddress)
[[ "$ADDRESS" =~ ^[0-9.]+$ ]] || fail "AWS says it finished, but the site has no address. Look at the $STACK stack in the CloudFormation console."
echo
echo "Done. The server's address is $ADDRESS"
[ -n "${HOSTED_ZONE_ID:-}" ] || echo "Next: at your DNS provider, add an A record for $DOMAIN pointing to that address."
echo "Then: deploy/ship.sh"
