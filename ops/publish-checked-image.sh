#!/usr/bin/env bash
set -euo pipefail
[[ $# -eq 1 ]]
image=$1
name=subscript-ci-test
docker run -d --init --name "$name" \
  -e NODE_ENV=test -e PORT=8080 -e DATABASE_FILE=/tmp/subscript-ci.sqlite \
  -e ADMIN_EMAIL=admin@subscript.local -e APP_URL=http://127.0.0.1:8080 \
  -e TRUST_PROXY=1 -e STRIPE_WEBHOOK_SECRET=whsec_test_only -e PAYMENTS_ENABLED=true \
  "$image"
trap 'docker rm -f "$name" >/dev/null' EXIT
for attempt in {1..30}; do
  if docker exec "$name" wget -qO- http://127.0.0.1:8080/healthz | grep -q '"status":"ok"'; then
    docker exec -e SUBSCRIPT_TEST_BASE_URL=http://127.0.0.1:8080 "$name" npm test
    exit 0
  fi
  sleep 1
done
docker logs --tail 30 "$name"
exit 1
