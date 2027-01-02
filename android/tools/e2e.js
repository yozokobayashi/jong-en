// 本物の index.html とアプリのサーバーを、Chromium 2 つ（ホストのアプリ役・ブラウザの参加者役）で通す。
// 要るもの: node と playwright、LAN のアドレスを持つ機械。
// プロキシのある環境では HTTPS_PROXY などを外して動かす（WebSocket がプロキシへ回されるため）。
//   ./gradlew :core:testClasses :core:writeTestClasspath && node tools/e2e.js [画面写真を置くフォルダ]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = process.argv[2];
const APP = 'http://127.0.0.1:18480';
const step = m => console.log('ok  ' + m);

const cp = fs.readFileSync(path.join(root, 'core/build/test-classpath.txt'), 'utf8');
const server = spawn('java', ['-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-cp', cp, 'dev.jongen.core.DevServerKt',
  path.join(root, '../index.html'), path.join(root, 'app/src/main/assets/app.js')]);
let log = '';
server.stdout.on('data', d => { log += d; });
server.stderr.on('data', d => { log += d; });
process.on('exit', () => server.kill());

const until = async (what, f) => {
  for (let i = 0; i < 150; i++) {
    if (await f()) return;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('待っても来ない: ' + what + '\n' + log.split('\n').slice(-15).join('\n'));
};

(async () => {
  await until('サーバー', () => log.includes('READY'));
  const b = await chromium.launch({ args: ['--proxy-server=direct://', '--proxy-bypass-list=*', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const open = async (url, size, cookie) => {
    const ctx = await b.newContext({ viewport: size, hasTouch: true });
    if (cookie) await ctx.addCookies([{ name: 'jongen', value: 'dev', url: APP, httpOnly: true, sameSite: 'Strict' }]);
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(url + ' ' + e.message));
    await p.goto(url);
    return p;
  };
  const shot = async (p, n) => { if (out) await p.screenshot({ path: path.join(out, n + '.png') }); };
  const back = p => p.evaluate(() => window.__appBack());
  const vis = (p, id) => p.evaluate(i => !document.getElementById(i).classList.contains('hidden'), id);

  const host = await open(APP + '/', { width: 393, height: 830 }, true);
  await until('読み上げの準備', () => host.evaluate(() => window.__nativeTTS === true));
  assert.equal(await back(host), 'exit');
  await host.click('#titleMenuBtn');
  await host.click('#tabHelp');
  await host.click('#menuYaku');
  assert(await vis(host, 'yakuOverlay'));
  assert.equal(await back(host), 'closed');
  assert(!await vis(host, 'yakuOverlay') && await vis(host, 'menuOverlay') && await vis(host, 'paneHelp'));   // 一覧へ戻る
  await host.click('#menuRule');
  await host.click('#menuResume');
  assert(!await vis(host, 'menuOverlay'));
  assert.equal(await back(host), 'exit');   // 見えないページを閉じて空振りしない
  await host.click('#titleMenuBtn');
  while (await vis(host, 'menuOverlay')) assert.equal(await back(host), 'closed');
  assert.deepEqual(await host.evaluate(() => [PRO.has('hanchan'), HIST.max, document.title, document.getElementById('modeHanchan').textContent,
    document.getElementById('selVoice').textContent.includes('★'), document.getElementById('proTag').classList.contains('hidden'),
    getComputedStyle(document.getElementById('menuPro')).display]), [true, 300, '雀縁 — 東風戦/半荘戦', '半荘戦', false, true, 'none']);
  step('題字の画面と戻るキー');

  // 設定は選んだそばから残り、開き直しても同じ
  await host.click('#titleMenuBtn');
  await host.click('#tabSet');
  await host.click('#ckKiriage');
  await host.click('#ckAka');
  await host.click('#faceTxt');
  await host.click('#spd2');
  for (const id of ['ckMotion', 'ckVib', 'ckHint']) await host.click('#' + id);
  await host.evaluate(() => document.getElementById('noCallToggle').click());   // 鳴きなしは残さない
  await host.evaluate(() => { const v = document.getElementById('volBgm'); v.value = '20'; v.dispatchEvent(new Event('change', { bubbles: true })); });
  await host.reload();
  assert.deepEqual(await host.evaluate(() => [RULES.kiriage, document.getElementById('ckKiriage').checked, RULES.aka, document.getElementById('ckAka').checked, TILE_FACE,
    document.getElementById('faceTxt').classList.contains('on'), SPEED, UI.volBgm, document.getElementById('volBgm').value,
    UI.motion, UI.vib, UI.hint, document.getElementById('ckHint').checked, document.body.classList.contains('hintOn'), UI.noCall]),
  [true, true, false, false, 'text', true, 2, .2, '20', false, false, true, true, true, false]);
  await host.evaluate(() => { localStorage.setItem('mahjongPrefs_v1', '{"ui":{"cpuLevel":"x","volSfx":"a","myVoice":5},"rules":3}'); });
  await host.reload();
  assert.deepEqual(await host.evaluate(() => [UI.cpuLevel, UI.volSfx, UI.myVoice, RULES.kiriage, RULES.aka]), ['normal', .85, 'ym', false, true]);
  // 成績は、古い版の混ざった履歴から引き継ぎ、履歴を消しても残る
  await host.evaluate(() => {
    localStorage.removeItem('mahjongStat_v1');
    localStorage.setItem('mahjongHist_v1', JSON.stringify([{ t: 'stat', k: 'win', pt: 8000 }, { t: 'win' }, { t: 'end', rank: 1 }]));
  });
  await host.reload();
  assert.deepEqual(await host.evaluate(() => { HIST.clear(); STAT.add({ t: 'stat', k: 'lose' }); return STAT.load().map(e => e.t); }), ['stat', 'stat', 'end']);
  await host.evaluate(() => { STAT.clear(); });
  // 別のルールで始めた対局を再開しても、選んだルールは変わらない
  assert.deepEqual(await host.evaluate(() => {
    SAVE.write({}); newGame(); G.wall = []; G.deadWall = []; G.kanOwners = new Set();
    RULES.kiriage = true; SAVE.write({}); const d = SAVE.read();
    PREFS.useRules(); SAVE.restore(d);
    const during = RULES.kiriage;
    document.body.click(); SAVE.clear(); PREFS.useRules();
    return [during, RULES.kiriage, PREFS.rules.kiriage];
  }), [true, false, false]);
  await host.reload();
  // 結果画面の和了牌: 赤でロンすれば赤、手に赤があっても普通の5でツモれば普通
  for (const winRed of [true, false]) {
    await host.evaluate(red => {
      newGame(); G.doraInds = [4]; G.doraRed = [true]; G.uraInds = [22]; G.uraRed = [true];
      const p = Object.assign(G.players[0], { hand: [3, 5, 13, 13, 13], red: [13], melds: [{ type: 'chi', tiles: [21, 22, 23], base: 21, from: 3, red: true }], riichi: true });
      const res = { yaku: [{ n: '赤ドラ', h: 2 }], han: 2, fu: 30, fuD: [] };
      showWinOverlay(p, red ? 1 : null, 13, !red, res, 2000, [{ s: 0, v: 2000 }], { isDealer: true, honba: 0, sticks: 0, base: 480, winRed: red });
    }, winRed);
    await until('結果画面', () => host.evaluate(() => !!document.querySelector('#overlay .winT')));
    assert.deepEqual(await host.evaluate(() => {
      const q = s => document.querySelectorAll('#overlay ' + s).length;
      return [q('.handRow .red5'), q('.winT.red5'), q('.meldGroup .red5'), q('.doraLine .red5')];
    }), [2, winRed ? 1 : 0, 1, 2]);
    await host.reload();
  }
  await until('読み上げの準備', () => host.evaluate(() => window.__nativeTTS === true));
  step('設定と成績の保存・結果画面の赤ドラ');

  await host.click('#hostBtn'); await host.click('#whereLan');   // アプリに入っている中継の住所で、行き先を聞く窓が出る
  await host.fill('#nameInput', '親');
  await host.click('#nameOk');
  await until('PIN と URL', async () => /http:[^]*入室PIN: \d/.test(await host.innerText('#lobbyInfo')));
  const info = await host.innerText('#lobbyInfo');
  const pin = info.match(/入室PIN: (\d{4})/)[1];
  const url = info.match(/http:\/\/[\d.:]+/)[0];
  await until('公開', () => log.includes('ROOM RoomState(open=true, listed=true)'));
  await until('画面を消さない', () => log.includes('APP /app/awake {on=1}'));
  await shot(host, 'lobby');
  step('部屋を作る');

  const guest = await open(url + '/', { width: 830, height: 393 });
  assert.equal(await guest.evaluate(() => typeof window.__appBack), 'undefined');
  const join = async text => {
    await guest.click('#joinBtn');
    await guest.click('.roomRow');
    await guest.fill('#nameInput', '子');
    await guest.click('#nameOk');
    await until('PIN の窓', async () => /PIN/.test(await guest.innerText('#nameTitle')));
    await guest.fill('#nameInput', text);
    await guest.click('#nameOk');
  };
  await join(pin === '1111' ? '2222' : '1111');
  await until('PIN 違い', async () => /PINが違います/.test(await guest.innerText('#noticeText')));
  await guest.click('#noticeOk');
  await join(pin);
  await until('ロビーに載る', async () => /子/.test(await host.innerText('#lobbyPlayers')));
  step('一覧から参加（PIN 違いは断る）');

  // 偽の部屋が仕込んだスクリプトは動かない（CSP）
  for (const p of [host, guest]) {
    const ran = await p.evaluate(async () => {
      const d = document.createElement('div');
      d.innerHTML = '<img src="data:," onerror="window.__evil=1">';
      document.body.appendChild(d);
      await new Promise(r => setTimeout(r, 300));
      d.remove();
      return !!window.__evil;
    });
    assert(!ran, '仕込まれたスクリプトが動いた');
  }
  step('仕込まれたスクリプトは動かない');

  await host.click('#lobbyStart');
  await until('参加者に配牌', () => guest.evaluate(() =>
    document.body.classList.contains('clientMode') && G.players.length === 4 && G.players[0].hand.length >= 13));
  await until('一覧から外れる', () => log.includes('listed=false'));
  assert.equal(await guest.evaluate(() => G.players[0].name), '子');
  assert(await guest.evaluate(() => G.players.slice(1).every(p => p.hand.every(x => x === 0))), 'ほかの人の手牌が届いている');
  await host.evaluate(() => { SPEED = 2; setAutoPlay(true); });
  await until('参加者の番', () => guest.evaluate(() => {
    if (AUTO.call) [...document.querySelectorAll('button')].find(b => /^(スルー|やめる)$/.test(b.textContent))?.click();   // 先に鳴きを聞かれたら見送る
    return G.turn === 0 && G.players[0].drawn !== null;
  }));
  await shot(host, 'host-game');
  await shot(guest, 'guest-game');
  // 赤ドラ: 他家が持っていることは届かず、本人は選んだほうを切れる
  const red = await host.evaluate(() => {
    const seat = SEATS.indexOf('remote'), p = G.players[seat], base = () => JSON.stringify(buildStateFor(seat));
    const a = base(), keep = G.players.map(q => [q.red, q.drawnRed]), ura = G.uraRed;
    G.players.forEach((q, i) => { if (i !== seat) { q.red = [4, 13, 22]; q.drawnRed = true; } }); G.uraRed = [true];
    const same = a === base();
    G.players.forEach((q, i) => { [q.red, q.drawnRed] = keep[i]; }); G.uraRed = ura;
    const at = p.hand.map((k, i) => i).filter(i => i !== p.hand.lastIndexOf(p.drawn));
    p.hand[at[0]] = p.hand[at[1]] = 13; p.red = [13]; p.drawnRed = false;
    NET.pushStates();
    return same;
  });
  assert(red, 'ほかの人の赤ドラが届いている');
  await until('参加者に赤', () => guest.evaluate(() => document.querySelectorAll('#hand .red5').length === 1 && G.players.slice(1).every(p => !p.red.length)));
  const discs = () => guest.evaluate(() => G.players[0].disc.length);
  const before = await discs();
  await until('参加者の打牌', async () => {
    const tile = guest.locator('#hand .tile.red5');
    const box = await tile.count() ? await tile.first().boundingBox() : null;   // 切れた後は待たない（次の番が来てしまう）
    if (box) {                                   // 牌を押して上へフリック
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await guest.mouse.move(x, y);
      await guest.mouse.down();
      await guest.mouse.move(x, y - 40, { steps: 4 });
      await guest.mouse.move(x, y - 120, { steps: 4 });
      await guest.mouse.up();
    }
    return await discs() > before;
  });
  assert.deepEqual(await guest.evaluate(() => { const p = G.players[0], d = p.disc.at(-1) || {}; return [d.k, d.red, p.red.length, p.hand.includes(13)]; }), [13, true, 0, true]);
  step('LAN 対戦で参加者が打牌（赤を選んで切る）');

  // ルール説明はホストの卓の決まり。途中で変えても届き、古いホストなら出さない
  const rule = old => guest.evaluate(old => {
    if (old) CLIENT.table = null;
    document.getElementById('menuRule').click();
    const s = document.getElementById('ruleOverlay').innerText; MENU.close();
    return [/赤ドラ: あり/.test(s), /赤ドラ: なし/.test(s), /表示できません/.test(s)];
  }, old);
  await until('切った後は案内が消える', async () => !/あなたの番/.test(await guest.innerText('#msg')));
  assert.deepEqual(await rule(), [true, false, false]);
  await host.evaluate(() => { RULES.aka = false; NET.pushStates(); });
  await until('変えた決まり', () => guest.evaluate(() => CLIENT.table && CLIENT.table.rules.aka === false));
  assert.deepEqual(await rule(), [false, true, false]);
  await host.evaluate(() => { RULES.aka = true; });
  assert.deepEqual(await rule(true), [false, false, true]);
  await guest.evaluate(() => { UI.autoPlay = true; if (AUTO.call) AUTO.call(); else if (AUTO.turn) AUTO.turn(); });
  const mine = await guest.evaluate(() => G.players[0].cut.length + G.kyoku * 100 + G.honba * 1000);
  await until('参加者の CPU 自動が続く', () => guest.evaluate(m => {
    const b = document.getElementById('ovBtn'); if (b && !document.getElementById('overlay').classList.contains('hidden')) b.click();
    return G.players[0].cut.length + G.kyoku * 100 + G.honba * 1000 >= m + 2;
  }, mine));
  step('参加者の CPU 自動');

  // ホストだけに向けた案内（鳴けるか・役がないか）は参加者へ流さない
  assert.deepEqual(await host.evaluate(() => {
    const got = [];
    setMsg('役がないため'); got.push(buildStateFor(1).msg);
    setMsgTile('誰かの ', 32, ' に鳴きますか?'); got.push(buildStateFor(1).msg);
    setAutoPlay(true); got.push(buildStateFor(1).msg);
    setMsgTemp('CPU壱 ポン'); got.push(buildStateFor(1).msg);
    return got;
  }), ['', '', '', 'CPU壱 ポン']);
  step('ホストの手の内は参加者に届かない');

  // 参加者の「鳴きなし」: ポンの問いには画面に出さずに見送りを返し、ロンは聞く
  await guest.evaluate(() => { UI.autoPlay = false; UI.noCall = true; });
  const ask = opts => host.evaluate(opts => Promise.race([
    NET.askCall(SEATS.indexOf('remote'), { opts, kind: 5, from: 0, chis: [], chankan: false }),
    new Promise(r => setTimeout(r, 1500, '聞いている')),
  ]), opts);
  assert.deepEqual(await ask(['ポン']), { type: 'pass' });   // null は「答えられなかった」
  assert.equal(await ask(['ロン', 'ポン']), '聞いている');
  await guest.evaluate(() => { if (AUTO.call) AUTO.call(); });
  step('参加者の鳴きなし');

  // 代打: 卓は届き続け、押せば席に戻る。読み直しても同じ席へ戻る
  const who = () => host.evaluate(() => { const s = SEATS.indexOf('remote'); return [s, s > 0 ? G.players[s].name : '']; });
  const was = await who();
  await host.evaluate(s => { for (const e of NET.pend.values()) clearTimeout(e.timer); NET.pend.clear(); NET.onTimeout(s); }, was[0]);
  await until('席に戻るボタン', () => guest.evaluate(() => !!document.getElementById('backBtn')));
  assert.equal((await who())[0], -1);
  await host.evaluate(() => { G.players[0].score += 100; NET.pushStates(); });
  await until('代打中も卓が届く', async () => guest.evaluate(s => CLIENT.lastState.players[0].score === s, await host.evaluate(() => G.players[0].score)));
  await guest.click('#backBtn');
  await until('席に戻る', async () => JSON.stringify(await who()) === JSON.stringify(was));
  await until('ボタンが消える', () => guest.evaluate(() => !document.getElementById('backBtn')));
  await guest.reload();
  await until('読み直して戻る', async () => JSON.stringify(await who()) === JSON.stringify(was) &&
    await guest.evaluate(() => CLIENT.active && G.players.length === 4 && document.getElementById('startScreen').classList.contains('hidden')
      && document.getElementById('lobbyOverlay').classList.contains('hidden')));
  await guest.evaluate(() => NET.ws.close());               // 黙って切れた・つなぎ直し
  await until('つなぎ直す', async () => JSON.stringify(await who()) === JSON.stringify(was) && await guest.evaluate(() => CLIENT.active && !!NET.ws && NET.ws.readyState === 1));
  assert.equal(await host.evaluate(() => NET.clients.size), 1);
  step('代打から戻る・読み直し・つなぎ直し');

  await host.evaluate(() => SND.voice('リーチ', 0));
  await until('読み上げ', () => log.includes('APP /app/say {t=リーチ'));
  await until('メニュー', async () => await back(host) === 'menu');
  await host.click('#menuTitle');
  await until('参加者へ知らせ', async () => /部屋を閉じました|接続が切れました/.test(await guest.innerText('#noticeText')));
  await until('部屋が閉じる', () => log.trim().split('\n').filter(l => l.startsWith('ROOM')).pop().includes('open=false'));
  await until('画面を消してよい', () => log.trim().split('\n').filter(l => l.includes('awake')).pop().includes('on=0'));
  step('部屋を閉じる');

  await host.evaluate(() => { UI.autoPlay = false; });
  await host.click('#startBtn');
  await until('保存', () => host.evaluate(() => !!localStorage.getItem('mahjongSave_v1')));
  await host.reload();
  assert(await host.isVisible('#resumeBtn'));
  step('中断した対局が残る');

  const sizes = [['tall', 393, 830], ['wide', 830, 370], ['fold', 750, 800]];
  const shots = async name => {
    if (!out) return;
    for (const [n, width, height] of sizes) {
      await host.setViewportSize({ width, height });
      await host.waitForTimeout(400);
      await shot(host, name + '-' + n);
    }
  };
  await shots('title');
  await host.click('#resumeBtn');
  await host.waitForTimeout(1200);
  await shots('game');
  assert.deepEqual(errors, []);
  step('画面の誤りなし');
  await b.close();
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
