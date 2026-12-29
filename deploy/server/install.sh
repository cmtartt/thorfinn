#!/usr/bin/env bash
# Runs on the server, as root, for every release. Sets up whatever is missing, then switches over.
set -euo pipefail
trap 'echo "install.sh stopped at line $LINENO: $BASH_COMMAND" >&2' ERR
VERSION=$1
HOME_DIR=/srv/site
NEW=$HOME_DIR/releases/$VERSION
CADDY=2.11.9
CADDY_SUMS=e4e1e43b78299733b19b8aeab8abebcf57aef4f5dae617be125016f9e4e0299f # of the official checksums file

rpm -q nodejs24 nodejs24-npm tar gzip >/dev/null 2>&1 || dnf install -y -q nodejs24 nodejs24-npm tar gzip
id site >/dev/null 2>&1 || useradd --system --home-dir $HOME_DIR --shell /sbin/nologin site
id caddy >/dev/null 2>&1 || useradd --system --home-dir /var/lib/caddy --create-home --shell /sbin/nologin caddy
if [ "$(/usr/local/bin/caddy version 2>/dev/null | cut -d' ' -f1)" != "v$CADDY" ]; then
  T=$(mktemp -d); cd "$T"
  URL=https://github.com/caddyserver/caddy/releases/download/v$CADDY
  curl -fsSLO "$URL/caddy_${CADDY}_checksums.txt"
  curl -fsSLO "$URL/caddy_${CADDY}_linux_arm64.tar.gz"
  echo "$CADDY_SUMS  caddy_${CADDY}_checksums.txt" | sha256sum -c --quiet
  grep " caddy_${CADDY}_linux_arm64.tar.gz\$" "caddy_${CADDY}_checksums.txt" | sha512sum -c --quiet
  tar -xzf "caddy_${CADDY}_linux_arm64.tar.gz" caddy
  install -m 755 caddy /usr/local/bin/caddy
  cd /; rm -rf "$T"
fi
mkdir -p /etc/site
[ -s /etc/site/database-ca.pem ] || { curl -fsSL -o /etc/site/database-ca.pem.new https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem; mv /etc/site/database-ca.pem.new /etc/site/database-ca.pem; }

chown -R site:site "$NEW"
install -d -o site -g site $HOME_DIR/.npm
cd "$NEW"
sudo -u site env HOME=$HOME_DIR npm-24 ci --omit=dev --no-audit --no-fund --loglevel=error

# Database changes run before the switch, while the old version is still serving. They only ever add.
set -a; source "$NEW/server/site.env"; set +a
sudo -u site --preserve-env node-24 backend/scripts/admin.ts migrate

PREVIOUS=$(readlink $HOME_DIR/current || true)
activate() {
  ln -sfn "$1" $HOME_DIR/current.new && mv -T $HOME_DIR/current.new $HOME_DIR/current
  install -m 644 "$1/server/site.env" /etc/site/env
  install -m 644 "$1/server/Caddyfile" /etc/site/Caddyfile
  install -m 755 "$1/server/site-admin" /usr/local/bin/site-admin
  install -m 644 "$1"/server/*.service "$1"/server/*.timer /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable -q site caddy site-purge.timer site-bots.timer
  systemctl restart site
}
healthy() {
  for _ in $(seq 30); do curl -fs -m 5 http://127.0.0.1:8080/health >/dev/null && return 0; sleep 1; done
  return 1
}
activate "$NEW"
if ! healthy; then
  journalctl -u site -n 40 --no-pager >&2
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then activate "$PREVIOUS"; echo "It didn't start, so the previous version is back." >&2; fi
  exit 1
fi
systemctl start site-purge.timer site-bots.timer
systemctl is-active -q caddy && systemctl reload caddy || systemctl restart caddy

# Keep this release and the two before it.
cd $HOME_DIR/releases
ls -1t | tail -n +4 | while read -r old; do [ "$HOME_DIR/releases/$old" = "$(readlink $HOME_DIR/current)" ] || rm -rf -- "$old"; done
echo "Version $VERSION is running."
