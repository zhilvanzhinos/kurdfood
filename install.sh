#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $EUID == 0 && -d /run/systemd/system ]] || { echo 'Run with sudo on a Linux server with systemd'; exit 1; }
if ! docker compose version >/dev/null 2>&1 || ! command -v curl openssl >/dev/null; then
  apt-get update
  apt-get install -y curl openssl ca-certificates
  if ! docker compose version >/dev/null 2>&1; then
    apt-get install -y docker.io docker-compose-v2
  fi
fi
systemctl enable --now docker
docker compose version
umask 077
root=/opt/saqqezfood
if [[ ! -e $root ]]; then
  mkdir -m 700 "$root"
  cp -r compose.yaml deploy "$root/"
  mkdir -p "$root"/{updates/queue,releases/initial,backups}
  cp -r server.mjs faraz.mjs index.html design leaflet test.mjs "$root/releases/initial/"
  ln -s releases/initial "$root/current"
  if [[ -f .revision ]]; then cp .revision "$root/releases/initial/"; fi
  secret=$(openssl rand -hex 32)
  printf 'ADMIN_KEY=%s\n' "$secret" > "$root/.env"
else
  echo 'Reusing existing installation and key'
  test -s "$root/.env"
fi
source "$root/deploy/common.sh"
compose up -d
ready
cat > /etc/systemd/system/saqqez-update.path <<UNIT
[Path]
PathExists=$root/updates/queue/request
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/saqqez-update.service <<UNIT
[Unit]
After=docker.service network-online.target
[Service]
Type=oneshot
ExecStart=/bin/bash $root/deploy/update.sh
TimeoutStartSec=15min
UNIT
systemctl daemon-reload
systemctl enable --now saqqez-update.path
echo 'https://saqqezfood.ir  |  Admin key: sudo cat /opt/saqqezfood/.env'
