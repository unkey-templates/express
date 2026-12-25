#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ ! -f dist/server.js ]]; then
  npm run build
fi

log=/tmp/express-start.log
# Own process group so SIGTERM reaches node, not only the npm parent.
set -m
PORT=8080 npm start >"$log" 2>&1 &
pid=$!

cleanup() {
  # npm is the group leader. Signal the group so node closes the server and the pool.
  kill -- -"$pid" >/dev/null 2>&1 || true
  local waited=0
  while kill -0 "$pid" >/dev/null 2>&1 && [[ "$waited" -lt 20 ]]; do
    sleep 0.5
    waited=$((waited + 1))
  done
  if kill -0 "$pid" >/dev/null 2>&1; then
    echo "FAIL shutdown"
    kill -KILL -- -"$pid" >/dev/null 2>&1 || true
    exit 1
  fi
}
trap cleanup EXIT

wait_ok() {
  local path="$1"
  local code=""
  for _ in $(seq 1 30); do
    code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:8080${path}" || true)"
    if [[ "$code" == "200" ]]; then
      echo "OK   ${path} 200"
      return 0
    fi
    sleep 1
  done
  echo "FAIL ${path} (last status: ${code:-none})"
  cat "$log" || true
  exit 1
}

wait_ok /
wait_ok /healthz
wait_ok /openapi.json
wait_ok /docs

curl -fsS http://127.0.0.1:8080/healthz | grep -q '"database":"up"'
curl -fsS http://127.0.0.1:8080/ | grep -q '/assets/app.js'
curl -fsS -H 'Accept: application/json' http://127.0.0.1:8080/ | grep -q '"docs":"/docs"'
curl -fsS -o /dev/null http://127.0.0.1:8080/assets/app.js
curl -fsS http://127.0.0.1:8080/demo/projects | grep -q '"Launch checklist"'
curl -fsS http://127.0.0.1:8080/openapi.json | grep -q '3.1.0'
curl -fsS http://127.0.0.1:8080/docs | grep -q 'createApiReference'

echo "OK   smoke"
