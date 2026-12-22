// NEXT GEN — servidor de salas (protocolo v1 e v2).
// Só retransmite mensagens dentro de cada sala; a partida roda no aparelho do anfitrião.
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS) || 50;
const CODE = /^[A-Z0-9]{4,8}$/;
const rooms = new Map(); // código -> { code, v, max, host, guests: Map(slot -> membro) }

// jogadores = vagas ocupadas, incluindo as reservadas para reconexão
const players = () => { let n = 0; rooms.forEach(r => { n += 1 + r.guests.size; }); return n; };

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' });
    res.end('NEXT GEN server ok - salas: ' + rooms.size + ' - jogadores: ' + players() + '/' + MAX_PLAYERS);
  } else { res.writeHead(404); res.end(); }
});
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });

const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const member = (ws, id, slot) => ({ ws, id, slot, token: crypto.randomBytes(12).toString('hex'), timer: null });

function attach(ws, r, m) {
  clearTimeout(m.timer);
  if (m.ws && m.ws !== ws) { m.ws.room = null; m.ws.close(); }
  m.ws = ws; ws.room = r; ws.me = m;
  send(ws, { t: 'ok', slot: m.slot, token: m.token });
}
function closeRoom(r) {
  if (rooms.get(r.code) !== r) return;
  rooms.delete(r.code);
  [r.host, ...r.guests.values()].forEach(m => {
    clearTimeout(m.timer);
    if (m !== r.host && m.ws) { send(m.ws, { t: 'left' }); m.ws.room = null; }
  });
}
function freeGuest(r, m) {
  clearTimeout(m.timer);
  r.guests.delete(m.slot);
}
// bye = saiu de propósito (libera na hora); senão a vaga fica reservada
function leave(ws, bye) {
  const r = ws.room, m = ws.me;
  if (!r || m.ws !== ws) return;
  ws.room = null; m.ws = null;
  if (m === r.host) {
    if (bye) return closeRoom(r);
    r.guests.forEach(g => {
      if (r.v === 2) return send(g.ws, { t: 'host-lost' });
      if (g.ws) { send(g.ws, { t: 'left' }); g.ws.room = null; } // cliente antigo reconecta sozinho
      freeGuest(r, g);
    });
    m.timer = setTimeout(() => closeRoom(r), 90000);
  } else {
    send(r.host.ws, { t: 'left', slot: m.slot });
    if (bye) freeGuest(r, m);
    else m.timer = setTimeout(() => freeGuest(r, m), r.v === 2 ? 90000 : 30000);
  }
}

function relay(ws, msg, raw) {
  const r = ws.room, me = ws.me, d = msg.d || {};
  let to, out;
  if (me === r.host) {
    to = [...r.guests.values()].filter(g => msg.to === undefined || g.slot === msg.to);
    out = r.v === 2 ? JSON.stringify({ t: 'm', d }) : raw.toString();
  } else {
    to = [r.host];
    out = r.v === 2 ? JSON.stringify({ t: 'm', from: me.slot, d }) : raw.toString(); // o servidor define quem enviou
  }
  // rede lenta: descarta estados velhos, mas nunca os que trazem eventos
  const old = d.t === 's' && !(d.e && d.e.length);
  to.forEach(x => { if (x.ws && x.ws.readyState === 1 && !(old && x.ws.bufferedAmount > 12000)) x.ws.send(out); });
  if (d.t === 'bye') leave(ws, true);
}

function enter(ws, msg) {
  const code = String(msg.c || '').toUpperCase(), id = String(msg.id || '').slice(0, 40);
  const v = msg.v === 2 ? 2 : 1, token = String(msg.token || '');
  const fail = e => send(ws, { t: 'err', e });
  if (!CODE.test(code)) return fail('bad-code');
  const mine = m => (token && m.token === token) || (v === 1 && id && m.id === id);
  let r = rooms.get(code);
  if (r && r.v !== v) return fail(msg.t === 'host' ? 'in-use' : 'version');
  if (msg.t === 'host') {
    if (r) {
      if (!mine(r.host)) return fail('in-use');
      attach(ws, r, r.host);
      r.guests.forEach(g => {
        if (v === 2) { send(g.ws, { t: 'host-back' }); if (g.ws) send(ws, { t: 'joined', slot: g.slot }); return; }
        if (g.ws) { g.ws.room = null; g.ws.close(); } // cliente antigo: o convidado entra de novo
        freeGuest(r, g);
      });
    } else {
      if (players() >= MAX_PLAYERS) return fail('server-full');
      const max = v === 2 ? Math.max(2, Math.min(10, msg.max | 0 || 2)) : 2;
      r = { code, v, max, pub: !!msg.pub, pass: String(msg.pw || '').slice(0, 20), name: String(msg.n || '').slice(0, 10), guests: new Map(), host: member(null, id, 0) };
      rooms.set(code, r);
      attach(ws, r, r.host);
    }
  } else {
    if (!r || !r.host.ws) return fail('no-room');
    let m = [...r.guests.values()].find(mine);
    if (!m) {
      if (r.pass && String(msg.pw || '') !== r.pass) return fail('bad-pass');
      if (r.guests.size >= r.max - 1) return fail('full');
      if (players() >= MAX_PLAYERS) return fail('server-full');
      let slot = 1;
      while (r.guests.has(slot)) slot++;
      m = member(null, id, slot);
      r.guests.set(slot, m);
    }
    attach(ws, r, m);
    send(r.host.ws, { t: 'joined', slot: m.slot });
  }
}

wss.on('connection', (ws) => {
  ws.on('error', () => {});
  if (wss.clients.size > MAX_PLAYERS * 2) return ws.terminate();
  ws.alive = true; ws.room = null; ws.win = Date.now(); ws.cnt = 0;
  const idle = setTimeout(() => { if (!ws.room) ws.terminate(); }, 15000);
  ws.on('pong', () => { ws.alive = true; });
  ws.on('close', () => { clearTimeout(idle); leave(ws, false); });
  ws.on('message', (raw) => {
    const now = Date.now();
    if (now - ws.win > 1000) { ws.win = now; ws.cnt = 0; }
    if (++ws.cnt > 200) return; // limite de mensagens por segundo
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'm') { if (ws.room) relay(ws, msg, raw); }
    else if (!ws.room && (msg.t === 'host' || msg.t === 'join')) enter(ws, msg);
    else if (!ws.room && msg.t === 'list') {
      const l = [...rooms.values()].filter(r => r.pub && r.v === 1 && r.host.ws && r.guests.size < r.max - 1);
      send(ws, { t: 'rooms', l: l.slice(0, 25).map(r => ({ c: r.code, n: r.name, lock: !!r.pass })) });
    }
  });
});
process.on('uncaughtException', (e) => console.error(e));
process.on('unhandledRejection', (e) => console.error(e));

// em hospedagens que dormem sem visitas (ex.: Render), o servidor chama a si mesmo
const SELF = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL;
if (SELF && typeof fetch === 'function') setInterval(() => fetch(SELF).catch(() => {}), 10 * 60 * 1000);

// derruba conexões que pararam de responder
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false;
    try { ws.ping(); } catch (e) {}
  });
}, 20000);

server.listen(PORT, () => console.log('NEXT GEN server na porta ' + PORT));
