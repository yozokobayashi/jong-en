// index.html のルールを画面なしで確かめる。役・点数の決まった例と、CPU 4 人の対局を通した検算。
//   node android/tools/rules-test.js [対局数=40]
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
const src = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const ctx = {
  console, Date, clearTimeout() {}, clearInterval() {}, setInterval() {},
  setTimeout(f) { setImmediate(f); return 0; },
};
vm.createContext(ctx);
vm.runInContext(src + `
;render=()=>{};setMsg=()=>{};setMsgTemp=()=>{};
showWinOverlay=async()=>{};showRyuukyokuOverlay=async(t,tr,n)=>{API.nagashi=n;};showAbortiveOverlay=async()=>{};
var API={G,RULES,UI,SAVE,evaluateWin,basePoints,limitName,newGame,playHand,handleRyuukyoku,advanceRound,ranking,
  isFuriten,furitenReason,notePassed,canRonOn,isTenpai,setSeats:s=>{SEATS=s;},setLen:n=>{GAME_LENGTH=n;}};`, ctx);
const A = ctx.API, G = A.G;
const ok = m => console.log('ok  ' + m);

// 牌の書き方: m=萬 p=筒 s=索 z=字(1東2南3西4北5白6發7中)
const T = s => [...s.matchAll(/(\d+)([mpsz])/g)].flatMap(([, d, k]) => [...d].map(c => 'mpsz'.indexOf(k) * 9 + +c - 1));
const M = (type, s) => { const t = T(s); return { type, tiles: t, base: t[0] }; };
const ev = (hand, win, melds = [], c = {}) => A.evaluateWin(T(hand), melds, T(win)[0],
  Object.assign({ seatWind: 28, roundWind: 27, doraInds: [30], uraInds: [30] }, c));
const names = r => r.yaku.map(y => y.n).sort().join(',');

{
  let r = ev('23m456p789s234s55p', '4m', [], { riichi: true });
  assert.deepEqual([names(r), r.han, r.fu], ['平和,立直', 2, 30]);
  // 鳴いた順子は待ちの符に入らない: 両面ロン・役牌ポンで 20+4=24 → 30 符、9 萬暗刻を足しても 20+4+8=32 → 40 符
  r = ev('78p999m11s', '9p', [M('pon', '777z'), M('chi', '789p')]);
  assert.equal(r.fuD.some(f => /待ち/.test(f.n)), false);
  r = ev('5m', '5m', [M('minkan', '1111p'), M('minkan', '2222s'), M('kakan', '7777m'), M('ankan', '6666z')]);
  assert.deepEqual([names(r), r.han], ['四槓子', 13]);
  r = ev('555666777z1119m', '9m', [], { tsumo: true });
  assert.deepEqual([names(r), r.times], ['四暗刻,大三元', 2]);
  assert.equal(A.basePoints(r.han, r.fu, r.yakuman, r.times), 16000);
  assert.equal(A.limitName(r.han, r.fu, r.yakuman, r.times), '2倍役満');
  r = ev('1122334455667z', '7z');
  assert.deepEqual([names(r), r.times], ['字一色', 1]);          // 七対子・混老頭は倍数に数えない
  r = ev('1122334455667z', '7z', [], { tsumo: true, tenhou: true });
  assert.deepEqual([names(r), r.times], ['天和,字一色', 2]);
  A.RULES.yakumanSum = false;
  r = ev('555666777z1119m', '9m', [], { tsumo: true });
  assert.deepEqual([r.times, A.basePoints(r.han, r.fu, r.yakuman, r.times)], [1, 8000]);
  A.RULES.yakumanSum = true;
  ok('役と符');
  assert.equal(A.limitName(4, 30, false), '');
  A.RULES.kiriage = true;
  assert.deepEqual([A.basePoints(4, 30), A.limitName(4, 30, false), A.limitName(3, 60, false), A.limitName(3, 50, false)], [2000, '満貫', '満貫', '']);
  A.RULES.kiriage = false;
  ok('切り上げ満貫の表示');
}

const table = () => {
  A.setSeats(['cpu', 'cpu', 'cpu', 'cpu']);
  A.newGame();
  G.dealer = 0; G.kyoku = 1; G.honba = 0; G.sticks = 0; G.wall = [0, 0]; G.doraInds = [30]; G.uraInds = [30]; G.kanCount = 0;
  for (const p of G.players) { p.hand = T('147m258p369s1234z'); p.cut = []; p.disc = []; p.melds = []; }
  return G.players;
};
const discard = (p, s) => { for (const k of T(s)) { p.cut.push(k); p.disc.push({ k }); } };
(async () => {
  {
    const p = table();
    p[1].hand = T('23m456p789s234s55p');
    discard(p[1], '4m');
    p[1].disc.pop();                              // 切った 4 萬を鳴かれた
    assert.equal(A.furitenReason(p[1]), '捨て牌');
    assert.equal(A.canRonOn(p[1], T('1m')[0], false), null);
    p[1].cut = [];
    assert.equal(A.isFuriten(p[1]), false);
    A.notePassed(0, T('1m')[0]);
    assert(A.isFuriten(p[1]) && !p[1].riichiFuriten);
    p[1].riichi = true; A.notePassed(0, T('1m')[0]);
    assert(p[1].riichiFuriten);
    ok('フリテン（鳴かれた牌・見送り）');
    const old = { kyoku: 1, honba: 0, sticks: 0, dealer: 0, wall: [], deadWall: [], doraInds: [], uraInds: [], kanCount: 0,
      players: p.map(q => ({ seat: q.seat, hand: [], disc: [{ k: 0 }], melds: [] })) };
    old.players[2].melds = [{ type: 'pon', base: 4, tiles: [4, 4, 4], from: 1 }, { type: 'chi', base: 5, tiles: [5, 6, 7], from: 1 }];
    A.SAVE.restore(old);
    assert.deepEqual([...G.players[1].cut], [0, 4, -1]);
    assert.deepEqual([...G.players[0].cut], [0]);
    ok('0.1.0 の中断データ');
  }
  {
    assert(!A.isTenpai(T('1111m234p567p789s'), 0) && A.isTenpai(T('1112m234p567p789s'), 0));
    const p = table();
    discard(p[2], '19m19p7z'); discard(p[0], '5m'); discard(p[1], '19m'); p[1].disc.pop(); discard(p[3], '2m');
    G.honba = 1;
    await A.handleRyuukyoku();
    assert.deepEqual([...A.nagashi], [2]);
    assert.deepEqual(G.players.map(q => q.score), [20900, 22900, 33300, 22900]);
    ok('流し満貫と聴牌の判定');
  }
  {
    const end = (scores, keep, abort) => {
      table(); A.setLen(4); G.kyoku = 4; G.dealer = 3; G.over = false; G.lastWasDraw = false;
      G.players.forEach((q, i) => { q.score = scores[i]; });
      A.advanceRound(keep, abort);
      return G.over;
    };
    assert.equal(end([24000, 24000, 24000, 28000], true), true);
    assert.equal(end([24000, 24000, 24000, 28000], true, true), false);
    assert.equal(end([28000, 24000, 24000, 24000], true), false);
    assert.equal(end([26000, 24000, 24000, 26000], true), false);   // 同点なら起家に近い席が上
    assert.equal(end([24000, 24000, 24000, 28000], false), true);
    A.RULES.agariyame = false;
    assert.equal(end([24000, 24000, 24000, 28000], true), false);
    A.RULES.agariyame = true;
    ok('終局の条件と順位');
  }

  // CPU 4 人で通す。毎手番、牌が各種 4 枚・点棒の合計が 10 万点であること
  const games = +process.argv[2] || 40;
  let turns = 0, hands = 0, fail = null;
  const st = { win: 0, tsumo: 0, draw: 0, abort: 0, riichi: 0, open: 0, pt: 0 };
  A.SAVE.write = turn => {
    turns++;
    const c = new Array(34).fill(0), add = k => c[k]++;
    G.wall.forEach(add); G.deadWall.slice(G.kanCount - (turn.rinshanNext ? 1 : 0)).forEach(add);
    for (const p of G.players) { p.hand.forEach(add); p.disc.forEach(d => add(d.k)); p.melds.forEach(m => m.tiles.forEach(add)); }
    const pts = G.players.reduce((a, p) => a + p.score, 0) + G.sticks * 1000;
    if (c.some(n => n !== 4) || pts !== 100000 || G.deadWall.length - G.kanCount + (turn.rinshanNext ? 1 : 0) !== 14)
      fail = fail || { c: c.join(''), pts, dead: G.deadWall.length, kan: G.kanCount };
  };
  for (let g = 0; g < games; g++) {
    A.setSeats(['cpu', 'cpu', 'cpu', 'cpu']);
    A.UI.cpuLevel = A.UI.autoLevel = ['easy', 'normal', 'hard'][g % 3];
    A.setLen(g % 2 ? 8 : 4);
    A.newGame();
    while (!G.over) {
      G.lastWasDraw = false;
      const before = G.players.map(p => p.score);
      await A.playHand();
      hands++;
      const d = G.players.map((p, i) => p.score - before[i]);
      st.riichi += G.players.filter(p => p.riichi).length;
      st.open += G.players.filter(p => p.melds.some(m => m.type !== 'ankan')).length;
      if (G.lastWasDraw) st.draw++; else { st.win++; st.pt += Math.max(...d); if (d.filter(x => x < 0).length >= 3) st.tsumo++; }
      assert(!fail, JSON.stringify(fail));
      assert(hands < games * 60, '終わらない');
    }
  }
  const pc = (a, b) => (100 * a / b).toFixed(1) + '%';
  ok(`CPU の対局 ${games} 回・${hands} 局・${turns} 手番（流局 ${pc(st.draw, hands)}・リーチ率 ${pc(st.riichi, hands * 4)}・副露率 ${pc(st.open, hands * 4)}・平均和了 ${Math.round(st.pt / st.win)} 点）`);
})().catch(e => { console.error(e); process.exit(1); });
