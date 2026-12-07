#!/usr/bin/env bash
# shalom-mail-login: set the Gmail account that sends password reset emails, then send a test.
set -euo pipefail
F=/srv/apps/shalom-mail/.env
read -rp "Gmail address that will send the emails: " MAIL
read -rsp "App password (16 letters, hidden while you paste): " PASS; echo
PASS=${PASS//[[:space:]]/}
[[ "$MAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+$ ]] || { echo "That is not a full email address."; exit 1; }
[[ "$PASS" =~ ^[A-Za-z]{16}$ ]] || { echo "An App password is exactly 16 letters. Your normal Gmail password will not work."; exit 1; }
sed -i '/^SMTP_USER=/d; /^SMTP_PASS=/d' "$F"
printf 'SMTP_USER=%s\nSMTP_PASS=%s\n' "$MAIL" "$PASS" >> "$F"
systemctl restart shalom-mail
set -a; . "$F"; set +a
node /srv/apps/shalom-mail/server.js --test
