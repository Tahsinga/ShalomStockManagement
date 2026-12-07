// shalom-mail: emails the admin password reset link. POST /auth/forgot (nginx -> 127.0.0.1:3002).
// The link only ever goes to RESET_EMAIL_TO; nothing in the request can change that.
// `node server.js --test` sends a test email instead.
'use strict';
const http = require('http');
const nodemailer = require('nodemailer');
const { Pool } = require('pg');

const env = process.env;
const ready = Boolean(env.SMTP_USER && env.SMTP_PASS && env.RESET_EMAIL_TO);

function send(subject, text) {
  return nodemailer
    .createTransport({
      host: env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(env.SMTP_PORT || 587),
      requireTLS: env.SMTP_REQUIRE_TLS !== '0',
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
    })
    .sendMail({ from: { name: 'Shalom Admin', address: env.SMTP_USER }, to: env.RESET_EMAIL_TO, subject, text });
}

if (process.argv.includes('--test')) {
  send('Shalom test email', 'Password reset emails from the Shalom website are working.').then(
    () => console.log(`Test email sent to ${env.RESET_EMAIL_TO}`),
    (e) => {
      console.error('Could not send:', e.message);
      process.exit(1);
    },
  );
} else {
  const db = new Pool({ connectionString: env.MAIL_DB_URL, max: 2 });
  db.on('error', (e) => console.error('database:', e.message));

  http
    .createServer(async (req, res) => {
      const reply = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      req.resume();
      if (req.method !== 'POST' || req.url !== '/forgot') return reply(404, { error: 'Not found' });
      if (!ready) return reply(503, { error: 'Reset emails are not set up yet.' });
      try {
        const { rows } = await db.query('SELECT private.create_password_reset() AS token');
        if (!rows[0].token) return reply(429, { error: 'A link was sent recently. Check the email, or try again later.' });
        await send(
          'Reset your Shalom admin password',
          `Open this link to choose a new password for the Shalom admin website:\n\n${env.SITE_URL}/reset-password#${rows[0].token}\n\n` +
            'It works once, for 30 minutes. If you did not ask for this, ignore this email and your password stays the same.\n',
        );
        console.log('reset email sent');
        reply(200, { ok: true });
      } catch (e) {
        console.error('reset email failed:', e.message);
        reply(502, { error: 'The email could not be sent. Try again in a minute.' });
      }
    })
    .listen(Number(env.PORT || 3002), '127.0.0.1', () => console.log(`shalom-mail ready (email ${ready ? 'on' : 'not set up'})`));
}
