/* 中継の試験。wrangler dev で本物の実行環境（workerd）を立てて叩く。 使い方: cd relay && npm ci && npm test */
const assert = require('node:assert/strict');
const { startRelay, sleep } = require('./dev.js');
const ORIGIN = 'http://127.0.0.1:18480';
let ipN = 1;
(async () => {
  const relay = await startRelay({ AWAY_MS: 4000, LOBBY_MS: 25000, STALE_MS: 60000, BOARD_MS: 5000 });
  const back = (h, o) => open(`/r/${h.i.room}?host=${h.i.key}&rid=${h.i.rid}`, o);
  const open = (path, { ip = '10.0.0.' + ipN++, origin = ORIGIN, v = 1 } = {}) => new Promise((ok, no) => {
    const w = new WebSocket(`ws://127.0.0.1:${relay.port}${path}${path.includes('?') ? '&' : '?'}v=${v}`, { headers: { Origin: origin, 'CF-Connecting-IP': ip } });
    w.q = []; w.ip = ip; w.closed = new Promise(r => { w.onclose = r; });
    w.say = o => w.send(typeof o === 'string' ? o : JSON.stringify(o));
    w.m = (...l) => w.say({ t: 'm', l });
    w.onmessage = e => w.q.push(JSON.parse(e.data));
    w.get = async (f, ms = 4000) => {
      const g = typeof f === 'string' ? m => m.t === f : f;
      for (let i = 0; i < ms / 10; i++) { const k = w.q.findIndex(g); if (k >= 0) return w.q.splice(k, 1)[0]; await sleep(10); }
      throw new Error('来ない: ' + f + ' 残り ' + JSON.stringify(w.q).slice(0, 400));
    };
    w.onopen = () => ok(w); w.onerror = () => no(new Error('つながらない ' + path));
  });
  const host = async o => { const h = await open('/new', o); h.i = await h.get('hosted'); return h; };
  const enter = async (h, name, o = {}) => {
    const g = await open('/r/' + h.i.room, o); g.say({ t: 'join', name, key: o.key, rid: o.rid });
    const j = await h.get(m => m.t === 'c2h' && m.data.t === 'join' && m.data.name === name);
    h.m({ t: 'h2c', to: j.from, data: { t: 'joined', seat: 1, key: 'K' + name } });
    await g.get('joined'); g.id = j.from; return g;
  };
  const board = async () => (await (await fetch(`http://127.0.0.1:${relay.port}/board`, { headers: { Origin: ORIGIN, 'CF-Connecting-IP': '10.9.0.' + ipN++ } })).json()).rooms;
  const code = async (path, o) => (await (await open(path, o)).get('reject')).code;
  const tests = {
    async '部屋を作って入り、知らせと返事が届く'() {
      const h = await host(); assert.match(h.i.room, /^[1-9]\d{5}$/);
      const a = await enter(h, '甲'), b = await enter(h, '乙'), c = await open('/r/' + h.i.room);
      h.m({ t: 'h2c', to: a.id, data: { t: 'state', n: 1 } }, { t: 'h2all', data: { t: 'dice' } }, { t: 'h2c', to: b.id, data: { t: 'state', n: 2 } });
      assert.equal((await a.get('state')).n, 1); await a.get('dice'); await b.get('dice'); assert.equal((await b.get('state')).n, 2);
      a.say({ t: 'act', token: 3, action: { type: 'pass' } });
      assert.deepEqual(await h.get(m => m.data && m.data.t === 'act'), { t: 'c2h', from: a.id, data: { t: 'act', token: 3, action: { type: 'pass' } } });
      c.say({ t: 'act', token: 1 }); a.say({ t: 'join', name: '別名' }); await sleep(200);
      assert.deepEqual(h.q, []); assert.deepEqual(c.q, []);          // 名乗る前の操作・2 回目の名乗り・入室前の人への配布は通らない
      a.close(); assert.deepEqual(await h.get('c2h'), { t: 'c2h', from: a.id, data: { t: 'bye' } });
      h.say({ t: 'end' }); assert.equal((await b.get('hostgone')).why, 'closed'); await b.closed;
      assert.equal(await code('/r/' + h.i.room), 'none');
    },
    async '断る理由が届く'() {
      assert.equal(await code('/r/999999'), 'none');
      assert.equal(await code('/new', { v: 9 }), 'version');
      assert.equal(await code('/new', { origin: 'https://example.com' }), 'origin');
      const ip = '10.5.5.5', got = [];
      for (let i = 0; i < 7; i++) { const w = await open('/new', { ip }); await sleep(30); while (!w.q.length) await sleep(10); got.push(w.q[0].code || w.q[0].t); w.say && w.readyState === 1 && w.say({ t: 'end' }); }
      assert.deepEqual([got[0], got[6]], ['hosted', 'busy']);
      const h = await host(), x = await open('/r/' + h.i.room); x.say({ t: 'join', name: '丙', rid: 'ちがう部屋' });
      assert.equal((await x.get('reject')).code, 'none');
      assert.equal(await code(`/r/${h.i.room}?host=x&rid=${h.i.rid}`), 'none'); assert.equal(await code(`/r/${h.i.room}?host=${h.i.key}&rid=x`), 'none');
      const z = await open('/r/' + h.i.room); z.say('x'.repeat(5000)); assert.equal((await z.get('reject')).code, 'toomuch');
      h.say({ t: 'end' });
    },
    async '外した人は入り直せない'() {
      const h = await host(), a = await enter(h, '甲');
      h.say({ t: 'm', l: [{ t: 'kick', to: a.id }] });
      assert.equal((await a.get('reject')).code, 'kicked'); await a.closed; await sleep(100);
      assert.equal(await code('/r/' + h.i.room, { ip: a.ip }), 'kicked');
      await enter(h, '乙');
      const b1 = await enter(h, '丙'), b2 = await open('/r/' + h.i.room, { ip: b1.ip });          // もう 1 本つないでおいても、名乗れない
      h.say({ t: 'm', l: [{ t: 'kick', to: b1.id }] }); await b1.get('reject'); b2.say({ t: 'join', name: '丙2' });
      assert.equal((await b2.get('reject')).code, 'kicked');
      h.close(); await sleep(100); const h2 = await back(h, { ip: a.ip }); await h2.get('hosted');   // ホストは、外した人と同じ回線からでも戻れる
      h2.say({ t: 'end' });
    },
    async '席を塞がれてもホストは戻れる'() {
      const h = await host(), a = await enter(h, '甲'), ip = '10.7.7.7', got = [];
      h.close(); await a.get('hostaway');
      for (let i = 0; i < 8; i++) { const w = await open('/r/' + h.i.room, { ip }); w.say({ t: 'join', name: 'x' + i }); while (!w.q.length) await sleep(10); got.push(w.q[0].code || w.q[0].t); }
      assert.deepEqual([got[5], got[6]], ['hostaway', 'crowded']);
      for (let i = 0; i < 4; i++) await open('/r/' + h.i.room).then(w => w.say({ t: 'join', name: 'y' + i }));
      const h2 = await back(h); assert.deepEqual((await h2.get('hosted')).here, [a.id]);
      // 席の数を超えて通したら、その人は断られ、ホストには抜けた知らせが来る
      const ids = []; for (let i = 0; i < 4; i++) ids.push((await h2.get(m => m.data && m.data.t === 'join')).from);
      h2.m(...ids.map(to => ({ t: 'h2c', to, data: { t: 'joined', seat: 1 } })));
      assert.ok(ids.includes((await h2.get(m => m.data && m.data.t === 'bye')).from)); h2.say({ t: 'end' });
    },
    async '知らせの出しすぎは止める'() {
      const h = await host(); let n = 0;
      for (; n < 130; n++) { h.say({ t: 'info', started: false, len: 4, free: 1 + n % 2, word: 0 }); if (n % 40 === 39) await sleep(200); }
      assert.equal((await h.get('unlisted')).why, 'worn');                                                                 // 切らずに、掲示板から下ろすだけ
      assert.ok(!(await board()).some(x => x.no === h.i.room)); assert.equal(h.readyState, 1);
      h.say({ t: 'info', started: true, len: 4, free: 0, word: -1 }); const late = await enter(h, '甲'); late.close(); h.say({ t: 'end' });
      const g = await host(), a = await enter(g, '甲'); for (let i = 0; i < 60; i++) a.say({ t: 'back' });
      assert.equal((await a.get('reject')).code, 'toomuch'); assert.equal((await g.get(m => m.data && m.data.t === 'bye')).from, a.id); g.say({ t: 'end' });
    },
    async 'ホストが切れて戻る'() {
      const h = await host(), a = await enter(h, '甲');
      h.close(); await a.get('hostaway');
      a.say({ t: 'act', token: 1 });
      const w = await open('/r/' + h.i.room); w.say({ t: 'join', name: '丁' }); await w.get('hostaway');   // 不在中に来た人は待たせる
      const h2 = await back(h);
      const i = await h2.get('hosted'); assert.deepEqual([i.back, i.here], [true, [a.id]]);
      await a.get('hostback'); await w.get('hostback');
      assert.equal((await h2.get('c2h')).data.name, '丁'); assert.deepEqual(h2.q, []);
      // 古い接続が残ったまま入り直しても、進行役は 1 本
      const h3 = await back(h); await h3.get('hosted');
      assert.equal((await h2.get('reject')).code, 'moved'); await h2.closed; await sleep(200);
      h3.m({ t: 'h2all', data: { t: 'dice' } }); await a.get('dice'); assert.ok(!a.q.some(m => m.t === 'hostaway'));
      h3.close(); await a.get('hostaway'); assert.equal((await a.get('hostgone', 9000)).why, 'away');
      assert.equal(await code('/r/' + h.i.room), 'none');
    },
    async '休止をまたいで続く'() {
      const h = await host(), a = await enter(h, '甲');
      await sleep(13000);
      h.say({ t: 'ping' }); await h.get('hb'); a.say({ t: 'ping' }); await a.get('hb');
      h.m({ t: 'h2c', to: a.id, data: { t: 'state', n: 7 } }); assert.equal((await a.get('state')).n, 7);
      a.say({ t: 'peek' }); await a.get('hosthere');
      h.say({ t: 'end' }); await a.get('hostgone');
    },
    async '始まらない部屋は終わり、始まれば続く'() {
      const h = await host(), g = await host();
      g.say({ t: 'info', started: true, len: 4, free: 0, word: -1 });
      assert.equal((await h.get('hostgone', 29000)).why, 'old');
      await sleep(500); g.say({ t: 'ping' }); await g.get('hb'); assert.equal(g.readyState, 1);
      g.say({ t: 'info', started: false, len: 4, free: 3, word: -1 }); await sleep(200);        // 終えて募集に戻した部屋は、そこから数え直す
      g.close(); await sleep(300); const g2 = await back(g); await g2.get('hosted'); g2.say({ t: 'end' });
    },
    async '掲示板に載り、消える'() {
      const h = await host(), no = h.i.room, mine = async () => (await board()).find(r => r.no === no);
      assert.equal(await mine(), undefined);
      const info = o => h.say({ t: 'info', started: false, len: 8, free: 3, word: 1, ...o });
      info(); await sleep(200); assert.deepEqual(await mine(), { no, len: 8, free: 3, word: 1 });
      info({ free: 1 }); await sleep(200); assert.equal((await mine()).free, 1);
      info({ free: 0 }); await sleep(200); assert.equal(await mine(), undefined);
      info({ word: 99 }); await sleep(200); assert.equal(await mine(), undefined);
      info(); await sleep(200); assert.ok(await mine()); info({ started: true }); await sleep(200); assert.equal(await mine(), undefined);
      info(); await sleep(200); h.close(); await sleep(300); assert.equal(await mine(), undefined);
      const k = await back(h); await k.get('hosted'); await sleep(200); assert.ok(await mine());
      await sleep(5200); assert.equal(await mine(), undefined);                      // 載せっぱなしは期限で消える
      k.say({ t: 'info', started: false, len: 8, free: 3, word: 1, again: 1 }); await sleep(200); assert.ok(await mine());
      k.say({ t: 'end' }); await sleep(300); assert.equal(await mine(), undefined);
      const f = await host(); for (let i = 0; i < 12; i++) f.say({ t: 'info', started: false, len: 4, free: 1 + i % 3, word: 2 }); f.say({ t: 'end' });
      await f.get('hostgone'); await sleep(400); assert.ok(!(await board()).some(x => x.no === f.i.room));   // 続けざまに変えてすぐ閉じても、残らない
      const hs = []; for (let i = 0; i < 4; i++) { const g = await host({ ip: `2001:db8:5:${i}00::1` }); g.say({ t: 'info', started: false, len: 4, free: 3, word: 0 }); hs.push(g); await sleep(80); }
      await hs[3].get('unlisted'); hs[0].say({ t: 'end' }); await sleep(300); hs[3].say({ t: 'info', started: false, len: 4, free: 3, word: 0 }); await sleep(300);
      assert.ok((await board()).some(x => x.no === hs[3].i.room)); for (const g of hs) g.say({ t: 'end' });                     // 1 つの契約から載せられるのは 3 件
      const bad = await fetch(`http://127.0.0.1:${relay.port}/board`); assert.equal(bad.status, 403);
    },
  };
  let ng = 0;
  await Promise.all(Object.entries(tests).map(([n, f]) => f().then(() => console.log('ok  ' + n), e => { ng++; console.log('NG  ' + n + '\n' + e.stack); })));
  // 中継が落ちて立て直されたとき。参加者が先に戻っても、ホストが先に戻っても続く
  for (const first of ['参加者', 'ホスト']) try {
    const h = await host(), a = await enter(h, '甲');
    await relay.restart(); await Promise.all([h.closed, a.closed]);
    let h2, a2;
    const A = async () => { a2 = await open('/r/' + h.i.room); a2.say({ t: 'join', name: '甲', key: 'K甲', rid: h.i.rid }); await sleep(150); };
    const H = async () => { h2 = await back(h); await h2.get('hosted'); };
    if (first === '参加者') { await A(); await a2.get('hostaway'); await H(); } else { await H(); await A(); }
    const j = await h2.get('c2h'); assert.equal(j.data.key, 'K甲');
    h2.m({ t: 'h2c', to: j.from, data: { t: 'joined', seat: 1 } }); await a2.get('joined'); h2.say({ t: 'end' });
    console.log('ok  中継の立て直し（' + first + 'が先）');
  } catch (e) { ng++; console.log('NG  中継の立て直し（' + first + 'が先）\n' + e.stack); }
  relay.stop();
  process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
