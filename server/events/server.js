// shalom-events: pushes "this table changed" messages from PostgreSQL to open browsers.
//
// PostgreSQL triggers send the table name on the 'shalom_changes' channel (see server_api.sql).
// Browsers connect to /events/ (nginx -> 127.0.0.1:3001) with EventSource and reload that data.
// Only table names are sent, never data, so the stream needs no login.
'use strict';
const http = require('http');
const { Client } = require('pg');

const PORT = Number(process.env.PORT || 3001);
const DB_URL = process.env.EVENTS_DB_URL;
if (!DB_URL) {
  console.error('EVENTS_DB_URL is not set');
  process.exit(1);
}

const clients = new Set();
const pending = new Set();
let flushTimer = null;

function send(res, table) {
  res.write(`event: change\ndata: ${JSON.stringify({ table })}\n\n`);
}

// Merge bursts (e.g. a sale touches 4 tables) into one message per table, at most every 300 ms.
function queue(table) {
  pending.add(table);
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      for (const t of pending) for (const res of clients) send(res, t);
      pending.clear();
    }, 300);
  }
}

let db = null;
async function connect() {
  const c = new Client({ connectionString: DB_URL });
  c.on('notification', (m) => queue(m.payload || '*'));
  c.on('error', (e) => {
    console.error('database connection lost:', e.message);
    reconnect(c);
  });
  c.on('end', () => reconnect(c));
  try {
    await c.connect();
    await c.query('LISTEN shalom_changes');
    db = c;
    console.log('listening for changes');
    queue('*'); // anything may have changed while we were disconnected
  } catch (e) {
    console.error('could not connect:', e.message);
    reconnect(c);
  }
}
let retrying = false;
function reconnect(c) {
  if (retrying || (db && db !== c)) return;
  retrying = true;
  db = null;
  c.removeAllListeners();
  c.end().catch(() => {});
  setTimeout(() => {
    retrying = false;
    connect();
  }, 3000);
}

const server = http.createServer((req, res) => {
  if (req.url !== '/' && !req.url.startsWith('/?')) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n: connected\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

// Keep connections open through proxies and mobile networks.
setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 25000);

server.listen(PORT, '127.0.0.1', () => console.log(`shalom-events on 127.0.0.1:${PORT}`));
connect();
