'use strict';
// NÚCLEO FUNCIONAL: funciones puras, sin red, reloj ni DOM. Se comparte con el navegador.
const emptyWorld = () => ({ rooms: {}, clients: {} });
const emptyRoom = () => ({ state: { items: {}, version: 0 }, history: [], users: {} });
const isNum = Number.isFinite;
const clean = s => (typeof s === 'string' ? s.trim().slice(0, 24) : '');
const listUsers = users => Object.entries(users).map(([cid, u]) => ({ cid, ...u }));
const setRoom = (w, name, room) => ({ ...w, rooms: { ...w.rooms, [name]: room } });

// Mensaje crudo -> comando validado (o null)
const parseMessage = raw => {
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  switch (m.type) {
    case 'join': { const room = clean(m.room), user = clean(m.user); return room && user ? { type: 'join', room, user } : null; }
    case 'op': return m.op && typeof m.op === 'object' && typeof m.op.opId === 'string' ? { type: 'op', op: m.op } : null;
    case 'cursor': return isNum(m.x) && isNum(m.y) ? { type: 'cursor', x: m.x, y: m.y } : null;
    default: return null;
  }
};

// Devuelve un NUEVO estado de lienzo; cada cambio sube la versión del elemento (v).
const put = (state, id, item) => {
  const version = state.version + 1;
  const items = { ...state.items };
  if (item) items[id] = { ...item, v: version }; else delete items[id];
  return { items, version };
};

// (estado, operación, usuario) -> { state, conflict } | { error }
// Política de conflictos: gana la ÚLTIMA operación aceptada por el servidor.
// Si la operación se basó en una versión vieja (baseV < v), se aplica y se marca conflict=true.
const applyOp = (state, op, user) => {
  const it = state.items[op.id];
  const stale = !!(it && isNum(op.baseV) && op.baseV < it.v);
  switch (op.type) {
    case 'add': {
      const i = op.item;
      if (!i || typeof i.id !== 'string' || !['stroke', 'note'].includes(i.kind)) return { error: 'Elemento inválido' };
      if (state.items[i.id]) return { error: 'El elemento ya existe' };
      if (i.kind === 'stroke' && !(Array.isArray(i.points) && i.points.length <= 5000)) return { error: 'Trazo inválido' };
      return { state: put(state, i.id, { x: 0, y: 0, ...i, author: user }), conflict: false };
    }
    case 'move':
      if (!it) return { error: 'El elemento ya no existe (otro usuario lo eliminó)' };
      if (!isNum(op.x) || !isNum(op.y)) return { error: 'Coordenadas inválidas' };
      return { state: put(state, op.id, { ...it, x: op.x, y: op.y }), conflict: stale };
    case 'remove':
      if (!it) return { error: 'El elemento ya no existe' };
      return { state: put(state, op.id, null), conflict: stale };
    default: return { error: 'Operación desconocida' };
  }
};

// (mundo, comando) -> { world, out }. out = mensajes a enviar; el servidor solo los entrega.
const step = (world, cmd) => {
  const c = world.clients[cmd.cid];
  switch (cmd.type) {
    case 'join': {
      const room = world.rooms[cmd.room] || emptyRoom();
      const users = { ...room.users, [cmd.cid]: { user: cmd.user, x: 0, y: 0 } };
      const nr = { ...room, users };
      return {
        world: { ...setRoom(world, cmd.room, nr), clients: { ...world.clients, [cmd.cid]: { room: cmd.room, user: cmd.user } } },
        out: [
          { to: 'sender', cid: cmd.cid, room: cmd.room, msg: { type: 'snapshot', state: nr.state, history: nr.history.slice(-30), users: listUsers(users) } },
          { to: 'others', cid: cmd.cid, room: cmd.room, msg: { type: 'presence', users: listUsers(users) } }
        ]
      };
    }
    case 'leave': {
      if (!c) return { world, out: [] };
      const room = world.rooms[c.room];
      const { [cmd.cid]: _u, ...users } = room.users;
      const { [cmd.cid]: _c, ...clients } = world.clients;
      return { world: { ...setRoom(world, c.room, { ...room, users }), clients }, out: [{ to: 'all', cid: cmd.cid, room: c.room, msg: { type: 'presence', users: listUsers(users) } }] };
    }
    case 'cursor': {
      if (!c) return { world, out: [] };
      const room = world.rooms[c.room];
      const users = { ...room.users, [cmd.cid]: { ...room.users[cmd.cid], x: cmd.x, y: cmd.y } };
      return { world: setRoom(world, c.room, { ...room, users }), out: [{ to: 'others', cid: cmd.cid, room: c.room, msg: { type: 'cursor', cid: cmd.cid, user: c.user, x: cmd.x, y: cmd.y } }] };
    }
    case 'op': {
      if (!c) return { world, out: [{ to: 'sender', cid: cmd.cid, msg: { type: 'nack', opId: cmd.op.opId, error: 'Únete a una sala primero' } }] };
      const room = world.rooms[c.room];
      const r = applyOp(room.state, cmd.op, c.user);
      if (r.error) return { world, out: [{ to: 'sender', cid: cmd.cid, room: c.room, msg: { type: 'nack', opId: cmd.op.opId, error: r.error } }] };
      const entry = { seq: r.state.version, user: c.user, ts: cmd.ts, op: cmd.op, conflict: r.conflict };
      const history = [...room.history, entry].slice(-200);
      return {
        world: setRoom(world, c.room, { ...room, state: r.state, history }),
        out: [
          { to: 'all', cid: cmd.cid, room: c.room, msg: { type: 'op', entry } },
          { to: 'sender', cid: cmd.cid, room: c.room, msg: { type: 'ack', opId: cmd.op.opId, seq: entry.seq } }
        ]
      };
    }
    default: return { world, out: [] };
  }
};

const api = { emptyWorld, applyOp, step, parseMessage };
if (typeof module !== 'undefined') module.exports = api; else window.Core = api;
