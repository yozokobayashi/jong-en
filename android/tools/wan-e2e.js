// WAN 対戦を通しで: 本物の index.html（ホスト 1・参加者 2）と、本物の中継（wrangler dev）をつなぐ。
//   (cd relay && npm ci) ; cd android && ./gradlew :core:testClasses :core:writeTestClasspath && node tools/wan-e2e.js [画面写真を置くフォルダ]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const assert = require('assert/strict');
const fs = require('fs'), path = require('path');
const { startRelay, sleep } = require('../../relay/test/dev.js');
const root = path.join(__dirname, '..'), out = process.argv[2], APP = 'http://127.0.0.1:18480';
const step = m => console.log('ok  ' + m);
const server = spawn('java', ['-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-cp', fs.readFileSync(path.join(root, 'core/build/test-classpath.txt'), 'utf8'),
  'dev.jongen.core.DevServerKt', path.join(root, '../index.html'), path.join(root, 'app/src/main/assets/app.js')]);
let log = '';
for (const s of [server.stdout, server.stderr]) s.on('data', d => { log += d; });
process.on('exit', () => server.kill());
const pages = [];
const until = async (what, f, ms = 20000) => {
  for (let t = Date.now(); Date.now() - t < ms;) { if (await f()) return; await sleep(60); }
  for (const p of pages) console.log('    ' + JSON.stringify(await p.evaluate(() => ({ mode: NET.mode, room: WAN.room, ready: WAN.ready, tries: WAN.tries, down: WAN.downAt && Date.now() - WAN.downAt, live: [...WAN.live], clients: [...NET.clients].map(([i, c]) => [i, c.name]), pend: [...NET.pend.keys()], ws: NET.ws && NET.ws.readyState, code: WAN.code, msg: document.getElementById('msg').textContent, notice: document.getElementById('noticeText').textContent, lobby: document.getElementById('lobbyTitle').textContent, subs: G.players.map(q => q.sub) })).catch(e => e.message)));
  throw new Error('待っても来ない: ' + what);
};
(async () => {
  // RELAY=wss://… なら、置いてある本物の中継で試す。落とすことはできないので、代わりに全員の接続を同時に切る
  const live = process.env.RELAY, cut = () => Promise.all(pages.map(p => p.evaluate(() => { if (NET.ws) NET.ws.close(); }))).then(() => sleep(1000));
  const relay = live ? { url: live, down: cut, up() {}, restart: cut, stop() {} } : await startRelay({ AWAY_MS: 30000 });
  await until('サーバー', () => log.includes('READY'));
  const b = await chromium.launch({ ...(live && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1' } } : { args: ['--proxy-server=direct://', '--proxy-bypass-list=*'] }) });
  const errors = [];
  const open = async size => {
    const c = await b.newContext({ viewport: size, hasTouch: true });
    await c.addCookies([{ name: 'jongen', value: 'dev', url: APP, httpOnly: true, sameSite: 'Strict' }]);
    await c.addInitScript(u => { window.__relay = u; }, relay.url);
    const p = await c.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(APP + '/'); pages.push(p); return p;
  };
  const txt = (p, id) => p.evaluate(i => document.getElementById(i).textContent, id);
  const vis = (p, id) => p.evaluate(i => !document.getElementById(i).classList.contains('hidden'), id);
  const shot = async (p, n) => { if (out) await p.screenshot({ path: path.join(out, n + '.png') }); };
  const name = async (p, n) => { await p.waitForSelector('#nameOverlay:not(.hidden)'); await p.fill('#nameInput', n); await p.click('#nameOk'); };
  const [h, a, c] = await Promise.all([open({ width: 393, height: 830 }), open({ width: 852, height: 393 }), open({ width: 720, height: 780 })]);

  await h.click('#hostBtn'); await shot(h, 'where'); await h.click('#whereWan'); await name(h, '親');
  await until('部屋番号', () => h.evaluate(() => !!WAN.room));
  const no = await h.evaluate(() => WAN.room);
  assert.match((await txt(h, 'lobbyInfo')).replace(/\D/g, ''), new RegExp(no));
  await until('常駐', () => log.includes('APP /app/wan {on=1}'));
  step('部屋を作る');

  await a.click('#joinBtn'); await until('掲示板', async () => /募集中の部屋はありません/.test(await txt(a, 'boardList')));
  await h.selectOption('#boardSel', '1'); await sleep(1000); await a.click('#boardReload');
  await until('掲示板に載る', async () => /初心者歓迎.*あと3人/.test(await txt(a, 'boardList')));
  await shot(a, 'join'); await shot(h, 'lobby1');
  await a.click('.boardRow'); await name(a, '甲');
  await until('甲が入る', async () => /甲/.test(await txt(h, 'lobbyPlayers')));
  await c.click('#joinBtn'); await c.fill('#joinNo', no.slice(0, 3) + ' ' + no.slice(3)); await shot(c, 'join2'); await c.click('#joinNoGo'); await name(c, '乙');
  await until('乙が入る', async () => /乙/.test(await txt(h, 'lobbyPlayers')));
  await until('参加者のロビー', async () => /親.*甲.*乙/.test(await txt(a, 'lobbyPlayers')));
  await shot(h, 'lobby3'); await shot(a, 'lobbyGuest');
  step('掲示板と番号で入る');

  // ロビーで中継が落ちて立て直されても、同じ席のまま続く
  await relay.down(); if (!live) await until('切れた案内', async () => /つなぎ直し/.test(await txt(a, 'lobbyTitle') + await txt(c, 'lobbyTitle'))); await relay.up();
  await until('全員戻る', async () => await h.evaluate(() => WAN.ready && NET.clients.size === 2 && [...NET.clients.keys()].every(i => WAN.live.has(i))), 30000);
  assert.deepEqual(await h.evaluate(() => [...NET.clients.values()].map(x => [x.name, x.seat]).sort()), [['乙', 2], ['甲', 1]].sort());
  step('ロビーで中継の立て直し');

  // 持ち時間や演出を縮めて打つ。甲・乙は、来た問いに少し待ってから答える
  for (const p of pages) await p.evaluate(() => { UI.motion = false; SPEED = 4; UI.autoTimeout = 0; window.__asks = []; });
  for (const p of [a, c]) await p.evaluate(() => { const f = CLIENT.onAsk; CLIENT.onAsk = function (m) { window.__asks.push(m); return f.call(this, m); };
    window.__tap = () => { if (AUTO.pass) AUTO.pass(); else if (AUTO.turn) AUTO.turn(); }; });
  await h.evaluate(() => { const f = NET.ask; window.__sent = 0; NET.ask = function (s, m) { window.__sent++; return f.call(this, s, m); }; });
  // 開始の瞬間にホストの通信が黙って切れていて、「始まった」の知らせが消えても、参加者はロビーに取り残されない
  await h.evaluate(() => { NET.ws.send = () => {}; document.getElementById('lobbyStart').click(); setTimeout(() => { NET.ws.close(); }, 800); });
  await until('対局の画面', async () => !await vis(a, 'startScreen') && !await vis(c, 'startScreen'));
  let auto = true, hostAuto = true;            // auto=false の間、甲は自分の番で手を止める（鳴きは見送る）
  (async () => { for (;;) { try { if (hostAuto) await h.evaluate(() => { if (AUTO.pass) AUTO.pass(); else if (AUTO.turn) AUTO.turn(); const o = document.getElementById('overlay'), n = document.querySelector('#resFoot button'); if (!o.classList.contains('hidden') && n) n.click(); });
    await c.evaluate(() => window.__tap());
    await a.evaluate(all => { if (all || AUTO.pass) window.__tap(); }, auto); } catch (e) { if (!b.isConnected()) return; /* 読み直しの間は失敗する */ } await sleep(120); } })();
  const river = p => p.evaluate(() => G.players.reduce((n, q) => n + q.disc.length, 0) + 1000 * (G.kyoku * 10 + G.honba));
  await until('打牌が進む', async () => await river(a) > 6);
  assert.equal(await h.evaluate(() => G.players.some(q => q.sub)), false);
  step('対局が進む');

  // 参加者が問われている間に、ホストの通信だけが切れて戻る
  auto = false; await until('甲への問い', () => a.evaluate(() => !!AUTO.turn), 40000);
  const tk = await a.evaluate(() => window.__asks.at(-1).token);
  await h.evaluate(() => { const w = NET.ws; w.onclose = null; w.close(); WAN.hostLost(); window.__down = [...NET.pend.keys()]; });
  await until('ホスト待ちの案内', async () => /ホストの通信/.test(await txt(a, 'msg')));
  await until('同じ問いが出し直される', () => a.evaluate(t => window.__asks.filter(m => m.token === t).length === 2 && !!AUTO.turn, tk));
  await a.evaluate(() => window.__tap()); await until('答えが通る', () => h.evaluate(t => !NET.pend.has(t), tk));
  assert.equal(await h.evaluate(() => G.players.some(q => q.sub)), false);
  auto = true; step('ホストの通信が切れて戻る');

  // 答えた直後にホストが切れていた: 聞き直さず、同じ答えを返す
  auto = false; await until('甲への問い', () => a.evaluate(() => !!AUTO.turn), 40000);
  await h.evaluate(() => { const w = NET.ws; w.onclose = null; w.onmessage = null; });
  const t2 = await a.evaluate(() => { const t = window.__asks.at(-1).token; window.__tap(); return t; }); await sleep(200);
  await h.evaluate(() => { NET.ws.close(); WAN.hostLost(); });
  await until('同じ答えが届く', () => h.evaluate(t => !NET.pend.has(t), t2)); auto = true;
  step('切れている間の答え');

  // 対局中に中継が落ちて立て直される。だれも代打にならない
  auto = false; await until('問いが出ている', () => a.evaluate(() => !!AUTO.turn), 40000);
  await relay.restart();
  await until('全員戻る', () => h.evaluate(() => WAN.ready && NET.clients.size === 2 && [...NET.clients.keys()].every(i => WAN.live.has(i))), 40000);
  auto = true; const r0 = await river(h); await until('続きが進む', async () => await river(h) !== r0 && await river(a) === await river(h), 30000);
  assert.equal(await h.evaluate(() => G.players.some(q => q.sub)), false);
  step('対局中に中継の立て直し');

  // 参加者が切れて戻る（画面の読み直し）
  await a.reload(); await until('甲が席に戻る', () => h.evaluate(() => NET.clients.size === 2 && !G.players.some(q => q.sub)));
  await until('甲の卓', () => a.evaluate(() => CLIENT.active && !!CLIENT.lastState));
  step('参加者の読み直し');
  await a.evaluate(() => { UI.motion = false; SPEED = 4; UI.autoTimeout = 0; window.__asks = []; window.__tap = () => { if (AUTO.pass) AUTO.pass(); else if (AUTO.turn) AUTO.turn(); }; });

  // 結果画面が参加者にも出る。数え: 1 通にまとまっているか
  await h.evaluate(() => { const w = NET.ws, f = w.send.bind(w); window.__n = [0, 0, 0]; w.send = s => { window.__n[0]++; window.__n[1] += (s.match(/"t":"h2/g) || []).length; window.__n[2] = Math.max(window.__n[2], s.length); f(s); }; });
  hostAuto = true; await h.evaluate(() => { if (G.wall.length > 12) G.wall.splice(0, G.wall.length - 12); });   // 山を短くして、早く流局へ
  await until('結果の画面', () => c.evaluate(() => !document.getElementById('overlay').classList.contains('hidden') && document.querySelectorAll('#resFoot .standings .row').length === 4), 60000);
  const n = await h.evaluate(() => window.__n); console.log('    まとめ送り: ' + n[1] + ' 件を ' + n[0] + ' 通、最大 ' + n[2] + ' 文字');
  assert.ok(n[0] < n[1] * .7); step('局の結果');

  // 外す
  hostAuto = false; await h.evaluate(() => document.getElementById('menuBtn').click()); await h.click('#menuKick'); await shot(h, 'kick');
  await h.click('#kickScroll .outBtn >> nth=0'); await h.click('#noticeOk');
  await until('外れた案内', async () => (await Promise.all([a, c].map(p => txt(p, 'noticeText')))).some(t => /外されています/.test(t)));
  assert.equal(await h.evaluate(() => NET.clients.size), 1); step('参加者を外す');
  // 閉じる
  const rest = await h.evaluate(() => [...NET.clients.values()][0].name), q = rest === '甲' ? a : c;
  await h.evaluate(() => { MENU.close(); NET.toAll({ t: 'hostgone' }); NET.close(); });
  await until('閉じた知らせ', async () => /ホストが部屋を閉じました/.test(await txt(q, 'noticeText')));
  await until('常駐を下ろす', () => log.lastIndexOf('APP /app/wan {on=0}') > log.lastIndexOf('APP /app/wan {on=1}'));
  await q.evaluate(() => document.getElementById('noticeOk').click());
  await q.click('#joinBtn'); await q.fill('#joinNo', no); await q.click('#joinNoGo'); await name(q, '甲');
  await until('無い番号の案内', async () => /見つかりません/.test(await txt(q, 'noticeText')));
  step('閉じる・無い番号');
  assert.deepEqual(errors, []); step('画面の誤りなし');
  await b.close(); relay.stop(); process.exit(0);
})().catch(e => { console.error(e.stack); process.exit(1); });
