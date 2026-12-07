#!/usr/bin/env bash
# Installs the shalom-mail service (password reset emails) and routes /auth/ to it.
# Usage: bash setup-mail.sh <email that gets the reset links>     (run server_api.sql first)
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd)
TO="${1:?Usage: setup-mail.sh <email that gets the reset links>}"
BASE=/srv/apps/shalom-mail
cd /tmp
id -u shalom_mail &>/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin shalom_mail

install -d -m 750 -o root -g shalom_mail "$BASE"
if [ ! -f "$BASE/.env" ]; then
  PW=$(openssl rand -hex 24)
  sudo -u postgres psql -q <<SQL
ALTER ROLE shalom_mail LOGIN PASSWORD '${PW}';
GRANT CONNECT ON DATABASE crunchnum TO shalom_mail;
SQL
  (umask 077; printf 'MAIL_DB_URL=postgres://shalom_mail:%s@localhost:5432/crunchnum\nPORT=3002\nSITE_URL=https://shalom.77-216-200-15.sslip.io\n' "$PW" > "$BASE/.env")
fi
sed -i '/^RESET_EMAIL_TO=/d' "$BASE/.env"
echo "RESET_EMAIL_TO=$TO" >> "$BASE/.env"
chmod 600 "$BASE/.env"   # systemd reads it as root

find_src() { [ -f "$SRC/$1" ] && echo "$SRC/$1" || echo "$SRC/mail/$1"; }
install -m 644 "$(find_src server.js)" "$BASE/server.js"
install -m 755 "$(find_src mail-login.sh)" /usr/local/bin/shalom-mail-login
if [ ! -d "$BASE/node_modules/nodemailer" ]; then
  printf '{ "name": "shalom-mail", "private": true, "dependencies": { "nodemailer": "^7.0.0", "pg": "^8.13.0" } }\n' > "$BASE/package.json"
  (cd "$BASE" && npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null)
fi

cat > /etc/systemd/system/shalom-mail.service <<'EOF'
[Unit]
Description=shalom password reset emails
After=network.target postgresql.service

[Service]
User=shalom_mail
EnvironmentFile=/srv/apps/shalom-mail/.env
WorkingDirectory=/srv/apps/shalom-mail
ExecStart=/usr/bin/node /srv/apps/shalom-mail/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q shalom-mail
systemctl restart shalom-mail
sleep 2
echo "service: $(systemctl is-active shalom-mail)"

F=/etc/nginx/sites-available/shalom
if ! grep -q "location /auth/" "$F"; then
  sed -i '0,/location \/rest\/v1\//s##location /auth/ { proxy_pass http://127.0.0.1:3002/; proxy_read_timeout 90s; }\n\n    location /rest/v1/#' "$F"
fi
nginx -t -q && systemctl reload nginx

# PostgREST: check on every request that the session is newer than the last password change
C=/etc/postgrest/shalom.conf
if ! grep -q '^db-pre-request' "$C"; then
  printf '\ndb-pre-request = "public.check_session"\n' >> "$C"
  systemctl restart shalom-api
fi
