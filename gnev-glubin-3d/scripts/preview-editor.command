#!/bin/bash
# Double click on macOS, or run from Terminal. Loopback only; nothing is deployed.
set -eu
cd "$(dirname "$0")/.."
if [[ ! -x ./node_modules/.bin/vite ]]; then
  printf 'Сначала установите зависимости в %s (npm install), затем запустите снова.\n' "$PWD"
  exit 1
fi
if [[ ! -f dist/visual-v2.html ]]; then npm run build; fi
PORT=48217
while curl -fsS --max-time 1 -o /dev/null "http://127.0.0.1:$PORT/"; do
  if curl -fsS --max-time 1 "http://127.0.0.1:$PORT/visual-v2.html" | grep -q 'id="studio-dock"'; then
    open "http://127.0.0.1:$PORT/visual-v2.html"
    exit 0
  fi
  PORT=$((PORT+1))
  if [[ "$PORT" -gt 48222 ]]; then printf 'Порты 48217–48222 заняты.\n'; exit 1; fi
done
exec ./node_modules/.bin/vite preview --mode visual-v2 --outDir dist --host 127.0.0.1 --port "$PORT" --strictPort --open /visual-v2.html
