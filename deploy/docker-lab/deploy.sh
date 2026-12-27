#!/bin/sh
# Build on bosgame (amd64), load straight into docker-lab (CT 130 on firebat),
# update the compose file and roll the stack. Run from the repo root.
set -eu
docker --context bosgame buildx build --builder bosgame --platform linux/amd64 --load -f deploy/docker-lab/Dockerfile -t tsm:latest .
docker --context bosgame save tsm:latest | ssh firebat "pct exec 130 -- docker load"
ssh firebat "pct exec 130 -- mkdir -p /opt/soccer-manager"
ssh firebat "pct exec 130 -- sh -c 'cat > /opt/soccer-manager/compose.yml'" < deploy/docker-lab/compose.yml
# First deploy only: random Postgres password generated on the CT (never leaves it).
ssh firebat "pct exec 130 -- sh -c 'cd /opt/soccer-manager && [ -f .env ] || (umask 077; echo POSTGRES_PASSWORD=\$(head -c 24 /dev/urandom | base64 | tr -dc A-Za-z0-9) > .env)'"
# Web Push keys (ADR-039): generated on the CT with the new image when .env has none.
# Appends only; never overwrites or prints the private key.
ssh firebat "pct exec 130 -- sh -s" <<'CT'
cd /opt/soccer-manager
if ! grep -q '^VAPID_PUBLIC_KEY=' .env; then
  keys=$(docker run --rm -w /app/apps/web tsm:latest node --input-type=module -e "import { generateVAPIDKeys } from 'web-push'; const k = generateVAPIDKeys(); console.log('VAPID_PUBLIC_KEY='+k.publicKey+'\nVAPID_PRIVATE_KEY='+k.privateKey)")
  case "$keys" in *VAPID_PRIVATE_KEY=?*) (umask 077; printf '%s\n' "$keys" >> .env); echo 'VAPID keys added to .env';; *) echo 'WARN: VAPID generation failed; push stays off' >&2;; esac
fi
CT
ssh firebat "pct exec 130 -- sh -c 'cd /opt/soccer-manager && docker compose up -d --remove-orphans && docker image prune -f >/dev/null'"
