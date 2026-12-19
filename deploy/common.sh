set -eu
umask 077
cd /opt/saqqezfood
export APP_DIR=./current
compose() {
  docker compose -p saqqezfood -f compose.yaml -f deploy/production.yaml "$@"
}
ready() {
  for i in $(seq 1 30); do
    if curl -fsS --max-time 3 -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3000/menu | grep -q '^\['; then
      return 0
    fi
    sleep 1
  done
  return 1
}
activate() {
  ln -s "$1" current.next
  mv -Tf current.next current
}
