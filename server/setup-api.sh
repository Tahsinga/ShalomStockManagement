#!/usr/bin/env bash
# Installs PostgREST as the "shalom-api" service and routes /rest/v1/ to it.
set -euo pipefail
cd /tmp
V=v12.2.12

if [ ! -x /usr/local/bin/postgrest ]; then
  curl -fsSL "https://github.com/PostgREST/postgrest/releases/download/$V/postgrest-$V-linux-static-x86-64.tar.xz" \
    | tar xJ -C /usr/local/bin postgrest
fi
postgrest --version | head -1

# login role for PostgREST, and the anon role the app uses
if ! sudo -u postgres psql -tAc "select 1 from pg_roles where rolname='authenticator'" | grep -q 1; then
  AUTH_PW=$(openssl rand -hex 24)
  sudo -u postgres psql -q \
    -c "CREATE ROLE authenticator LOGIN NOINHERIT PASSWORD '${AUTH_PW}';" \
    -c "CREATE ROLE anon NOLOGIN;" \
    -c "GRANT anon TO authenticator;" \
    -c "CREATE ROLE web_anon NOLOGIN;" \
    -c "GRANT web_anon TO authenticator;"
  JWT_SECRET=$(openssl rand -hex 32)
  install -d -m 755 /etc/postgrest
  cat > /etc/postgrest/shalom.conf <<EOF
db-uri = "postgres://authenticator:${AUTH_PW}@localhost:5432/crunchnum"
db-schemas = "public"
db-anon-role = "web_anon"
db-pool = 10
db-max-rows = 1000
server-host = "127.0.0.1"
server-port = 3000
jwt-secret = "${JWT_SECRET}"
db-pre-request = "public.check_session"
EOF
fi
id -u postgrest &>/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin postgrest
chown root:postgrest /etc/postgrest/shalom.conf
chmod 640 /etc/postgrest/shalom.conf

cat > /etc/systemd/system/shalom-api.service <<'EOF'
[Unit]
Description=shalom API (PostgREST)
After=network.target postgresql.service

[Service]
User=postgrest
ExecStart=/usr/local/bin/postgrest /etc/postgrest/shalom.conf
ExecReload=/bin/kill -s USR2 $MAINPID
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q --now shalom-api
sleep 2
echo "service: $(systemctl is-active shalom-api)"

# nginx: /rest/v1/ -> PostgREST (the path the Supabase library uses), /media/ -> images
F=/etc/nginx/sites-available/shalom
if ! grep -q "rest/v1" "$F"; then
  python3 - "$F" <<'PY'
import sys
f = sys.argv[1]
s = open(f).read()
block = """location /rest/v1/ {
        proxy_pass http://127.0.0.1:3000/;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 5M;
        proxy_read_timeout 60s;
    }

    location /media/ { alias /srv/apps/shalom/media/; expires 30d; access_log off; }

    location /assets/"""
s = s.replace("location /assets/", block, 1)
open(f, "w").write(s)
PY
fi
nginx -t -q && systemctl reload nginx
grep -n "location" "$F"
curl -s -o /dev/null -w "api: %{http_code}\n" https://shalom.77-216-200-15.sslip.io/rest/v1/
