#!/usr/bin/env bash
# deploy.sh — update an app: git pull, pip install, migrate, collectstatic, restart.
#             Node/Vite sites (package.json): npm ci + npm run build (served by nginx from dist/).
# Usage: sudo deploy.sh <name>
set -euo pipefail
cd /tmp

[[ $EUID -eq 0 ]] || { echo "Run with sudo."; exit 1; }
NAME="${1:?Usage: sudo deploy.sh <name>}"
APP_USER="app_${NAME}"
BASE="/srv/apps/${NAME}"
[[ -d "$BASE/code" ]] || { echo "No app called ${NAME}."; exit 1; }

sudo -u "$APP_USER" -H bash -euo pipefail -s -- "$BASE" <<'EOS'
BASE="$1"
cd "$BASE/code"

if [[ -d .git ]]; then
  echo "==> git pull"
  git pull --ff-only
fi

set -a; source "$BASE/.env"; set +a
APP_DIR="${APP_DIR:-.}"
PIP="$BASE/venv/bin/pip"
PY="$BASE/venv/bin/python"

if [[ -x "$PIP" ]]; then
  for req in requirements.txt "$APP_DIR/requirements.txt"; do
    if [[ -f "$req" ]]; then
      echo "==> pip install -r $req"
      "$PIP" install -q -r "$req"
      break
    fi
  done
fi

cd "$APP_DIR"
if [[ -f manage.py ]]; then
  echo "==> migrate"
  "$PY" manage.py migrate --noinput
  echo "==> collectstatic"
  "$PY" manage.py collectstatic --noinput -v 0
fi

if [[ -f package.json ]]; then
  echo "==> npm ci"
  npm ci --no-audit --no-fund --loglevel=error
  if grep -q '"build"' package.json; then
    echo "==> npm run build"
    npm run build
  fi
fi
EOS

if systemctl cat "$NAME" &>/dev/null; then
  echo "==> restart ${NAME}"
  systemctl restart "$NAME"
  sleep 2
  if systemctl is-active --quiet "$NAME"; then
    echo "OK: ${NAME} is running"
  else
    journalctl -u "$NAME" -n 30 --no-pager
    exit 1
  fi
else
  echo "OK: ${NAME} built (static site, served by nginx)"
fi
