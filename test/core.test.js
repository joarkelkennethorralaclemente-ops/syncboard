const test = require('node:test'), assert = require('node:assert');
const { applyOp, step, emptyWorld, parseMessage } = require('../src/core');
const S0 = { items: {}, version: 0 };
const note = { id: 'n1', kind: 'note', x: 1, y: 1, text: 'hola' };

test('add crea elemento sin mutar el estado original', () => {
  const copia = JSON.stringify(S0);
  const r = applyOp(S0, { type: 'add', item: note }, 'ana');
  assert.equal(r.state.items.n1.author, 'ana');
  assert.equal(r.state.version, 1);
  assert.equal(JSON.stringify(S0), copia);
});
test('add inválido o duplicado devuelve error explícito', () => {
  assert.ok(applyOp(S0, { type: 'add', item: { id: 'x', kind: 'raro' } }, 'a').error);
  const s = applyOp(S0, { type: 'add', item: note }, 'a').state;
  assert.ok(applyOp(s, { type: 'add', item: note }, 'a').error);
});
test('move y remove; elemento inexistente da error', () => {
  const s = applyOp(S0, { type: 'add', item: note }, 'a').state;
  assert.equal(applyOp(s, { type: 'move', id: 'n1', x: 9, y: 9 }, 'a').state.items.n1.x, 9);
  assert.equal(applyOp(s, { type: 'remove', id: 'n1' }, 'a').state.items.n1, undefined);
  assert.ok(applyOp(S0, { type: 'move', id: 'zz', x: 1, y: 1 }, 'a').error);
});
test('conflicto: dos movimientos con la misma versión base, gana el último', () => {
  const s1 = applyOp(S0, { type: 'add', item: note }, 'a').state;
  const s2 = applyOp(s1, { type: 'move', id: 'n1', x: 5, y: 5, baseV: 1 }, 'ana');
  assert.equal(s2.conflict, false);
  const s3 = applyOp(s2.state, { type: 'move', id: 'n1', x: 7, y: 7, baseV: 1 }, 'beto');
  assert.equal(s3.conflict, true);
  assert.equal(s3.state.items.n1.x, 7);
});
test('step: join + op genera snapshot, broadcast y ack', () => {
  let r = step(emptyWorld(), { type: 'join', cid: '1', room: 'a', user: 'ana' });
  assert.equal(r.out[0].msg.type, 'snapshot');
  r = step(r.world, { type: 'op', cid: '1', ts: 1, op: { opId: 'o1', type: 'add', item: note } });
  assert.deepEqual(r.out.map(o => o.msg.type), ['op', 'ack']);
  assert.equal(r.world.rooms.a.history.length, 1);
});
test('step: salas aisladas y leave limpia presencia', () => {
  let r = step(emptyWorld(), { type: 'join', cid: '1', room: 'a', user: 'ana' });
  r = step(r.world, { type: 'join', cid: '2', room: 'b', user: 'beto' });
  r = step(r.world, { type: 'op', cid: '1', ts: 1, op: { opId: 'o', type: 'add', item: note } });
  assert.equal(Object.keys(r.world.rooms.b.state.items).length, 0);
  r = step(r.world, { type: 'leave', cid: '1' });
  assert.equal(Object.keys(r.world.rooms.a.users).length, 0);
});
test('parseMessage valida entradas', () => {
  assert.equal(parseMessage('no es json'), null);
  assert.equal(parseMessage('{"type":"join","room":"","user":"a"}'), null);
  assert.equal(parseMessage('{"type":"join","room":"r","user":"a"}').type, 'join');
});
