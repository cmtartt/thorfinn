#!/usr/bin/env bash
# Builds this version and puts it on the server. If it doesn't start, the previous version goes back.
# Refuses to ship placeholder text or test art unless you add --trial, for a site only your team can reach.
source "$(dirname "$0")/common.sh"
VERSION=$(node -p "require('./package.json').version")-$(date +%Y%m%d%H%M%S)
export SITE_PACK AI_CHECK="${AI_CHECK:-off}"

echo "Checking..."
npm ci --silent
npm run --silent check
if ! npm run --silent launch-check; then
  [ "${1:-}" = --trial ] || fail "Fix these in packs/$SITE_PACK, or run ship.sh --trial for a private test."
  echo "Shipping anyway, as a trial."
fi

echo "Building $VERSION..."
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir "$WORK/release"
(cd app && npm ci --silent && EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL='' EXPO_PUBLIC_TEST_SIGN_IN='' EXPO_PUBLIC_COGNITO_REGION="$AWS_REGION" \
  EXPO_PUBLIC_COGNITO_CLIENT_ID="$(output UserPoolClientId)" npx expo export --platform web --clear --output-dir "$WORK/release/web" >"$WORK/build.log" 2>&1) || { tail -30 "$WORK/build.log" >&2; fail "The app didn't build."; }
# Only the art the pack names gets a web address. The rest goes up inside packs/, art-private/ included, where no visitor can reach it.
node backend/scripts/copy-art.ts "$WORK/release/web"
cp -R package.json package-lock.json packs deploy/server "$WORK/release/"
mkdir "$WORK/release/backend"
cp -R backend/src backend/scripts backend/migrations "$WORK/release/backend/"
cat >"$WORK/release/server/site.env" <<ENV
NODE_ENV=production
SITE_PACK=$SITE_PACK
WEB_ORIGIN=https://$DOMAIN
AWS_REGION=$AWS_REGION
DATABASE_HOST=$(output DatabaseHost)
DATABASE_NAME=site
DATABASE_USER=site_owner
DATABASE_SECRET=$(output DatabaseSecret)
DATABASE_CA=/etc/site/database-ca.pem
MEDIA_BUCKET=$(output MediaBucket)
COGNITO_USER_POOL_ID=$(output UserPoolId)
COGNITO_CLIENT_ID=$(output UserPoolClientId)
ALERTS_TOPIC=$(output AlertsTopic)
AI_CHECK=$AI_CHECK
CADDY_SITE=$DOMAIN
SIGN_IN_ORIGIN=https://cognito-idp.$AWS_REGION.amazonaws.com
ENV
if grep -E '=(None)?$' "$WORK/release/server/site.env"; then fail "Those settings are missing. Run deploy/create.sh again, then retry."; fi
COPYFILE_DISABLE=1 tar -C "$WORK/release" -czf "$WORK/release.tgz" .

echo "Uploading and installing. The first time takes a few minutes."
BUCKET=$(output ReleasesBucket)
aws s3 cp --only-show-errors "$WORK/release.tgz" "s3://$BUCKET/$VERSION.tgz"
on_server "Install $VERSION" "set -e; mkdir -p /srv/site/releases/$VERSION; aws s3 cp --only-show-errors s3://$BUCKET/$VERSION.tgz - | tar -xz -C /srv/site/releases/$VERSION; bash /srv/site/releases/$VERSION/server/install.sh $VERSION" \
  || fail "The new version was not put live. The messages above say why."

echo "Live: https://$DOMAIN"
