#!/bin/bash
source /opt/saqqezfood/deploy/common.sh
set -o pipefail
state=failed
finish() {
  echo "$state" > updates/status
  rmdir updates/queue/request
  if [[ -n ${tmp:-} ]]; then rm -rf -- "$tmp"; fi
}
tmp=
trap finish EXIT
source deploy/latest.sh
tmp=$(mktemp -d)
download_release "$tmp"
revision=$(cat "$tmp/saqqezfood/.revision")
previous=$(readlink current)
if [[ -f "$previous/.revision" && $(cat "$previous/.revision") == "$revision" ]]; then
  state=current
  exit 0
fi
next=$(mktemp -d releases/build.XXXXXXXX)
cp -r "$tmp/saqqezfood"/{server.mjs,faraz.mjs,index.html,leaflet,design,test.mjs} "$next/"
# Refuse older releases which would remove the admin updater.
grep -q '"/systemUpdate"' "$next/server.mjs"
echo "$revision" > "$next/.revision"
docker run --rm --network none -v "$PWD/$next:/app:ro" -w /app node:24-alpine node test.mjs
file="snapshot-$(date -u +%Y%m%dT%H%M%SZ).db"
compose exec -T food node --input-type=module -e "import {DatabaseSync} from 'node:sqlite'; new DatabaseSync('/data/food.db').exec(\"VACUUM INTO '/tmp/$file'\")"
compose cp "food:/tmp/$file" "backups/$file"
test -s "backups/$file"
echo "$previous" > backups/previous
activate "$next"
state=critical
if compose up -d --force-recreate --no-deps food && ready; then
  state=success
else
  activate "$previous"
  compose up -d --force-recreate --no-deps food
  ready
  state=rollback
  exit 1
fi
