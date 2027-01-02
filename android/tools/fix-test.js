// 0.6.2 の総点検で直したものが戻っていないか（河・中断・音量・二度押し・消す前の確認・LAN の問いと代打）。
//   node android/tools/fix-test.js
const { chromium } = require('playwright'),assert=require('assert');const F='file://'+require('path').join(__dirname,'../../index.html');
const ok=m=>console.log('ok  '+m);
(async()=>{const b=await chromium.launch();const errs=[];
const open=async(o={})=>{const c=await b.newContext(Object.assign({viewport:{width:393,height:830},hasTouch:true},o));const p=await c.newPage();p.on('pageerror',e=>errs.push(e.message));
 await p.goto(F);await p.evaluate(()=>{document.getElementById('startScreen').classList.add('hidden');window.__vib=[];navigator.vibrate=x=>{__vib.push([].concat(x).join());return true;};
  window.run=()=>document.getAnimations().filter(a=>!(a instanceof CSSAnimation)&&!(a instanceof CSSTransition)&&a.playState==='running').map(a=>a.effect.target);
  window.deal=()=>{newGame();G.dealer=0;startHand();MOTION.reset();render();};
  window.draw=s=>{const p=G.players[s],t=G.wall.shift();p.drawn=gainTile(p,t);p.drawnRed=t>33;G.turn=s;render();};
  window.cut=(s,k)=>{const p=G.players[s];takeTile(p,k);p.cut.push(k);p.disc.push({k});p.drawn=null;render();};
 });return p;};
 let p;
 // ---- 0.6.3 で直したもの ----
 // 左右の河が、枚数が増えても中央の点数板にかからない
 p=await open();
 for(const [width,height] of [[393,852],[320,568],[320,640],[360,740],[412,915],[852,393],[720,780]]){await p.setViewportSize({width,height});
  assert.deepEqual(await p.evaluate(()=>{deal();UI.motion=false;G.players.forEach((q,s)=>{q.disc=Array.from({length:22},(_,i)=>({k:i,riichiDecl:i===14}));if(s){q.hand=q.hand.slice(0,4);q.melds=[1,4,7].map(k=>({type:'kakan',tiles:[k,k,k,k],base:k,from:0}));}});render();
   const c=document.getElementById('center').getBoundingClientRect(),bad=[];for(const s of [0,1,2,3])for(const t of document.querySelectorAll('#rv'+s+' .tile')){const r=t.getBoundingClientRect();if(Math.min(r.right,c.right)-Math.max(r.left,c.left)>1&&Math.min(r.bottom,c.bottom)-Math.max(r.top,c.top)>1)bad.push(s);
     for(const m of document.querySelectorAll('.oppMelds .tile')){const q=m.getBoundingClientRect();if(Math.min(r.right,q.right)-Math.max(r.left,q.left)>2&&Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top)>2)bad.push('副露'+s);}}
   return bad;}),[],width+'x'+height);}
 ok('河が中央に隠れない');
 // 鳴いた牌は相手の側に横向き。赤は鳴いた牌か手の牌か、もとの所に付く。古い保存(ck なし)は横にしない
 assert.deepEqual(await p.evaluate(()=>{const f=(m,s)=>[...meldDiv(m,s).children].map(e=>(e.dataset.k||'裏')+(e.classList.contains('side')?'横':'')+(e.classList.contains('add')?'重':'')+(e.classList.contains('red5')?'赤':'')).join(' ');
  return [f({type:'chi',tiles:[3,4,5],ck:5,from:3,red:true,cr:false},0),f({type:'pon',tiles:[4,4,4],base:4,from:3,red:true,cr:true},1),f({type:'pon',tiles:[4,4,4],base:4,from:3,red:true,cr:false},2),
   f({type:'minkan',tiles:[9,9,9,9],base:9,from:0},2),f({type:'kakan',tiles:[4,4,4,4],base:4,from:1,red:true,cr:false,ar:true},0),f({type:'chi',tiles:[3,4,5],from:3,red:true},0),f({type:'ankan',tiles:[4,4,4,4],base:4,from:0,red:true},0)];}),
  ['5横 3 4赤','4 4横赤 4','4赤 4 4横','9 9横 9 9','4 4 4横 4横重赤','3 4赤 5','裏 4赤 4 裏']);
 // 参加者の画面でも、回した席から見た向きになる
 assert.equal(await p.evaluate(()=>{deal();G.players[2].melds=[{type:'pon',tiles:[9,9,9],base:9,from:1}];NET.mode='client';const st=JSON.parse(JSON.stringify(buildStateFor(2)));CLIENT.applyState(st);const r=[...document.querySelectorAll('#myMelds .tile')].map(e=>e.classList.contains('side')).join();CLIENT.exit();NET.mode=null;document.getElementById('startScreen').classList.add('hidden');return r;}),'true,false,false');
 // 局の結果に4人の順位と持ち点。送った先でも自分の行が分かる
 assert.deepEqual(await p.evaluate(()=>{deal();G.players.forEach((q,s)=>q.score=[24000,31000,25000,20000][s]);const h=standingsHTML([{s:0,v:-1000},{s:1,v:6000}]),r=[h===cleanHtml(h)];for(const [m,s] of [['host',0],['client',2]]){NET.mode=m;CLIENT.mySeat=s;fillResult(h+'<button class="btn">次へ</button>');
  r.push([...document.querySelectorAll('#resFoot .row')].map(e=>e.textContent+(e.classList.contains('me')?'*':'')).join('/').replace(/CPU.·?[^+0-9]*/g,'C'));}NET.mode=null;CLIENT.mySeat=0;return r;}).then(a=>[a[0],a[1].split('/').map(x=>x.slice(0,2)+x.slice(-6)),a[2].split('/').findIndex(x=>x.endsWith('*'))]),[true,['1位031000','2位C25000','3位24000*','4位C20000'],1]);
 // 参加者に届いた結果にも順位が出て、ボタンは「閉じる」だけ
 assert.deepEqual(await p.evaluate(()=>{deal();NET.mode='client';CLIENT.mySeat=2;CLIENT.showOverlayHtml('<h2>流局</h2>'+standingsHTML([])+'<button class="btn" id="ovBtn">次へ</button>');const f=document.getElementById('resFoot'),r=[f.querySelectorAll('.standings .row').length,f.querySelectorAll('.me').length,f.querySelectorAll('button').length,/^閉じる/.test(f.querySelector('button').textContent)];f.querySelector('button').click();NET.mode=null;CLIENT.mySeat=0;return r;}),[4,1,1,true]);
 // 対面の名前が長く、何度も鳴いても卓に収まる
 for(const [width,height] of [[360,740],[393,852],[852,393]]){await p.setViewportSize({width,height});assert.equal(await p.evaluate(()=>{deal();const q=G.players[2];q.name='ながいなまえのひとです(CPU)';q.riichi=true;q.hand=[1];q.melds=[1,2,3,4].map(k=>({type:'minkan',tiles:[k,k,k,k],base:k,from:0}));render();const a=document.getElementById('oh2').getBoundingClientRect(),b=document.getElementById('table').getBoundingClientRect();return a.left>=b.left&&a.right<=b.right;}),true,width+'x'+height);}
 ok('鳴いた牌の向き・局の結果の順位');
 // 結果を見ている間に落ちても、和了は残り次の局から。画面の局は進めない
 assert.deepEqual(await p.evaluate(async()=>{const r=[],f=showWinOverlay;showWinOverlay=async()=>{const d=SAVE.read();r.push(d.turn.next,d.turn.over,d.kyoku,d.players.map(p=>p.score).join(),G.kyoku,G.dealer);};
  const win=async(len,ky)=>{deal();GAME_LENGTH=len;G.kyoku=ky;G.dealer=0;G.sticks=3;G.honba=1;const w=G.players[1];w.hand=[1,2,3,10,11,12,19,20,21,31,31,31,5];w.red=[];await handleWin(1,0,5,false,false,false,false,false,false);};
  STAT.clear();await win(4,1);const pt=STAT.load().filter(e=>e.k==='deal').map(e=>e.pt);r.push(pt[0]===G.players[0].score-25000);
  await win(4,4);showWinOverlay=async()=>{};
  // 続きから: 終わっていれば順位表、途中なら次の局の頭
  const g=showFinalOverlay,h=playHand,seen=[];showFinalOverlay=async()=>seen.push('final');playHand=async x=>{seen.push(x);G.over=true;};
  await gameLoop(SAVE.read());await win(4,1).catch(()=>{});await gameLoop(SAVE.read());showFinalOverlay=g;playHand=h;showWinOverlay=f;SAVE.clear();
  return [r.slice(0,7).join('|'),r[8],seen];}).then(x=>[/^true\|false\|2\|.*\|1\|0\|true$/.test(x[0])||x[0],x[1],x[2]]),[true,true,['final',null,'final']]);
 ok('結果の途中で落ちたとき');
 // 全体の音量0なら声も出さない
 assert.deepEqual(await p.evaluate(()=>{const r=[],m=UI.volMaster;window.__nativeTTS=true;window.__ttsQueue=[];UI.volMaster=0;SND.voice('ロン',0);r.push(__ttsQueue.length);UI.volMaster=.5;UI.volVoice=.5;SND.voice('ロン',0);r.push(__ttsQueue[0].v);UI.volMaster=m;UI.volVoice=1;window.__nativeTTS=false;return r;}),[0,.25]);
 // 続けて2回押しても、入れ替わったボタンは押さない。間を置けば押せる
 await p.setViewportSize({width:393,height:852});
 await p.evaluate(()=>{deal();window.n=[];clearActions();addBtn('A','',()=>{n.push('A');clearActions();addBtn('B','',()=>n.push('B'));});});
 const box=await p.locator('#actions button').boundingBox();const at=[box.x+box.width/2,box.y+box.height/2];
 await p.touchscreen.tap(...at);await p.touchscreen.tap(...at);assert.deepEqual(await p.evaluate(()=>n),['A']);await p.waitForTimeout(450);await p.touchscreen.tap(...at);assert.deepEqual(await p.evaluate(()=>n),['A','B']);
 ok('音量0の声・二度押し');
 // 消す前に確かめる
 assert.deepEqual(await p.evaluate(async()=>{const r=[],E=id=>document.getElementById(id),w=()=>new Promise(f=>setTimeout(f,20)),g=gameLoop;let n=0;gameLoop=()=>{n++;};clearActions();deal();G.over=false;SAVE.write({cur:0,needDraw:true});
  E('startBtn').click();await w();r.push(n,!!SAVE.read());E('noticeCancel').click();await w();r.push(n,!!SAVE.read());E('startBtn').click();await w();E('noticeOk').click();await w();r.push(n,!!SAVE.read());
  SAVE.write({cur:0,needDraw:true});MENU.open(false);E('menuRestart').click();await w();E('noticeCancel').click();await w();r.push(n,E('menuOverlay').classList.contains('hidden'));E('menuRestart').click();await w();E('noticeOk').click();await w();r.push(n,!!SAVE.read());
  STAT.add({t:'draw'});E('statClear').click();await w();r.push(STAT.load().length>0);E('noticeOk').click();await w();r.push(STAT.load().length);gameLoop=g;return r;}),[0,true,0,true,1,false,1,false,2,false,true,0]);
 // 終局のメニューを始めずに閉じたら順位表へ
 assert.deepEqual(await p.evaluate(async()=>{const r=[],E=id=>document.getElementById(id),w=ms=>new Promise(f=>setTimeout(f,ms)),g=gameLoop;let n=0;gameLoop=()=>{n++;};deal();G.over=true;showFinalOverlay();await w(20);E('ovMenu').click();await w(50);r.push(E('menuResume').textContent,E('againRow').offsetHeight>0);E('againHanchan').click();r.push(GAME_LENGTH);E('menuAgainBack').click();await w(250);r.push(n,!E('overlay').classList.contains('hidden'));E('ovBtn').click();await w(20);r.push(n);GAME_LENGTH=PREFS.len=4;gameLoop=g;return r;}),['この設定で対局開始',true,8,0,true,1]);
 ok('消す前の確認・終局のメニュー');
 // チーの「やめる」は元の問いへ / 答えられなかった席のロン / LAN の終局で一人の対局を消さない / 抜けた人の名前
 assert.deepEqual(await p.evaluate(async()=>{const r=[],w=()=>new Promise(f=>setTimeout(f,20)),b=x=>[...document.querySelectorAll('#actions button')].find(e=>e.textContent===x);deal();cut(3,G.players[3].hand[0]);
  humanCall(['ロン','チー'],12,3,[[10,11],[13,14]]).then(v=>r.push(v.type));await w();b('チー').click();await w();b('やめる').click();await w();b('ロン').click();await w();
  const ask=NET.askCall;NET.askCall=async()=>null;const a=o=>({ctl:'remote',seat:1,opts:o,chis:[]});r.push(JSON.stringify(await askCallOf(a(['ロン','ポン']),1,0)),await askCallOf(a(['ポン']),1,0));NET.askCall=async()=>({type:'pass'});r.push(await askCallOf(a(['ロン']),1,0));NET.askCall=ask;
  SAVE.write({cur:0,needDraw:true});const old=SAVE.read().ts;const g=showFinalOverlay,h=playHand,d=showDiceRoll;showFinalOverlay=async()=>{};showDiceRoll=async()=>{};playHand=async()=>{G.over=true;};NET.mode='host';NET.hostName='親';NET.started=true;
  NET.clients.set(1,{name:'子',seat:1,key:'k'});SEATNAMES=['親','子','去った人',null];SEATS=['local','cpu','cpu','cpu'];await gameLoop();r.push(SAVE.read()&&SAVE.read().ts===old,G.players[1].name,SEATS[1],/去った/.test(G.players[2].name));
  showFinalOverlay=g;playHand=h;showDiceRoll=d;NET.close();SAVE.clear();return r;}),['ron','{"type":"ron"}',null,null,true,'子','remote',false]);
 // 参加者: やり直しで古い問いを残さない / 触っていたら1手だけ任せる / 触らなければ自動へ / 仕込みを通さない / 部屋を作れないときロビーを閉じる
 assert.deepEqual(await p.evaluate(async()=>{const r=[],w=ms=>new Promise(f=>setTimeout(f,ms)),E=id=>document.getElementById(id),sent=[];NET.mode='client';const s=NET.send;NET.send=o=>sent.push(o);deal();cut(1,G.players[1].hand[0]);const roll=showDiceRoll;showDiceRoll=async()=>{};
  const ask=sec=>CLIENT.onMsg({t:'ask',kind:'call',token:1,sec,payload:{opts:['ポン'],kind:5,from:(CLIENT.mySeat+1)%4,chis:[],chankan:false}});
  ask(70);r.push(E('actions').children.length);CLIENT.onMsg({t:'dice',dice:[1,2],cap:''});r.push(E('actions').children.length);ask(70);r.push(E('actions').children.length);await w(10);
  UI.autoTimeout=0;sent.length=0;ask(.6);IDLE.kick();await w(1000);r.push(sent.length>0,UI.autoPlay);ask(.6);await w(1000);r.push(UI.autoPlay);setAutoPlay(false);UI.autoTimeout=30;
  const c=cleanHtml('<h2 class="aka" onclick="x">流局</h2><meta http-equiv="refresh" content="0;url=http://x"><div class="tile" data-k="3" style="a">x</div><a href="//x">y</a>');r.push(c);
  CLIENT.exit();NET.send=s;showDiceRoll=roll;NET.mode='host';E('lobbyOverlay').classList.remove('hidden');NET.onHostMsg({t:'reject',reason:'だめ'});r.push(E('lobbyOverlay').classList.contains('hidden'),E('noticeText').textContent);return r;}),
  [2,0,2,true,false,true,'<h2 class="aka">流局</h2><div class="tile" data-k="3">x</div>',true,'だめ']);
 // チーの組み合わせ選びで切れても1手だけ / 卓の決まりは部屋にいる間だけ / 途中で変えたルールは中断をまたぐ
 p=await open();
 assert.deepEqual(await p.evaluate(async()=>{const r=[],w=ms=>new Promise(f=>setTimeout(f,ms)),sent=[],s=NET.send;NET.mode='client';NET.send=o=>sent.push(o);deal();G.players[1].disc=[{k:12}];UI.autoTimeout=0;
  CLIENT.onMsg({t:'ask',kind:'call',token:8,sec:.6,payload:{opts:['チー'],kind:12,from:(CLIENT.mySeat+1)%4,chis:[[10,11],[13,14]],chankan:false}});IDLE.kick();await w(50);[...document.querySelectorAll('#actions button')].find(e=>e.textContent==='チー').click();await w(900);r.push(sent.length>0,UI.autoPlay);
  PREFS.rules.kuitan=true;RULES.kuitan=false;CLIENT.exit();r.push(RULES.kuitan);NET.send=s;
  deal();PREFS.setRule('kuitan',false,true);SAVE.write({cur:0,needDraw:true});PREFS.useRules();PREFS.rules.kuitan=true;const h=playHand;playHand=async()=>{r.push(RULES.kuitan);startHand();r.push(RULES.kuitan);G.over=true;};const g=showFinalOverlay;showFinalOverlay=async()=>{};await gameLoop(SAVE.read());playHand=h;showFinalOverlay=g;PREFS.rules.kuitan=true;PREFS.useRules();return r;}),[true,false,true,true,false]);
 // 確認の窓を開いたまま次の手番になったら、前の牌を捨てない
 assert.deepEqual(await p.evaluate(async()=>{const w=ms=>new Promise(f=>setTimeout(f,ms)),E=id=>document.getElementById(id),got=[];UI.tapDiscard=true;deal();draw(0);setHandClickable((k)=>got.push('前'+k));
  const q=document.querySelector('#hand .tile').getBoundingClientRect(),ev=t=>E('hand').dispatchEvent(new PointerEvent(t,{pointerId:1,clientX:q.x+5,clientY:q.y+10,bubbles:true}));ev('pointerdown');ev('pointerup');await w(50);const open=!E('noticeOverlay').classList.contains('hidden');
  setHandClickable((k)=>got.push('次'+k));E('noticeOk').click();await w(50);UI.tapDiscard=false;return [open,got.length];}),[true,0]);
 // 同じ席に前にいた人の合言葉では、席も手牌も取れない。本人は戻れる
 assert.deepEqual(await p.evaluate(()=>{const sent=[],s=NET.send,from=(id,data)=>NET.onHostMsg({t:'c2h',from:id,data}),to=id=>sent.filter(o=>o.t==='h2c'&&o.to===id).map(o=>o.data);NET.mode='host';NET.hostName='親';NET.started=false;NET.roomPin='';NET.keys.clear();NET.clients.clear();NET.send=o=>sent.push(o);
  from(1,{t:'join',name:'A'});const ka=to(1)[0].key;from(1,{t:'bye'});from(2,{t:'join',name:'B'});const kb=to(2)[0].key;NET.started=true;NET.refreshSeats();deal();from(2,{t:'bye'});
  from(3,{t:'join',name:'A',key:ka});from(4,{t:'join',name:'B',key:kb});from(5,{t:'join',name:'B',key:kb});
  const r=[to(3).map(d=>d.t).join(),to(4)[0].t,G.players[1].name,to(4).pop().t,to(5)[0].t,NET.keys.size];NET.send=s;NET.close();return r;}),['reject','joined','B','moved','joined',1]);
 ok('LAN の問いと代打');
 // 離れた人と遊ぶ案内: 参加・ロビーの画面から開き、閉じれば元の画面。ロビーには Tailscale のアドレスも出て、押したほうを写す
 p=await open();
 assert.deepEqual(await p.evaluate(async()=>{const E=id=>document.getElementById(id),vis=id=>!E(id).classList.contains('hidden'),r=[];E('startScreen').classList.remove('hidden');
  for(const [ov,b] of [['joinOverlay','joinFar'],['lobbyOverlay','lobbyFar']]){E(ov).classList.remove('hidden');E(b).click();r.push(vis('farOverlay'),E('farScroll').getBoundingClientRect().height>100);E('menuBack').click();r.push(vis('farOverlay'));E('menuResume').click();r.push(vis('menuOverlay'),vis(ov));E(ov).classList.add('hidden');}
  NET.mode='host';NET.hostName='親';NET.send=()=>{};NET.onHostMsg({t:'hosted',urls:['http://192.168.1.2:8080'],far:['http://100.80.1.2:8080']});NET.pushLobby();const i=E('lobbyInfo');r.push(/離れた人用/.test(i.textContent));
  const got=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async u=>{got.push(u);}}});i.querySelectorAll('b')[1].click();await new Promise(f=>setTimeout(f,10));r.push(got[0]);i.click();await new Promise(f=>setTimeout(f,1600));r.push(/入室PIN/.test(i.textContent),i.querySelectorAll('b').length);
  NET.onHostMsg({t:'hosted',urls:['http://192.168.1.2:8080']});NET.pushLobby();r.push(/離れた人用/.test(i.textContent));return r;}),
  [true,true,false,false,true,true,true,false,false,true,true,'http://100.80.1.2:8080',true,2,false]);
 // 参加者が案内を読んでいる間に始まったら、案内は閉じる
 assert.equal(await p.evaluate(()=>{document.getElementById('lobbyFar').click();const a=document.getElementById('menuOverlay').classList.contains('hidden');NET.mode='client';CLIENT.onMsg({t:'start',len:4});return !a&&document.getElementById('menuOverlay').classList.contains('hidden');}),true);
 ok('離れた人と遊ぶ案内');
 // 参加者に届く知らせ: 本物の卓は1局分すべて通り、壊れたもの・大きすぎるものは捨てる
 p=await open();
 const sf=await p.evaluate(async()=>{const E=id=>document.getElementById(id);E('startScreen').classList.add('hidden');UI.motion=false;UI.autoPlay=true;
  const st=window.setTimeout;window.setTimeout=(f,ms,...a)=>st(f,0,...a);showOverlay=async()=>{};showDiceRoll=async()=>{};showFinalOverlay=async()=>{};
  let n=0;const bad=[],hist=[];const real=NET.pushStates;
  NET.toAll=m=>{if(m.t==='hist')hist.push(JSON.parse(JSON.stringify(m.e)));};
  NET.pushStates=()=>{if(!G.players.length)return;for(let s=0;s<4;s++){n++;const m=JSON.parse(JSON.stringify(buildStateFor(s)));if(!SAFE.state(m)&&bad.length<2)bad.push(JSON.stringify(m).slice(0,1500));}};
  NET.mode='host';NET.started=true;NET.refreshSeats=()=>{SEATS=['local','cpu','cpu','cpu'];};GAME_LENGTH=4;PREFS.len=4;G.over=false;await gameLoop();
  window.setTimeout=st;const one=JSON.parse(JSON.stringify(buildStateFor(0)));NET.pushStates=real;
  const no=f=>{const m=JSON.parse(JSON.stringify(one));f(m);return !SAFE.state(m);};
  const kept=hist.every(e=>{const a=SAFE.hist(e);return a&&Object.keys(a).filter(k=>k!=='t').every(k=>JSON.stringify(a[k])===JSON.stringify(e[k]));});
  NET.mode='client';NET.started=false;HIST.clear();
  for(const e of [{t:'win'},{t:'end',rows:5},{t:'x'},null,7])CLIENT.onMsg({t:'hist',e});
  const len=HIST.load().length;localStorage.setItem(HIST.key,JSON.stringify([{t:'win'},{t:'end',rows:[null]},null,{t:'win',yaku:[{n:'立直',h:1}],w:'甲',ky:'東1局'}]));E('menuHist').click();
  const said=[];SND.voice=w=>said.push(w);CLIENT.lastState=null;for(const w of ['ポン','変なことば'])CLIENT.onMsg(Object.assign({},one,{voice:{w,s:1,v:0,n:w}}));
  return {n,bad,hist:hist.length,kept,ng:[no(m=>m.wallN=1e9),no(m=>m.players[1].handN=1e9),no(m=>m.players.pop()),no(m=>m.players[2].disc=null),no(m=>m.myHand=[99]),no(m=>m.players[0].melds=[{type:'pon'}]),no(m=>m.dealer='x')],len,rows:E('histScroll').querySelectorAll('.ykRow').length,said};});
 assert.ok(sf.n>1000&&sf.hist>1,JSON.stringify([sf.n,sf.hist]));assert.deepEqual(sf.bad,[]);assert.equal(sf.kept,true);
 assert.deepEqual([sf.ng,sf.len,sf.rows,sf.said],[[true,true,true,true,true,true,true],2,3,['ポン']]);
 ok('参加者に届く知らせの検査');
 // WAN のまとめ送り: 宛先ごとに、問い・結果の並びと、その直前の卓の様子が、まとめない場合と同じ
 p=await open();
 const wq=await p.evaluate(()=>{let bad=0,sent=0,raw=0,max=0;NET.mode='host';
  for(let t=0;t<200;t++){const out=[],all=[];WAN.on=true;WAN.ready=true;WAN.clear();NET.ws={readyState:1,close(){},send:s=>{sent++;max=Math.max(max,s.length);out.push(...JSON.parse(s).l);}};
   for(let i=0;i<60;i++){const r=Math.random(),to=1+Math.floor(Math.random()*3),o=r<.7?{t:'h2c',to,data:{t:'state',n:i,pad:'x'.repeat(r<.1?12000:10)}}:r<.85?{t:'h2c',to,data:{token:i,t:'ask'}}:{t:'h2all',data:{t:'overlay',n:i}};all.push(o);raw++;NET.send(o);if(Math.random()<.05)WAN.flush();}
   WAN.flush();const view=(l,to)=>{const r=[];let s=null;for(const o of l)if(o.t==='h2all'||o.to===to){if(o.data.t==='state')s=o.data.n;else r.push([s,o.data.token??o.data.n]);}r.push([s]);return JSON.stringify(r);};
   for(const to of [1,2,3])if(view(out,to)!==view(all,to))bad++;}
  return [bad,sent<raw/5,max<70000];});
 assert.deepEqual(wq,[0,true,true]);
 // 部屋に戻れなくなったら、対局は消さずにCPUと続ける。ロビーなら部屋を閉じる
 assert.deepEqual(await p.evaluate(async()=>{const E=id=>document.getElementById(id),r=[];E('startScreen').classList.add('hidden');deal();const go=s=>{Object.assign(NET,{mode:'host',started:s,ws:null});NET.clients.clear();NET.clients.set(5,{name:'甲',seat:1,key:'k'});SEATS[1]='remote';Object.assign(WAN,{on:true,room:'123456',rid:'r',ready:false});};
  go(true);let got='x';NET.ask(1,{t:'ask',kind:'turn',opt:{}}).then(v=>{got=v;});WAN.giveUp();await 0;await new Promise(f=>setTimeout(f,5));r.push(got,SEATS[1],WAN.on,NET.clients.size,/CPUが代わって/.test(E('noticeText').textContent));
  go(false);E('lobbyOverlay').classList.remove('hidden');WAN.giveUp(true);r.push(E('lobbyOverlay').classList.contains('hidden'),NET.mode);
  r.push(document.body.classList.contains('wanOk'),getComputedStyle(E('joinWan')).display);return r;}),[null,'cpu',false,0,true,true,null,false,'none']);
 ok('WAN のまとめ送りとあきらめ');
 assert.deepEqual(errs,[]);await b.close();
})().catch(e=>{console.error(e);process.exit(1);});
