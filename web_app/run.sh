#!/usr/bin/env bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
if [ -d "$SCRIPT_DIR/site" ]; then
  cd "$SCRIPT_DIR/site"
elif [ -d "$REPO_ROOT/dist" ]; then
  cd "$REPO_ROOT/dist"
else
  echo "Build output not found. Run 'npm ci && npm run build' in repo root first."
  exit 1
fi
echo "Serving F.O.R.G.E Explorer at http://localhost:8000/?scene=b314_verified_attempt02"
python3 -m http.server 8000
