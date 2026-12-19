#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
tar --transform='s,^,saqqezfood/,' -czf "${1:-saqqezfood.tar.gz}" \
  INSTALL.md install.sh compose.yaml deploy/{latest.sh,common.sh,update.sh,production.yaml,Caddyfile,package.sh} \
  server.mjs faraz.mjs test.mjs index.html design leaflet
