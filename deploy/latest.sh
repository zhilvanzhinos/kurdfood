#!/bin/bash
# Shared by the release installer and the local update service.
download_release() (
  set -euo pipefail
  cd "$1"
  base=https://github.com/zhilvanzhinos/kurdfood/releases/latest/download
  for asset in saqqezfood.tar.gz.sha256 saqqezfood.tar.gz; do
    curl -fsSL --proto '=https' --retry 3 --max-time 180 "$base/$asset" -o "$asset"
  done
  digest=$(cut -d' ' -f1 saqqezfood.tar.gz.sha256)
  [[ $digest =~ ^[0-9a-f]{64}$ ]]
  printf '%s  saqqezfood.tar.gz\n' "$digest" | sha256sum --check
  tar -xzf saqqezfood.tar.gz --no-same-owner
  printf '%s\n' "$digest" > saqqezfood/.revision
)

if [[ ${BASH_SOURCE[0]:-} == "$0" || -z ${BASH_SOURCE[0]:-} ]]; then
  set -euo pipefail
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  download_release "$tmp"
  bash "$tmp/saqqezfood/install.sh"
fi
