#!/usr/bin/env bash
# Installs the shalom-events service (live updates for the website) and routes /events/ to it.
set -euo pipefail
cd /tmp
BASE=/srv/apps/shalom-events

# Database login that may only connect and LISTEN (no table access)
install -d -m 750 -o root -g app_shalom "$BASE"
if [ ! -f "$BASE/.env" ]; then
  PW=$(openssl rand -hex 24)
  if sudo -u postgres psql -tAc "select 1 from pg_roles where rolname='shalom_events'" | grep -q 1; then
    sudo -u postgres psql -q -c "ALTER ROLE shalom_events LOGIN PASSWORD '${PW}';"
  else
    sudo -u postgres psql -q -c "CREATE ROLE shalom_events LOGIN PASSWORD '${PW}';"
  fi
  sudo -u postgres psql -q -c "GRANT CONNECT ON DATABASE crunchnum TO shalom_events;"
  printf "EVENTS_DB_URL=postgres://shalom_events:%s@localhost:5432/crunchnum
PORT=3001
" "$PW" > "$BASE/.env"
  chown root:app_shalom "$BASE/.env"
  chmod 640 "$BASE/.env"
fi

install -m 644 /root/events-server.js "$BASE/server.js"
if [ ! -d "$BASE/node_modules/pg" ]; then
  printf '{ "name": "shalom-events", "private": true, "dependencies": { "pg": "^8.13.0" } }\n' > "$BASE/package.json"
  (cd "$BASE" && npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null)
fi
chown -R root:app_shalom "$BASE"
chmod -R g+rX "$BASE"

cat > /etc/systemd/system/shalom-events.service <<'EOF'
[Unit]
Description=shalom live updates (PostgreSQL LISTEN -> browsers)
After=network.target postgresql.service

[Service]
User=app_shalom
EnvironmentFile=/srv/apps/shalom-events/.env
WorkingDirectory=/srv/apps/shalom-events
ExecStart=/usr/bin/node /srv/apps/shalom-events/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q shalom-events
systemctl restart shalom-events
sleep 2
echo "service: $(systemctl is-active shalom-events)"

F=/etc/nginx/sites-available/shalom
if ! grep -q "location /events/" "$F"; then
  python3 - "$F" <<'PY'
import sys
f = sys.argv[1]
s = open(f).read()
block = """location /events/ {
        proxy_pass http://127.0.0.1:3001/;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }

    location /rest/v1/"""
s = s.replace("location /rest/v1/", block, 1)
open(f, "w").write(s)
PY
fi
nginx -t -q && systemctl reload nginx
journalctl -u shalom-events -n 3 --no-pager -o cat
