#!/usr/bin/env bash
# Start command of the Orbit hosted service's web component.
#
# DATABASE_URL comes from the service's Postgres component; AUTH_URL is the
# service's public URL. There is no shell access to a hosted service, so:
# - AUTH_SECRET is generated once and kept in $STATE_DIR (a kept folder);
# - the first account comes from the ADMIN_EMAIL / ADMIN_PASSWORD secrets.
#   They are applied on every start, so changing the secret and restarting
#   resets that account's password.
set -euo pipefail
cd "$(dirname "$0")"
STATE_DIR=${STATE_DIR:-/srv/state}

if [ -z "${AUTH_SECRET:-}" ]; then
  mkdir -p "$STATE_DIR"
  if [ ! -s "$STATE_DIR/auth_secret" ]; then
    (umask 077; node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64"))' > "$STATE_DIR/auth_secret")
  fi
  AUTH_SECRET=$(cat "$STATE_DIR/auth_secret")
  export AUTH_SECRET
fi
export NODE_ENV=production AUTH_TRUST_HOST=true HOSTNAME=0.0.0.0 PORT="${PORT:-3000}"

node scripts/migrate.mjs

if [ -n "${ADMIN_EMAIL:-}" ] && [ -n "${ADMIN_PASSWORD:-}" ]; then
  # A rejected value must not keep the site down; the log says why.
  node scripts/create-user.mjs --email "$ADMIN_EMAIL" --password "$ADMIN_PASSWORD" --force \
    || echo "admin account not applied (see above)"
fi
unset ADMIN_EMAIL ADMIN_PASSWORD

exec node server.js
