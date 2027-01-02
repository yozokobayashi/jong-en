/* 雀縁 WAN 対戦の中継。部屋 1 つ = Durable Object 1 つ。
   通信を渡すだけで、中身は見ず、書き残さない（console.log もしない）。設計は android/docs/WAN.md。
   休止（hibernation）できることが無料枠の前提なので、setTimeout / setInterval / ws.accept() を部屋で使わない。 */
import { DurableObject } from 'cloudflare:workers';

const V = 1;                      // 通信の約束の番号。項目を足すだけなら上げない
const MAX_CONN = 10, PER_IP = 6, MAX_IN = 3, WORDS = 6, MAX_INFO = 60, MAX_MSG = 60000;
const num = (v, d) => (Number(v) > 0 ? Number(v) : d);
const limits = env => ({
  away: num(env.AWAY_MS, 180e3),     // ホストが戻るのを待つ
  lobby: num(env.LOBBY_MS, 1800e3),  // 始まらない部屋
  life: num(env.LIFE_MS, 6 * 3600e3),
  stale: num(env.STALE_MS, 150e3),   // ホストから何も届かない（画面が裏に回るとタイマーが間引かれるので長め）
  board: num(env.BOARD_MS, 600e3),
});

/* 断る理由は WebSocket で渡す（握手を 4xx で断ると、ページには理由が届かない） */
function refuse(code) {
  const [a, b] = Object.values(new WebSocketPair());
  b.accept();
  b.send(JSON.stringify({ t: 'reject', code }));
  b.close(1000, code);
  return new Response(null, { status: 101, webSocket: a });
}
function ipKey(req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (!ip.includes(':')) return ip;
  const [h, t = ''] = ip.split('::'), a = h ? h.split(':') : [], b = t ? t.split(':') : [];
  const g = [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b].slice(0, 4);
  g[3] = (parseInt(g[3], 16) >> 8 || 0).toString(16);          // IPv6 は /56。1 つの家に配られる範囲をまとめて数える
  return g.join(':');
}
const allowed = async (limiter, key) => !limiter || (await limiter.limit({ key })).success;
const newRoom = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origins = String(env.ORIGINS || '').split(',').filter(Boolean);
    const origin = req.headers.get('Origin') || '';
    const ws = (req.headers.get('Upgrade') || '').toLowerCase() === 'websocket';
    const ip = ipKey(req);
    try {
      if (url.pathname === '/board' && req.method === 'GET') {
        if (!origins.includes(origin)) return new Response(null, { status: 403 });
        const head = { 'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store' };
        if (env.BOARD_OFF === '1') return Response.json({ off: true, rooms: [] }, { headers: head });
        if (!await allowed(env.RL_BOARD, ip)) return Response.json({ code: 'busy' }, { status: 429, headers: head });
        return Response.json({ rooms: await env.BOARD.getByName('board').list() }, { headers: head });
      }
      if (!ws) return new Response(null, { status: 404 });
      if (!origins.includes(origin)) return refuse('origin');
      if (Number(url.searchParams.get('v')) !== V) return refuse('version');
      const go = (room, kind) => env.ROOM.get(env.ROOM.idFromName(room), { locationHint: 'apac' })
        .fetch(`https://room/${kind}`, { headers: { Upgrade: 'websocket', 'X-Room': room, 'X-IP': ip } });
      if (url.pathname === '/new') {
        if (!await allowed(env.RL_NEW, ip)) return refuse('busy');
        for (let i = 0; i < 5; i++) {
          const r = await go(newRoom(), 'new');
          if (r.status !== 409) return r;
        }
        return refuse('full');
      }
      const m = /^\/r\/(\d{6})$/.exec(url.pathname);
      if (!m) return new Response(null, { status: 404 });
      if (!await allowed(env.RL_JOIN, ip)) return refuse('busy');
      const key = url.searchParams.get('host');              // ホストが戻るとき。席や締め出しより先に、握手の時点で鍵を見る
      const r = await go(m[1], key ? 'host?' + new URLSearchParams({ key, rid: url.searchParams.get('rid') || '' }) : 'join');
      if (r.status === 101) return r;
      return refuse({ 404: 'none', 403: 'kicked', 503: 'crowded' }[r.status] || 'error');
    } catch (e) {
      return ws ? refuse('limit') : new Response(null, { status: 503 });   // 無料枠を使い切ったときもここへ来る
    }
  },
};

/* 接続ごとの覚え書き（attachment。休止しても残る）
   role: host=進行役 / new=まだ名乗っていない / wait=入室の返事待ち / in=入室済み
   生の IP を持つのはホストの接続だけ（掲示板の件数を数えるため）。参加者は部屋ごとの塩でハッシュしたもの */
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.L = limits(env);
    this.rate = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"hb"}'));
    ctx.blockConcurrencyWhile(async () => { this.room = await ctx.storage.get('room') || null; });   // 読むだけ。無い番号では何も書かない
  }
  socks() { return this.ctx.getWebSockets().filter(w => w.readyState === 1).map(w => [w, w.deserializeAttachment() || {}]); }
  host() { return this.socks().find(([, a]) => a.role === 'host') || null; }
  async save() { if (this.room) await this.ctx.storage.put('room', this.room); }
  send(w, o) { try { w.send(typeof o === 'string' ? o : JSON.stringify(o)); } catch (e) { /* 閉じかけ */ } }
  drop(w, code) { this.send(w, { t: 'reject', code }); w.serializeAttachment({ role: 'gone' }); try { w.close(1000, code); } catch (e) { /* 済み */ } }
  async hash(ip) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(this.room.rid + ip));
    return [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /* 期限。アラームが失敗しても、次に誰かが触ったときに終わる */
  due() {
    const r = this.room, now = Date.now();
    if (r.away && now >= r.away) return 'away';
    return !r.started && now >= r.idle + this.L.lobby || now >= r.born + this.L.life ? 'old' : '';
  }

  async fetch(req) {
    const url = new URL(req.url), kind = url.pathname.slice(1), ip = req.headers.get('X-IP'), now = Date.now();
    if (this.room && this.due()) await this.end(this.due());
    if (kind === 'new') {
      if (this.room) return new Response(null, { status: 409 });
      this.room = { no: req.headers.get('X-Room'), rid: hex(8), key: hex(16), born: now, idle: now, started: false, infos: 0, away: 0, alarm: 0, bans: [], info: null };
      const [a, b] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(b);
      b.serializeAttachment({ role: 'host', at: now, ip });
      await this.plan();
      this.send(b, { t: 'hosted', v: V, room: this.room.no, rid: this.room.rid, key: this.room.key, here: [] });
      return new Response(null, { status: 101, webSocket: a });
    }
    if (!this.room) return new Response(null, { status: 404 });
    if (kind === 'host') {
      if (url.searchParams.get('key') !== this.room.key || url.searchParams.get('rid') !== this.room.rid) return new Response(null, { status: 404 });
      return this.hostBack(ip);
    }
    const who = await this.hash(ip);
    if (!this.room) return new Response(null, { status: 404 });
    if (this.room.bans.includes(who)) return new Response(null, { status: 403 });
    let all = this.socks();
    for (const [w, a] of all) if (a.role === 'new' && now - a.at > 15e3) this.drop(w, 'slow');   // つないだだけの人に席を塞がせない
    all = this.socks().filter(([, a]) => a.role !== 'host' && a.role !== 'gone');
    if (all.length >= MAX_CONN || all.filter(([, a]) => a.who === who).length >= PER_IP) return new Response(null, { status: 503 });
    const [a, b] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(b);
    b.serializeAttachment({ role: 'new', id: 1 + crypto.getRandomValues(new Uint32Array(1))[0] % 2147483646, at: now, who });
    return new Response(null, { status: 101, webSocket: a });
  }

  /* 期限。書き込みを減らすため、今の予定より早いときだけ置き直す */
  async plan() {
    const r = this.room, t = Math.min(r.away || Infinity, r.started ? Infinity : r.idle + this.L.lobby, r.born + this.L.life);
    if (!r.alarm || t < r.alarm || r.alarm <= Date.now()) { r.alarm = t; await this.ctx.storage.setAlarm(t); }
    await this.save();
  }
  async alarm() {
    const r = this.room;
    if (!r) return;
    const why = this.due();
    if (why) return this.end(why);             // 消せずに例外になれば、アラームがやり直される
    r.alarm = 0;
    await this.check();
    if (this.room && !r.alarm) await this.plan();
  }
  async end(why) {
    const r = this.room;
    if (!r) return;
    this.room = null;
    for (const [w, a] of this.socks()) {
      if (a.role !== 'gone') this.send(w, { t: 'hostgone', why });
      w.serializeAttachment({ role: 'gone' });
      try { w.close(1000, 'end'); } catch (e) { /* 済み */ }
    }
    try {
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
    } catch (e) { this.room = r; throw e; }     // 消し残しを「もう無い部屋」と思わない
    if (r.listed) await this.post(r.no);
  }

  /* ホストがいるか。閉じた知らせが来ないまま消えることもあるので、何かを処理するたびに状態で見る */
  async check() {
    const r = this.room;
    if (!r) return null;
    let h = this.host();
    if (h) {
      const auto = this.ctx.getWebSocketAutoResponseTimestamp(h[0]);
      const seen = Math.max(h[1].at || 0, auto ? auto.getTime() : 0, this.heard || 0);
      if (Date.now() - seen > this.L.stale) { this.drop(h[0], 'silent'); h = null; }
    }
    if (!h && !r.away) {
      r.away = Date.now() + this.L.away;
      for (const [w, a] of this.socks()) if (a.role === 'in' || a.role === 'wait') this.send(w, { t: 'hostaway' });
      await this.plan();
      await this.list();
    }
    return h;
  }
  /* 短い集中（電波が戻ってまとめて届くなど）は許し、続けざまは止める */
  tooFast(w, cap, per) {
    const now = Date.now(), c = this.rate.get(w) || { at: now, n: cap };
    c.n = Math.min(cap, c.n + (now - c.at) / 1000 * per) - 1; c.at = now;
    this.rate.set(w, c);
    return c.n < 0;
  }

  async webSocketMessage(w, text) {
    const a = w.deserializeAttachment() || {};
    if (!this.room || a.role === 'gone') { try { w.close(1000, 'end'); } catch (e) { /* 済み */ } return; }
    const isHost = a.role === 'host';
    if (typeof text !== 'string' || text.length > (isHost ? 262144 : 4096) || (isHost ? this.tooFast(w, 200, 25) : this.tooFast(w, 40, 2))) {
      this.drop(w, 'toomuch');
      const h = await this.check();
      if (h && !isHost && (a.role === 'in' || a.role === 'wait')) this.send(h[0], { t: 'c2h', from: a.id, data: { t: 'bye' } });   // ホストに幽霊の席を残さない
      return;
    }
    let m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (this.due()) return this.end(this.due());
    if (isHost) return this.fromHost(w, a, m);
    const h = await this.check();
    if (m.t === 'join') {
      if (a.role !== 'new') return;                          // 1 つの接続で名乗れるのは 1 回
      if (!this.room) return;
      if (this.room.bans.includes(a.who)) { this.drop(w, 'kicked'); return; }   // 外される前に、もう 1 本つないでいた
      if (m.rid && m.rid !== this.room.rid) { this.drop(w, 'none'); return; }   // 番号が使い回された別の部屋
      const join = { t: 'join', name: String(m.name || '').slice(0, 40), key: typeof m.key === 'string' ? m.key.slice(0, 64) : undefined };
      w.serializeAttachment({ ...a, role: 'wait', join });
      if (h) this.send(h[0], { t: 'c2h', from: a.id, data: join });
      else this.send(w, { t: 'hostaway' });
      return;
    }
    if (a.role !== 'in') return;
    if (m.t === 'peek') { this.send(w, { t: h ? 'hosthere' : 'hostaway' }); return; }
    if (h && (m.t === 'act' || m.t === 'back' || m.t === 'bye')) this.send(h[0], { t: 'c2h', from: a.id, data: m });   // 不在中の返事は捨てる（戻ったホストが問い直す）
  }

  async hostBack(ip) {
    const r = this.room, [client, w] = Object.values(new WebSocketPair());
    for (const [o, b] of this.socks()) if (b.role === 'host') this.drop(o, 'moved');   // ホストの接続は常に 1 本
    this.ctx.acceptWebSocket(w);
    w.serializeAttachment({ role: 'host', at: Date.now(), ip });
    this.heard = Date.now();
    const rest = this.socks().filter(([, b]) => b.role === 'in' || b.role === 'wait');
    this.send(w, { t: 'hosted', v: V, room: r.no, rid: r.rid, key: r.key, back: true, here: rest.filter(([, b]) => b.role === 'in').map(([, b]) => b.id) });
    for (const [o, b] of rest) {
      this.send(o, { t: 'hostback' });
      if (b.role === 'wait') this.send(w, { t: 'c2h', from: b.id, data: b.join });
    }
    if (r.away) { r.away = 0; await this.save(); }
    await this.list();
    return new Response(null, { status: 101, webSocket: client });
  }

  async fromHost(w, a, m) {
    const r = this.room;
    this.heard = Date.now();
    const c = this.rate.get(w);
    c.all = (c.all || 0) + 1;
    if (this.heard - a.at > 30e3) { a.at = this.heard; a.n = (a.n || 0) + c.all; c.all = 0; w.serializeAttachment(a); }   // 休止でメモリが消えても、最後に届いた時刻と通数が残るように
    if (a.n > MAX_MSG) { this.drop(w, 'toomuch'); await this.check(); return; }
    if (m.t === 'end') return this.end('closed');
    if (m.t === 'info') {
      const int = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
      const i = { len: m.len === 8 ? 8 : 4, free: int(m.free, 0, 3, 0), word: int(m.word, 0, WORDS - 1, -1) };
      const retry = i.word >= 0 && i.free > 0 && !m.started && !r.listed;      // 掲示板がいっぱいで断られた後、同じ言葉で選び直した
      if (!retry && JSON.stringify([i, !!m.started]) === JSON.stringify([r.info, r.started]) && !m.again) return;
      if (++r.infos > MAX_INFO) {                            // 書き込みの枠（全体で 1 日 10 万行）を 1 部屋で使わせない。切らずに、掲示板から下ろして「始まった」だけを受ける
        i.word = -1;
        if (r.listed || m.word >= 0) this.send(w, { t: 'unlisted', why: 'worn' });
        if (r.listed) { /* 下ろす */ } else if (r.started || !m.started) return;
      }
      if (r.started && !m.started) r.idle = Date.now();
      r.info = i; r.started = !!m.started;
      await this.list(true);
      if (this.room) await this.plan();
      return;
    }
    if (m.t !== 'm' || !Array.isArray(m.l)) return;
    const all = this.socks();
    for (const x of m.l) {
      if (!x || typeof x !== 'object') continue;
      if (x.t === 'h2all' && x.data) {
        const s = JSON.stringify(x.data);
        for (const [o, b] of all) if (b.role === 'in') this.send(o, s);
      } else if (x.t === 'h2c' && x.data) {
        const t = all.find(([, b]) => b.id === x.to && (b.role === 'in' || b.role === 'wait'));
        if (!t) continue;
        const enter = x.data.t === 'joined' && t[1].role === 'wait';
        if (enter && all.filter(([, b]) => b.role === 'in').length > MAX_IN) {   // ちょうど 3 を超えるのは、切れかけの前の接続が残っている間だけ
          this.drop(t[0], 'crowded'); t[1].role = 'gone';
          this.send(w, { t: 'c2h', from: x.to, data: { t: 'bye' } });
          continue;
        }
        this.send(t[0], x.data);
        if (enter) {
          t[1].role = 'in'; delete t[1].join;
          t[0].serializeAttachment(t[1]);
        } else if (x.data.t === 'reject' || x.data.t === 'moved') {
          t[1].role = 'gone'; t[0].serializeAttachment({ role: 'gone' });
          try { t[0].close(1000, x.data.t); } catch (e) { /* 済み */ }
        }
      } else if (x.t === 'kick') {
        const t = all.find(([, b]) => b.id === x.to && (b.role === 'in' || b.role === 'wait'));
        if (!t) continue;
        const who = t[1].who;
        t[1].role = 'gone';
        this.drop(t[0], 'kicked');
        if (r.bans.length < 50 && !r.bans.includes(who)) { r.bans.push(who); await this.save(); if (!this.room) return; }
      }
    }
  }

  async webSocketClose(w) {
    const a = w.deserializeAttachment() || {};
    this.rate.delete(w);
    w.serializeAttachment({ role: 'gone' });
    try { w.close(); } catch (e) { /* 済み */ }
    if (!this.room || a.role === 'gone') return;
    const h = await this.check();
    if (h && (a.role === 'in' || a.role === 'wait')) this.send(h[0], { t: 'c2h', from: a.id, data: { t: 'bye' } });
  }
  async webSocketError(w) { await this.webSocketClose(w); }

  /* 掲示板への載せ下ろし。連絡は 1 つずつで、待つ間に変わったら最後の状態だけを送る。
     並べて送ると「載せる」が「下ろす」を追い越し、終わった部屋が残った（本番で確認）。e が無ければ下ろす。返事は、最後の状態が通ったか */
  post(no, e, ip) {
    this.want = { no, e, ip };
    return this.posting ||= (async () => {
      let ok = true;
      while (this.want) {
        const x = this.want;
        this.want = null;
        try { const b = this.env.BOARD.getByName('board'); ok = x.e ? await b.put(x.e, x.ip) : (await b.del(x.no), true); } catch (e) { ok = true; }   // 掲示板が止まっていても、対局は続ける
      }
      this.posting = null;
      return ok;
    })();
  }
  async list(fresh) {
    if (!this.room) return;
    const r = this.room, i = r.info, h = this.host();
    const on = !!(i && i.word >= 0 && i.free > 0 && !r.started && !r.away && h && this.env.BOARD_OFF !== '1');
    if (!on && !r.listed) return;
    const was = !!r.listed;
    r.listed = on;
    if (!on) await this.post(r.no);
    else if ((fresh || !was) && !await this.post(r.no, { no: r.no, len: i.len, free: i.free, word: i.word }, h[1].ip) && r.listed) { r.listed = false; this.send(h[0], { t: 'unlisted' }); }
    if (was !== r.listed && !fresh) await this.save();          // fresh のときは呼んだ側がまとめて保存する
  }
}

/* 部屋の掲示板。番号・空席・長さ・定型文の番号だけを、期限つきで持つ */
export class Board extends DurableObject {
  async all() {
    const m = await this.ctx.storage.list({ prefix: 'r:' }), now = Date.now(), old = [];
    for (const [k, v] of m) if (v.until <= now) { old.push(k); m.delete(k); }
    if (old.length) await this.ctx.storage.delete(old);
    return m;
  }
  async put(e, ip) {
    const m = await this.all(), k = 'r:' + e.no;
    const day = Math.floor(Date.now() / 864e5);
    let salt = await this.ctx.storage.get('salt');
    if (!salt || salt.day !== day) { salt = { day, v: hex(16) }; await this.ctx.storage.put('salt', salt); }   // 日替わり。回線を後からたどれないように
    const net = ip.includes(':') ? ip.split(':').slice(0, 3).join(':') : ip;                                    // IPv6 は 1 契約に /48 まで配られる
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt.v + net));
    const by = [...new Uint8Array(d)].slice(0, 8).join('.');
    if (!m.has(k)) {
      if (m.size >= 50 || [...m.values()].filter(v => v.by === by).length >= 3) return false;   // 1 つの回線で埋めさせない
    }
    await this.ctx.storage.put(k, { ...e, by, at: (m.get(k) || {}).at || Date.now(), until: Date.now() + limits(this.env).board });
    return true;
  }
  async del(no) { await this.ctx.storage.delete('r:' + no); }
  async list() {
    return [...(await this.all()).values()].sort((a, b) => b.at - a.at).map(({ no, len, free, word }) => ({ no, len, free, word }));
  }
}
