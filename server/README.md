# Server: how the Shalom site runs, and how to deploy

Server: Contabo VPS `77.216.200.15` (Ubuntu 24.04). Website: https://shalom.77-216-200-15.sslip.io

## Day to day: put a change online

On your PC, commit and push to `main`. Then:

```
ssh root@77.216.200.15
deploy.sh shalom
```

`deploy.sh` pulls the latest code from GitHub, builds the website and puts it live.
It ends with `OK: shalom built`. Open the site and press Ctrl+F5 once to load the new version.

As `tash` instead of root: `sudo deploy.sh shalom` (no password needed for this command).

## What runs on the server

| Part | Where | Check / restart |
|---|---|---|
| Website (static files) | `/srv/apps/shalom/code/dist`, served by nginx | `systemctl status nginx` |
| Website settings | `/srv/apps/shalom/.env` (`VITE_...`, root only) | edit, then `deploy.sh shalom` |
| Database | PostgreSQL 18, database `crunchnum` | `systemctl status postgresql` |
| API (app + website) | PostgREST, service `shalom-api`, `/rest/v1/` | `systemctl restart shalom-api` |
| Live updates | Node service `shalom-events`, `/events/` | `systemctl restart shalom-events` |
| Password reset emails | Node service `shalom-mail`, `/auth/`, settings in `/srv/apps/shalom-mail/.env` | `systemctl restart shalom-mail` |
| Nightly backup | `backup-db.sh` at 02:00 to `/srv/backups` (14 days) | `ls -lh /srv/backups` |
| HTTPS certificate | certbot, renews itself | `certbot certificates` |

Logs: `journalctl -u shalom-api -n 50`, `journalctl -u shalom-events -n 50`,
`tail -f /var/log/nginx/access.log`.

## Files in this folder

| File | What it does | Installed at |
|---|---|---|
| `server_api.sql` | Everything the database needs beyond the raw tables: defaults, links, sale and stock functions, admin login, live-update triggers, permissions. Safe to run again. | run: `sudo -u postgres psql -d crunchnum -v ON_ERROR_STOP=1 < server_api.sql` |
| `setup-api.sh` | Installs PostgREST as `shalom-api` and adds `/rest/v1/` to nginx | run once as root |
| `setup-events.sh` + `events/server.js` | Installs the live-update service `shalom-events` and `/events/` | copy `events/server.js` to `/root/events-server.js`, then run once as root |
| `setup-mail.sh` + `mail/server.js` + `mail/mail-login.sh` | Installs the password reset email service `shalom-mail` and `/auth/`. Run `server_api.sql` first. | copy all three to one folder on the server, then as root: `bash setup-mail.sh <email that gets the reset links>` |
| `mail-login.sh` | Asks for the Gmail address and App password that send the emails, then sends a test | `/usr/local/bin/shalom-mail-login` |
| `nginx-speed.conf` | Compression for code, styles and API answers | `/etc/nginx/conf.d/speed.conf` |
| `make-thumbs.sh` | Small copies of the product pictures. Run again after adding pictures. | `/usr/local/bin/shalom-make-thumbs` |
| `deploy.sh` | `deploy.sh <app>`: pull, build, restart | `/usr/local/bin/deploy.sh` |
| `newapp.sh` | Adds a new Python app (same as the old server) | `/usr/local/bin/newapp.sh` |
| `backup-db.sh` | Nightly database dump, keeps 14 days | `/usr/local/bin/backup-db.sh` |

Passwords and keys are not in this repo. The setup scripts create them on the server:
`/etc/postgrest/shalom.conf` (API), `/etc/postgrest/anon_key` (POS app key: can read data, only for the APK),
`/etc/postgrest/web_key` (website key: can only sign in),
`/srv/apps/shalom-events/.env`, `/srv/apps/shalom-mail/.env`, `/etc/crunchnum/db.env`.

## Restore the database from a nightly backup

```
sudo -u postgres pg_restore --clean --if-exists -d crunchnum /srv/backups/crunchnum_YYYY-MM-DD_HHMM.dump
sudo -u postgres psql -d crunchnum -v ON_ERROR_STOP=1 < server_api.sql
systemctl restart shalom-api shalom-events
```
