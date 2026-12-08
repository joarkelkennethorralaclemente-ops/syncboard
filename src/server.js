'use strict';
// PERIFERIA IMPERATIVA: HTTP, WebSocket y pipeline RxJS. Toda la lógica vive en core.js.
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const { Subject, merge, asyncScheduler, scan, share, filter, groupBy, mergeMap, throttleTime, bufferTime } = require('rxjs');
const core = require('./core');

const PORT = process.env.PORT || 3000;
const FILES = { '/': ['public/index.html', 'text/html; charset=utf-8'], '/core.js': ['src/core.js', 'text/javascript'] };
const server = http.createServer((req, res) => {
  const f = FILES[req.url.split('?')[0]];
  if (!f) { res.writeHead(404); return res.end('No encontrado'); }
  fs.readFile(path.join(__dirname, '..', f[0]), (e, d) => {
    if (e) { res.writeHead(500); return res.end('Error'); }
    res.writeHead(200, { 'Content-Type': f[1] }); res.end(d);
  });
});

const wss = new WebSocketServer({ server });
const sockets = new Map();
let nextId = 1;
const send = (cid, msg) => { const ws = sockets.get(cid); if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };

// --- Pipeline reactivo ---
const inbox$ = new Subject();                       // todos los comandos entrantes
const cursors$ = inbox$.pipe(                       // presencia: ráfagas limitadas por usuario
  filter(c => c.type === 'cursor'),
  groupBy(c => c.cid),
  mergeMap(g => g.pipe(throttleTime(50, asyncScheduler, { leading: true, trailing: true })))
);
const rest$ = inbox$.pipe(filter(c => c.type !== 'cursor')); // ops/join/leave: NUNCA se descartan
const step$ = merge(rest$, cursors$).pipe(
  scan((acc, cmd) => core.step(acc.world, cmd), { world: core.emptyWorld(), out: [] }), // estado inmutable
  share()
);

// Consumidor 1: sincronización (entrega mensajes por el WebSocket)
step$.subscribe(({ world, out }) => out.forEach(o => {
  const room = world.rooms[o.room];
  const ids = o.to === 'sender' ? [o.cid] : Object.keys(room ? room.users : {}).filter(id => o.to === 'all' || id !== o.cid);
  ids.forEach(id => send(id, o.msg));
}));
// Consumidor 2: métricas cada 5 s
step$.pipe(filter(({ out }) => out.some(o => o.msg.type === 'op')), bufferTime(5000), filter(b => b.length))
  .subscribe(b => console.log(`[métricas] ${b.length} operaciones en 5 s`));

wss.on('connection', ws => {
  const cid = String(nextId++);
  sockets.set(cid, ws);
  ws.on('message', raw => {
    const cmd = core.parseMessage(raw.toString());
    if (!cmd) return send(cid, { type: 'error', error: 'Mensaje inválido' });
    inbox$.next({ ...cmd, cid, ts: Date.now() });
  });
  ws.on('close', () => { sockets.delete(cid); inbox$.next({ type: 'leave', cid, ts: Date.now() }); });
  ws.on('error', e => console.error('[ws]', e.message));
});

server.listen(PORT, () => console.log(`SyncBoard en http://localhost:${PORT}`));
