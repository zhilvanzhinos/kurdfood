#!/bin/sh
set -eu
git diff --quiet && git diff --cached --quiet || exit 1
git switch --detach "$(cat backups/previous-commit)"
docker compose up -d --force-recreate
