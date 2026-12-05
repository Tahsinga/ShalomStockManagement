#!/usr/bin/env bash
# newapp.sh — add a Python web app (Django / FastAPI / Flask) to this server.
#
# Usage:
#   sudo newapp.sh <name> <domain> <entrypoint> [wsgi|asgi] [workers]
#
# Examples:
#   sudo newapp.sh lora    api.example.co.zw  config.wsgi:application  wsgi 3   # Django
#   sudo newapp.sh lorabot bot.example.co.zw  main:app                 asgi 2   # FastAPI
#   sudo newapp.sh site1   example.co.zw      app:app                  wsgi 2   # Flask
#
# Creates: system user app_<name>, /srv/apps/<name>/{code,venv,static,media,.env},
#          Postgres role + database <name>, systemd service <name>, nginx site for <domain>.
set -euo pipefail
cd /tmp

[[ $EUID -eq 0 ]] || { echo "Run with sudo."; exit 1; }

NAME="${1:-}"; DOMAIN="${2:-}"; ENTRY="${3:-}"
KIND="${4:-wsgi}"; WORKERS="${5:-2}"

if [[ -z "$NAME" || -z "$DOMAIN" || -z "$ENTRY" ]]; then
  sed -n '3,14p' "$0"; exit 1
fi
[[ "$NAME" =~ ^[a-z][a-z0-9_]{1,30}$ ]] || { echo "Name: lowercase letters, digits or _ (start with a letter)."; exit 1; }
[[ "$KIND" == wsgi || "$KIND" == asgi ]] || { echo "Type must be wsgi or asgi."; exit 1; }
[[ "$WORKERS" =~ ^[0-9]+$ ]] || { echo "Workers must be a number."; exit 1; }

APP_USER="app_${NAME}"
BASE="/srv/apps/${NAME}"
SOCK="/run/${NAME}/gunicorn.sock"
UNIT="/etc/systemd/system/${NAME}.service"
SITE="/etc/nginx/sites-available/${NAME}"

[[ -e "$UNIT" ]] && { echo "Service ${NAME} already exists."; exit 1; }

echo "==> User and folders"
id -u "$APP_USER" &>/dev/null || useradd --system --home-dir "$BASE" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$BASE"/{code,static,media}
chown -R "$APP_USER":www-data "$BASE"
chmod 2750 "$BASE" "$BASE"/{code,static,media}

echo "==> Python venv"
PKGS=(gunicorn)
[[ "$KIND" == asgi ]] && PKGS+=("uvicorn[standard]")
sudo -u "$APP_USER" -H python3 -m venv "$BASE/venv"
sudo -u "$APP_USER" -H "$BASE/venv/bin/pip" install -q --upgrade pip "${PKGS[@]}"

echo "==> Postgres database"
DB_PASS="$(openssl rand -hex 24)"
if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='${NAME}'" | grep -q 1; then
  echo "    Role ${NAME} already exists, set DB_PASSWORD in ${BASE}/.env yourself."
  DB_PASS="CHANGE_ME"
else
  sudo -u postgres psql -v ON_ERROR_STOP=1 -q \
    -c "CREATE ROLE ${NAME} LOGIN PASSWORD '${DB_PASS}';" \
    -c "CREATE DATABASE ${NAME} OWNER ${NAME};"
fi

echo "==> .env"
if [[ ! -f "$BASE/.env" ]]; then
  cat > "$BASE/.env" <<EOF
# Folder inside code/ that holds manage.py / the entrypoint module ("." = repo root)
APP_DIR=.

DJANGO_SECRET_KEY=$(openssl rand -hex 32)
DJANGO_DEBUG=0
ALLOWED_HOSTS=${DOMAIN}
STATIC_ROOT=${BASE}/static
MEDIA_ROOT=${BASE}/media

DB_NAME=${NAME}
DB_USER=${NAME}
DB_PASSWORD=${DB_PASS}
DB_HOST=localhost
DB_PORT=5432
DATABASE_URL=postgres://${NAME}:${DB_PASS}@localhost:5432/${NAME}
EOF
  chown "$APP_USER:" "$BASE/.env"
  chmod 600 "$BASE/.env"
fi

echo "==> systemd service"
WORKER_CLASS=""
[[ "$KIND" == asgi ]] && WORKER_CLASS="-k uvicorn.workers.UvicornWorker"
cat > "$UNIT" <<EOF
[Unit]
Description=${NAME} (gunicorn ${KIND})
After=network.target postgresql.service

[Service]
User=${APP_USER}
Group=www-data
EnvironmentFile=${BASE}/.env
Environment=PYTHONUNBUFFERED=1
WorkingDirectory=${BASE}/code
RuntimeDirectory=${NAME}
RuntimeDirectoryMode=0750
UMask=0007
ExecStart=${BASE}/venv/bin/gunicorn ${WORKER_CLASS} --workers ${WORKERS} --timeout 60 \\
  --chdir ${BASE}/code/\${APP_DIR} --bind unix:${SOCK} \\
  --access-logfile - --error-logfile - ${ENTRY}
ExecReload=/bin/kill -s HUP \$MAINPID
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q "$NAME"

echo "==> nginx site"
cat > "$SITE" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    client_max_body_size 20M;

    location /static/ { alias ${BASE}/static/; expires 30d; access_log off; }
    location /media/  { alias ${BASE}/media/; }

    location / {
        proxy_pass http://unix:${SOCK};
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
    }
}
EOF
ln -sf "$SITE" /etc/nginx/sites-enabled/"$NAME"
rm -f /etc/nginx/sites-enabled/default
nginx -t -q && systemctl reload nginx

cat <<EOF

Done: ${NAME}
  Code:      ${BASE}/code
  Settings:  ${BASE}/.env   (set APP_DIR if manage.py / main.py isn't at the repo root)

Next:
  1. sudo -u ${APP_USER} -H git clone <repo-url> ${BASE}/code
  2. sudo deploy.sh ${NAME}
  3. Point ${DOMAIN} (DNS A record) to this server's IP, then:
     sudo certbot --nginx -d ${DOMAIN} --redirect
EOF
