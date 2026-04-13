#!/usr/bin/env bash
# 全記事の AI 要約をリセットして再生成する
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .dev.vars ]; then
  set -a
  . .dev.vars
  set +a
fi

echo "==> Resetting all summaries..."
npx wrangler d1 execute tech-news-db --remote --command "UPDATE articles SET ai_summary = NULL"

echo "==> Regenerating summaries (10 per batch)..."
for i in $(seq 1 70); do
  RESULT=$(curl -s -X POST https://tech-news-app-24g.pages.dev/api/summarize \
    -H "Content-Type: application/json" \
    -H "x-api-key: ${GEMINI_API_KEY}" \
    --max-time 120)

  PROCESSED=$(echo "$RESULT" | grep -o '"processed":[0-9]*' | cut -d: -f2)
  TOTAL=$(echo "$RESULT" | grep -o '"total":[0-9]*' | cut -d: -f2)
  echo "  Batch $i: processed=$PROCESSED remaining=$TOTAL"

  if [ "$PROCESSED" = "0" ] || [ -z "$PROCESSED" ]; then
    echo "==> Done! All articles summarized."
    break
  fi

  sleep 1
done
