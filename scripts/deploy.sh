#!/usr/bin/env bash
# TechHub: build + deploy to Cloudflare Pages
# Reads CLOUDFLARE_API_TOKEN from .dev.vars (gitignored)
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f .dev.vars ]; then
  set -a
  # shellcheck disable=SC1091
  . .dev.vars
  set +a
fi

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  echo "CLOUDFLARE_API_TOKEN is not set (expected in .dev.vars)" >&2
  exit 1
fi

echo "==> astro build"
npx astro build

echo "==> wrangler pages deploy"
npx wrangler pages deploy dist --project-name=tech-news-app
