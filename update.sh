#!/bin/sh
set -eu
git diff --quiet && git diff --cached --quiet || exit 1
mkdir -p backups
chmod 700 backups
docker compose exec -T food node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const d=new DatabaseSync('/data/food.db');d.exec(\"VACUUM INTO '/tmp/snapshot.db'\");"
docker compose cp food:/tmp/snapshot.db "backups/$(date -u +%Y%m%d%H%M%S).db"
docker compose exec -T food rm /tmp/snapshot.db
git rev-parse HEAD > backups/previous-commit
git pull --ff-only
docker compose run --rm --no-deps -v "$PWD/test.mjs:/app/test.mjs:ro" food node test.mjs
docker compose run --rm --no-deps food node --check server.mjs
docker compose up -d --force-recreate
sleep 3
curl -fsS -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3000/menu


