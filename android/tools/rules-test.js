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
  kindOf,redsOf,akaOf,takeTile,withRed,validateTurnAction,startHand,isFuriten,furitenReason,notePassed,canRonOn,isTenpai,resolveCalls,PREFS,waitsOf,chiOptions,cpuDecide,cpuWantsChi,cpuLevel,bestDiscard,turnOptions,handleWin,setRule:(k,v)=>PREFS.setRule(k,v,true),setSeats:s=>{SEATS=s;},setLen:n=>{GAME_LENGTH=n;}};`, ctx);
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
    // 赤ドラ: 1枚1翻、表・裏ドラと重なる、赤だけでは和了れない、役満では数えない
    const aka = (n, o) => Object.assign({ aka: n }, o);
    r = ev('23m456p789s234s55p', '4m', [], aka(1, { riichi: true }));
    assert.deepEqual([names(r), r.han], ['平和,立直,赤ドラ', 3]);
    r = ev('23m456p789s234s55p', '4m', [], aka(2, { riichi: true, doraInds: [12], uraInds: [12] }));   // 5筒が表・裏ドラ
    assert.equal(r.han, 2 + 2 + 3 + 3);
    assert.equal(ev('23m456p789s55s', '4m', [M('chi', '123p')], aka(2)), null);
    r = ev('1122334455667z', '7z', [], aka(3));
    assert.deepEqual([names(r), r.times], ['字一色', 1]);

    const hand = (q, s, red = '') => { q.hand = T(s).sort((a, b) => a - b); q.red = T(red); };
    const q = { hand: [], red: [], melds: [] };
    for (const [h, red, want, out, left] of [['55p', '5p', undefined, false, 1], ['55p', '5p', true, true, 0], ['55p', '5p', false, false, 1],
      ['5p', '5p', false, true, 0], ['55p', '', true, false, 0], ['5p5s', '5s', true, false, 1]]) {
      hand(q, h, red);
      assert.equal(A.takeTile(q, 13, want), out); assert.equal(q.red.length, left); assert.equal(q.hand.length, T(h).length - 1);
    }

    // 進行を手で組む。acts は手番ごとの行動、calls は打牌ごとの他家の反応
    const play = async (setup, acts, calls = [], rob = null) => {
      A.setSeats(['cpu', 'cpu', 'cpu', 'cpu']); A.setLen(8); A.RULES.aka = true; A.newGame(); G.dealer = 0;
      const org = ['startHand', 'getTurnAction', 'resolveCalls', 'resolveChankan', 'showWinOverlay'].map(n => [n, ctx[n]]);
      const out = { wins: [] };
      const used = A.startHand;
      ctx.startHand = () => {
        used();
        for (const x of G.players) { x.hand = []; x.red = []; }
        G.deadWall = Array(14).fill(33); G.doraInds = [27]; G.uraInds = [27]; G.doraRed = [false]; G.uraRed = [false];
        setup(G.players);
      };
      const stop = new Error('stop');
      ctx.getTurnAction = async (x, drawn) => {
        if (!acts.length) throw stop;
        const a = acts.shift();
        return a.type === 'discard' && a.k === undefined ? Object.assign({ k: drawn }, a) : a;
      };
      ctx.resolveCalls = async () => calls.shift() || null;
      ctx.resolveChankan = async () => rob;
      ctx.showWinOverlay = async (x, from, k, tsumo, res, total, tr, d) => { out.wins.push({ names: res.yaku.map(y => y.n + y.h).join(','), winRed: d.winRed }); };
      try { await A.playHand(); } catch (e) { if (e !== stop) throw e; }
      for (const [n, f] of org) ctx[n] = f;
      for (const x of G.players) for (const k of x.red) assert(x.hand.includes(k));
      return out;
    };
    const P = G.players, last = s => G.players[s].disc.at(-1);
    // リーチ後は、手に普通の5があっても引いた赤がそのまま出る
    await play(p => { hand(p[0], '123456m789p1155s'); p[0].riichi = true; G.wall = [36, 0, 0, 0]; }, [{ type: 'discard' }]);
    assert.deepEqual([last(0).k, last(0).red, last(0).tsumogiri, G.players[0].red.length], [22, true, true, 0]);
    // 手の赤を切ればツモ切りではない。指定が無ければ普通の5
    await play(p => { hand(p[0], '123456m789p115s2z', '5s'); G.wall = [22, 0, 0, 0]; }, [{ type: 'discard', k: 22, red: true }]);
    assert.deepEqual([last(0).red, last(0).tsumogiri], [true, false]);
    await play(p => { hand(p[0], '123456m789p115s2z', '5s'); G.wall = [22, 0, 0, 0]; }, [{ type: 'discard', k: 22 }]);
    assert.deepEqual([last(0).red, last(0).tsumogiri, [...G.players[0].red]], [false, true, [22]]);
    // 暗槓・明槓・加槓・ポン・チー
    await play(p => { hand(p[0], '123m555p1122345z', '5p'); G.wall = [13, 0, 0, 0]; }, [{ type: 'ankan', k: 13 }]);
    assert.deepEqual([G.players[0].melds[0].red, G.players[0].red.length, A.akaOf(G.players[0])], [true, 0, 1]);
    await play(p => { hand(p[0], '123m5p11223344z', '5p'); hand(p[1], '555p'); G.wall = [0, 0, 0, 0]; }, [{ type: 'discard', k: 13 }], [{ type: 'minkan', seat: 1 }]);
    assert.deepEqual([G.players[1].melds[0].red, G.players[0].disc.length], [true, 0]);
    await play(p => { hand(p[0], '5p'); hand(p[1], '55p1z', '5p'); G.wall = [0, 13, 13, 0, 13]; },
      [{ type: 'discard', k: 13 }, { type: 'discard', k: 27 }], [{ type: 'pon', seat: 1 }]);
    assert.deepEqual([G.players[1].melds[0].red, G.players[1].red.length], [true, 0]);
    await play(p => { hand(p[0], '9m'); hand(p[1], '46p', ''); G.wall = [35, 0, 0]; }, [{ type: 'discard', k: 13 }], [{ type: 'chi', seat: 1, tiles: [12, 14] }]);
    assert.deepEqual([G.players[1].melds[0].red, [...G.players[1].melds[0].tiles]], [true, [12, 13, 14]]);
    await play(p => { hand(p[0], '123m11223344z'); p[0].melds = [Object.assign(M('pon', '555p'), { from: 1 })]; G.wall = [35, 0, 0]; }, [{ type: 'kakan', k: 13 }]);
    assert.deepEqual([G.players[0].melds[0].type, G.players[0].melds[0].red], ['kakan', true]);
    // 赤でロン・ツモ・搶槓
    const ten = '46p234m234678s88s';
    let w = await play(p => { hand(p[0], '5p'); p[0].red = [13]; hand(p[1], ten); G.wall = [0, 0, 0]; }, [{ type: 'discard', k: 13 }], [{ type: 'ron', seat: 1 }]);
    assert.deepEqual(w.wins, [{ names: '断幺九1,赤ドラ1', winRed: true }]);
    w = await play(p => { hand(p[0], ten); p[0].disc = [{ k: 0 }]; G.wall = [13, 0, 0]; }, [{ type: 'tsumo' }]);
    assert.deepEqual([w.wins[0].winRed, /赤/.test(w.wins[0].names)], [false, false]);
    w = await play(p => { hand(p[0], '123m11223344z'); p[0].melds = [Object.assign(M('pon', '555p'), { from: 1 })]; hand(p[1], ten); G.wall = [35, 0, 0]; },
      [{ type: 'kakan', k: 13 }], [], { type: 'ron', seat: 1 });
    assert(/搶槓/.test(w.wins[0].names) && /赤ドラ1/.test(w.wins[0].names) && w.wins[0].winRed);
    // 参加者の打牌: リーチ宣言でも赤の指定が残る。本当に持っているかは takeTile が見る
    const opt = { riichiKinds: [13], ankanK: [], kakanK: [] }, me = { hand: [13, 13] };
    assert.equal(A.validateTurnAction(me, opt, { type: 'discard', k: 13, riichi: true, red: true }, 0).red, true);
    assert.equal(A.validateTurnAction(me, opt, { type: 'discard', k: 13 }, 0).red, false);
    ok('赤ドラ（点数・打牌・鳴き・槓・和了）');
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
      table(); A.setLen(4); G.kyoku = 4; G.dealer = 3; G.honba = 2; G.over = false; G.lastWasDraw = false;
      G.players.forEach((q, i) => { q.score = scores[i]; });
      A.advanceRound(keep, abort);
      if (G.over) assert.deepEqual([G.kyoku, G.dealer, G.honba], [4, 3, 2]);   // 終局したら、最後に打った局のまま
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
  {
    // 鳴きなし: ポンは聞かずに見送り（CPU 自動でも）、見送りのフリテンは今までどおり。ロンは残る
    const go = async (noCall, autoPlay, hand, tile) => {
      const p = table();
      A.setSeats(['local', 'cpu', 'cpu', 'cpu']); A.UI.noCall = noCall; A.UI.autoPlay = autoPlay;
      p[0].hand = T(hand); p[0].ai = null; G.wall = Array(20).fill(0);
      const k = T(tile)[0], c = await A.resolveCalls(1, k, false);
      if (!c || c.type !== 'ron') A.notePassed(1, k);
      return [c && c.type, p[0].tempFuriten];
    };
    assert.deepEqual(await go(false, true, '147m258p369s7712z', '7z'), ['pon', false]);
    assert.deepEqual(await go(true, true, '147m258p369s7712z', '7z'), [null, false]);
    assert.deepEqual(await go(true, false, '147m258p369s7712z', '7z'), [null, false]);   // 画面に触らずに返る（ここには document が無い）
    assert.deepEqual(await go(true, false, '123m456p11199s99m', '9s'), [null, true]);    // 役なしの和了形を見送った
    assert.deepEqual(await go(true, true, '234m456p678s5588p', '8p'), ['ron', false]);
    A.UI.noCall = A.UI.autoPlay = false;
    ok('鳴きなし');
  }

  // 0.6.2 の総点検で直したもの
  {
    const P = (hand, melds = [], ai = { yaku: 'normal', risk: 'normal', whim: 0 }) => {
      A.newGame(); A.startHand(); G.dealer = 0; G.doraInds = [30]; G.doraRed = [false];
      return Object.assign(G.players[1], { hand: T(hand), red: [], melds, ai });
    };
    A.PREFS.rules = Object.assign({}, A.RULES);
    // ルールは局の途中で変わらない
    let p = P('23467m678p55s', [M('pon', '222s')]);
    const was = A.RULES.kuitan; A.setRule('kuitan', false);
    assert(A.canRonOn(p, T('5m')[0], false));
    await A.handleWin(1, 0, T('5m')[0], false, false, false, false, false, false);
    assert.equal(A.RULES.kuitan, was); A.startHand(); assert.equal(A.RULES.kuitan, false);
    A.setRule('kuitan', was); A.startHand();
    // 暗槓で使い切った牌だけを待つ形は聴牌でない
    assert.deepEqual(A.waitsOf(T('12m456p789s55z'), [M('ankan', '3333m')]), []);
    assert(!A.isTenpai(T('12m456p789s55z'), [M('ankan', '3333m')]) && A.isTenpai(T('12m456p789s55z'), [M('ankan', '4444m')]));
    // 役の無い聴牌へはチーしない。役があればする
    p = P('112m24666699p789s'); assert.equal(A.cpuWantsChi(p, T('3p')[0], 0), null);
    p = P('234m24p67855s', [M('pon', '222s')]); assert(A.cpuWantsChi(p, T('3p')[0], 0));
    A.RULES.kuitan = false; assert.equal(A.cpuWantsChi(p, T('3p')[0], 0), null); A.RULES.kuitan = was;
    // 手を崩す槓はしない
    const act = (q, d) => A.cpuDecide(q, T(d)[0], false, false).type;
    assert.equal(act(P('22224m88p5s', [M('pon', '555z'), M('chi', '789s')]), '5s'), 'discard');
    assert.equal(act(P('24p678s', [M('pon', '777s'), M('pon', '555z'), M('chi', '123m')]), '6s'), 'discard');
    assert.equal(act(P('2222m456p8899s', [M('pon', '555z')].slice(0, 0)), '2m'), 'ankan');
    // 軽率はリーチに降りない。ふつうは降りる
    const cut = risk => { const q = P('147m456p258s12347z', [], { yaku: 'normal', risk, whim: 0 }); G.players[2].riichi = true; G.players[2].cut = T('5p'); G.players[2].disc = [{ k: T('5p')[0] }]; return A.bestDiscard(q).k; };
    assert.equal(cut('normal'), T('5p')[0]); assert.notEqual(cut('bold'), T('5p')[0]);
    // 喰い替えで切る牌が無くなるチーは選べない
    p = P('3455m', [M('pon', '555z'), M('pon', '666z'), M('pon', '777z')]);
    assert.deepEqual(A.chiOptions(p, T('2m')[0]), []);
    // 代打の強さは標準
    A.UI.cpuLevel = 'hard'; assert.equal(A.cpuLevel(1), 'hard'); G.players[1].sub = true; assert.equal(A.cpuLevel(1), 'normal'); A.UI.cpuLevel = 'normal';
    ok('ルールの切り替え・使い切った待ち・CPU の鳴きと槓');
  }

  // CPU 4 人で通す。毎手番、牌が各種 4 枚・点棒の合計が 10 万点であること
  const games = +process.argv[2] || 40;
  let turns = 0, hands = 0, fail = null;
  const st = { win: 0, tsumo: 0, draw: 0, abort: 0, riichi: 0, open: 0, pt: 0 };
  A.SAVE.write = turn => {
    if (turn.next) return;                 // 和了・流局を精算した後の保存。和了牌が河と手の両方にある
    turns++;
    const c = new Array(34).fill(0), add = k => c[k]++;
    let red = [0, 0, 0];
    const raw = k => { add(A.kindOf(k)); if (k > 33) red[k - 34]++; }, mark = k => red[[4, 13, 22].indexOf(k)]++;
    G.wall.forEach(raw); G.deadWall.slice(G.kanCount - (turn.rinshanNext ? 1 : 0)).forEach(raw);
    for (const p of G.players) { p.hand.forEach(add); p.disc.forEach(d => add(d.k)); p.melds.forEach(m => m.tiles.forEach(add));
      p.red.forEach(mark); p.disc.forEach(d => d.red && mark(d.k)); p.melds.forEach(m => m.red && mark(m.tiles.find(k => [4, 13, 22].includes(k))));
      if (p.red.some(k => !p.hand.includes(k))) red = ['手に無い赤']; }
    const pts = G.players.reduce((a, p) => a + p.score, 0) + G.sticks * 1000;
    if (red.join() !== (A.RULES.aka ? '1,1,1' : '0,0,0') || c.some(n => n !== 4) || pts !== 100000 || G.deadWall.length - G.kanCount + (turn.rinshanNext ? 1 : 0) !== 14)
      fail = fail || { red, c: c.join(''), pts, dead: G.deadWall.length, kan: G.kanCount };
  };
  for (let g = 0; g < games; g++) {
    A.setSeats(['cpu', 'cpu', 'cpu', 'cpu']);
    A.UI.cpuLevel = A.UI.autoLevel = ['easy', 'normal', 'hard'][g % 3];
    A.setLen(g % 2 ? 8 : 4);
    A.RULES.aka = g % 4 !== 3;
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
