#!/usr/bin/env bash
# Build the app and lay it out in a NEW directory the way the Dockerfile's
# runner stage does, for an Orbit hosted service promoted from a sandbox:
#
#   bash deploy/orbit/package.sh /srv/wikids-1
#
# Needs Node 20 and an installed node_modules. Run from the repository root.
# Nothing is ever deleted: an output directory that exists is refused.
#
# Promote the result from a sandbox made from node:20-bookworm-slim that holds
# only this directory, not from the build sandbox: a deploy copies the whole
# filesystem within about 5 minutes, and the default image (~2 GB) timed out.
# Name the kept folder again on every deploy: state at /srv/state.
set -euo pipefail
OUT=${1:?usage: package.sh <new output directory>}
if [ -e "$OUT" ]; then
  echo "package.sh: $OUT already exists; give a new directory" >&2
  exit 1
fi

export DATABASE_URL=postgres://placeholder:placeholder@localhost:5432/placeholder
export AUTH_SECRET=placeholder-build-only NEXT_TELEMETRY_DISABLED=1
npm run build

mkdir -p "$OUT"
cp -a .next/standalone/. "$OUT/"
mkdir -p "$OUT/.next/static"
cp -a .next/static/. "$OUT/.next/static/"
cp -a public content scripts drizzle "$OUT/"
cp deploy/orbit/start.sh "$OUT/start.sh"
# Inlined into the server bundle, but imported directly by scripts/*.mjs.
for pkg in drizzle-orm postgres bcryptjs; do
  mkdir -p "$OUT/node_modules/$pkg"
  cp -a "node_modules/$pkg/." "$OUT/node_modules/$pkg/"
done
# The service runs as an unprivileged user, whatever the build's umask was.
chmod -R a+rX "$OUT"
