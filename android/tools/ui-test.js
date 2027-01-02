// 画面の中の細かい振る舞い（牌の動き・ヒント・鳴きなし・参加者の側）を、サーバーなしで index.html を直接開いて確かめる。
//   node android/tools/ui-test.js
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
 let p=await open();
 // 1 動き
 assert.deepEqual(await p.evaluate(async()=>{const r=[];deal();r.push(run().length);
  draw(0);r.push(run().map(e=>e.className).join());
  const t0=MOTION.at.draw0.t;await new Promise(f=>setTimeout(f,60));render();renderHand();
  const a=document.getAnimations().find(a=>a.effect.target.className.includes('drawnGap'));
  r.push(MOTION.at.draw0.t===t0,a.currentTime>=55,run().length);
  await new Promise(f=>setTimeout(f,200));render();r.push(run().length);return r;}),[0,'hT drawnGap',true,true,1,0]);
 assert.deepEqual(await p.evaluate(()=>{const r=[];deal();draw(1);cut(1,G.players[1].hand[0]);cut(1,G.players[1].hand[0]);r.push(run().filter(e=>e.closest('#rv1')).length);
  const k=G.players[1].disc.pop().k;const q=G.players[2];q.hand.splice(0,2);q.melds.push({type:'pon',tiles:[k,k,k],base:k,from:1});render();
  r.push(run().filter(e=>e.closest('.river')).length,run().filter(e=>e.className==='meldGroup').length);
  MOTION.at={};G.players[3].riichi=true;render();r.push(run().map(e=>e.className).join());
  MOTION.at={};G.players[1].hand.push(5);render();r.push(run().length);   // ロン
  draw(0);UI.motion=false;render();r.push(run().length);UI.motion=true;
  startHand();render();r.push(run().length);return r;}),[1,0,1,'riichiStick',0,0,0]);
 p=await open({reducedMotion:'reduce'});assert.equal(await p.evaluate(()=>{deal();draw(0);return run().length;}),0);
 ok('牌の動き');
 p=await open();
 // 押している牌の選択が動きとヒントで失われない
 assert.deepEqual(await p.evaluate(async()=>{deal();UI.hint=true;const me=G.players[0];
  me.hand=[1,2,3,4,10,11,13,13,20,21,22];me.red=[13];me.melds=[{type:'pon',tiles:[31,31,31],base:31,from:1}];G.turn=0;me.hand.pop();render();G.wall.unshift(22);draw(0);
  window.got=null;humanTurnUI(turnOptions(me,22,false)).then(v=>got=v);
  const t=document.querySelector('#hand .tile'),b=t.getBoundingClientRect();
  t.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:b.left+5,clientY:b.top+5,pointerId:1}));
  const held=document.querySelector('#hand .held');
  await new Promise(f=>setTimeout(f,150));
  const r=[held===document.querySelector('#hand .held'),!!document.querySelector('.hintTile'),/おすすめ/.test(document.getElementById('msg').innerText),lastMsg,buildStateFor(1).msg];
  document.getElementById('hand').dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:b.left+5,clientY:b.top-60,pointerId:1}));
  await new Promise(f=>setTimeout(f,10));r.push(got&&got.type,got&&got.k,!!document.querySelector('.hintTile'),__vib.join('/'));return r;}),[true,true,true,'','','discard',1,false,'40']);
 // ヒントはリーチ選択中・ツモ和了・設定の入り切り
 assert.deepEqual(await p.evaluate(async()=>{const w=()=>new Promise(f=>setTimeout(f,90)),msg=()=>document.getElementById('msg').innerText.replace(/\s+/g,' ');
  const r=[];deal();const me=G.players[0];me.hand=[1,2,3,4,5,6,10,11,12,20,21,22,30,8].sort((a,b)=>a-b);me.red=[];me.drawn=8;G.turn=0;render();
  humanTurnUI(turnOptions(me,8,false)).catch(()=>{});await w();r.push(msg().slice(0,12).trim());
  [...document.querySelectorAll('.abtn')].find(b=>b.textContent==='リーチ').click();await w();r.push(/光っている/.test(msg()),!!document.querySelector('.hintTile.riichiOk'));
  [...document.querySelectorAll('.abtn')].find(b=>b.textContent==='リーチ取消').click();
  const c=document.getElementById('ckHint');UI.hint=false;c.onchange&&(c.checked=false,c.onchange());r.push(/あなたの番/.test(msg()),!!document.querySelector('.hintTile'));
  c.checked=true;c.onchange();await w();r.push(!!document.querySelector('.hintTile'));
  setHandClickable(null);clearActions();me.hand=[1,2,3,4,5,6,10,11,12,20,21,22,30,30];me.drawn=30;me.disc=[{k:0}];render();humanTurnUI(turnOptions(me,30,false)).catch(()=>{});await w();r.push(msg(),!!document.querySelector('.hintTile'));
  return r;}),['あと1枚で和了(聴牌)',true,true,true,false,true,'和了できます(「ツモ」を押す)',false]);
 // 鳴いた直後: 喰い替えで切れない牌は数に入れない・和了形でも「役なし」とは言わない
 assert.deepEqual(await p.evaluate(()=>{deal();const me=G.players[0],r=[];me.drawn=null;me.red=[];
  const text=(hand,melds,allowed)=>{me.hand=hand;me.melds=melds;HINT.write(HINT.calc(allowed,false));return document.getElementById('msg').innerText.split(' / ')[0];};
  const h=[2,10,10,11,12,13,15,16,17,20,20];
  r.push(text(h,[{type:'chi',tiles:[3,4,5],base:3,from:3}],h.filter(k=>k!==2)),text(h,[{type:'chi',tiles:[3,4,5],base:3,from:3}],null));
  r.push(text([1,2,3,10,11,12,20,21,22,30,30],[{type:'pon',tiles:[33,33,33],base:33,from:1}],null));
  return r;}),['和了まであと2枚','あと1枚で和了(聴牌)','和了の形(鳴いた直後は和了できません)']);
 ok('打牌のヒント');
 // 手が進む牌: 二三四萬 三四五筒 三四五索 七八索 白白 + 北 → 北を切って六九索の 8 枚
 assert.deepEqual(await p.evaluate(()=>{deal();const me=G.players[0];G.doraInds=[0];me.melds=[];me.red=[];me.hand=[1,2,3,11,12,13,20,21,22,24,25,31,31,30];me.drawn=30;me.disc=[{k:0}];render();
  const r=HINT.calc(null,false);HINT.write(r);return [r.k,r.g,document.getElementById('msg').textContent];}),[30,{kinds:2,tiles:8},'あと1枚で和了(聴牌) / おすすめ待ち 2種8枚']);
 ok('手が進む牌');
 // 3 鳴きなし
 p=await open();
 assert.deepEqual(await p.evaluate(async()=>{const btn=()=>[...document.querySelectorAll('.abtn')].map(b=>b.textContent).join();const r=[];deal();const q=G.players[1];q.disc.push({k:5});render();
  const b=document.getElementById('noCallToggle');
  let x=humanCallPrompt(['ポン','チー'],5,1);r.push(btn(),__vib.pop());b.click();r.push(await x,btn(),AUTO.call,AUTO.pass);   // 聞かれている最中に押す
  r.push(await humanCallPrompt(['カン','ポン'],5,1),__vib.length);
  x=humanCallPrompt(['ロン','ポン'],5,1);r.push(btn(),__vib.pop(),AUTO.pass);[...document.querySelectorAll('.abtn')][0].click();r.push(await x);
  startHand();r.push(UI.noCall,b.classList.contains('on'));
  x=humanCallPrompt(['ロン','ポン'],5,1);b.click();r.push(btn());AUTO.call();await x;
  return r;}),['ポン,チー,スルー','40,60,40',null,'',null,null,null,0,'ロン,スルー','40,60,40',null,'ロン',false,false,'ロン,ポン,スルー']);
 // ホストのやり直しで残った古い問いは、次の番・次の問いで答えない
 assert.deepEqual(await p.evaluate(async()=>{const btn=()=>[...document.querySelectorAll('.abtn')].map(b=>b.textContent).join(),b=document.getElementById('noCallToggle'),r=[];
  deal();UI.noCall=false;const q=G.players[1],me=G.players[0];q.disc.push({k:5});
  humanCallPrompt(['ポン'],5,1).catch(()=>{});clearActions();humanCallPrompt(['ロン','ポン'],5,1).catch(()=>{});b.click();r.push(btn());
  UI.noCall=false;clearActions();humanCallPrompt(['ポン'],5,1).catch(()=>{});clearActions();
  me.hand=[1,2,3,4,5,6,10,11,12,20,21,22,30,30];me.red=[];me.drawn=30;me.disc=[{k:0}];render();humanTurnUI(turnOptions(me,30,false)).catch(()=>{});b.click();r.push(/ツモ/.test(btn()));
  UI.noCall=false;abortAllInputs();clearActions();return r;}),['ロン,ポン,スルー',true]);
 ok('鳴きなし');
 // 待ちの帯・最後の牌の印・役の説明
 p=await open();
 assert.deepEqual(await p.evaluate(()=>{const r=[],bar=()=>{const e=document.querySelector('.waitBar');return e?e.textContent.replace(/\s+/g,' ').trim()+'/'+[...e.querySelectorAll('.tile')].length:null;};
  deal();const me=G.players[0];G.doraInds=[33];me.red=[];me.disc=[];me.cut=[];me.drawn=null;
  const set=(hand,melds,drawn,o)=>{me.hand=hand;me.melds=melds||[];me.drawn=drawn===undefined?null:drawn;Object.assign(me,{riichi:false},o);render();return bar();};
  const two=[11,12,13,20,21,22,24,25,3,4,5,15,15];
  r.push(set(two));                                           // 断么平和: 23と26索(26は九索で断么なし、平和あり)
  G.players[1].disc.push({k:23},{k:23});render();r.push(bar());   // 見えた分だけ減る
  r.push(set(two.concat(30),[],30));                          // 手番中は引いた牌を除いて見る
  r.push(set(two.concat(30),[]));                             // 鳴いた直後は出さない
  r.push(set([0,1,2,12,13,14,20,20,20,26,26,24,24]));         // 門前・役なし → ロンできない
  r.push(WAITS.text(WAITS.get()).includes('リーチをすればロン'),set([0,1,2,12,13,14,20,20,20,26,26,24,24],[],undefined,{riichi:true}));
  r.push(set([0,1,2,26,26,24,24],[{type:'chi',tiles:[12,13,14],base:12,from:3},{type:'pon',tiles:[20,20,20],base:20,from:1}]));
  r.push(set([0,8,9,17,18,26,27,28,29,30,31,32,33]));         // 国士十三面
  r.push(set([0,1,5,9,12,16,18,22,27,28,29,30,31]));          // 聴牌でない
  me.hand=two;me.riichi=false;UI.wait=false;render();r.push(bar(),lastMsg);UI.wait=true;return r;}),
  ['待ち44/2','待ち24/2','待ち24/2',null,'待ちツモのみ22/2',true,'待ち22/2','待ち役なし22/2','待ち13種 38枚/0',null,null,'']);
 assert.deepEqual(await p.evaluate(()=>{const r=[],m=()=>[...document.querySelectorAll('.lastCut')].map(e=>e.parentNode.id+':'+[...e.parentNode.children].indexOf(e)).join();
  deal();r.push(m());draw(1);cut(1,G.players[1].hand[0]);r.push(m());draw(2);r.push(m());cut(2,G.players[2].hand[0]);r.push(m());
  const k=G.players[2].disc.pop().k,q=G.players[0];q.hand.splice(0,2);q.melds.push({type:'pon',tiles:[k,k,k],base:k,from:2});render();r.push(m());
  cut(0,q.hand[0]);r.push(m());startHand();render();r.push(m());return r;}),['','rv1:0','rv1:0','rv2:0','','rv0:0','']);
 // 役の説明は、和了で出うる役すべてにある
 const names=[...new Set([...require('fs').readFileSync(require('path').join(__dirname,'../../index.html'),'utf8').matchAll(/(?:yaku|y)\.push\([^;]*?;|yaku:\[\{n:[^\]]*\]/g)].flatMap(m=>[...m[0].matchAll(/n:'([^']+)'/g)].map(x=>x[1])))];
 assert(names.length>35,names.length);
 assert.deepEqual(await p.evaluate(ns=>ns.filter(n=>!yakuNoteOf(/^(自風|場風) $/.test(n)?n+'東':n)),names),[]);
 assert.deepEqual(await p.evaluate(()=>{fillResult('<h2>ロン</h2><div class="yakuList"><div class="row"><span>役牌 白</span><span class="hn">1翻</span></div><div class="row"><span>謎</span><span class="hn">1翻</span></div></div><button>次へ</button>');
  const q=document.querySelectorAll('#resBody .row'),n=()=>document.querySelectorAll('.ykNote').length;q[0].click();const a=n();q[1].click();const c=n();q[0].click();return [a,c,n(),q[1].classList.contains('hasNote')];}),[1,1,0,false]);
 // 帯がボタン・副露・手牌に重ならない
 for(const [w,h] of [[320,568],[360,740],[393,830],[830,393],[760,800],[800,720]]){
  const q=await open({viewport:{width:w,height:h}});
  assert.deepEqual(await q.evaluate(()=>{deal();const me=G.players[0];me.red=[];me.drawn=null;me.hand=[24,25,20,21,22,15,15];me.cut=[23];me.disc=[{k:23}];
   me.melds=[{type:'pon',tiles:[31,31,31],base:31,from:1},{type:'chi',tiles:[1,2,3],base:1,from:3}];G.players[1].disc.push({k:26});render();humanCallPrompt(['ロン','ポン','カン'],26,1).catch(()=>{});
   const a=document.querySelector('.waitBar').getBoundingClientRect(),hit=e=>{const b=e.getBoundingClientRect();return a.left<b.right&&b.left<a.right&&a.top<b.bottom-.5&&b.top<a.bottom-.5;};
   return [...document.querySelectorAll('.abtn,#hand .tile,#myMelds .tile,#hand .tinfo>*')].filter(hit).map(e=>e.className);}),[],w+'x'+h);
  await q.context().close();}
 // 参加者は、ホストの卓の喰いタンで役の有無を見る。鳴いてもツモなら役が付く待ちは「ツモのみ」
 assert.deepEqual(await p.evaluate(()=>{const r=[],bar=()=>document.querySelector('.waitBar').textContent;deal();const me=G.players[0];G.doraInds=[33];me.red=[];me.disc=[];me.cut=[];me.drawn=null;
  const set=(h,m)=>{me.hand=h;me.melds=m;render();return bar();};
  const tan=[1,2,3,11,12,13,20,20,22,23],pon=[{type:'pon',tiles:[14,14,14],base:14,from:1}];
  RULES.kuitan=false;r.push(set(tan,pon));NET.mode='client';CLIENT.table={len:4,rules:{kuitan:true}};render();r.push(bar());
  RULES.kuitan=true;CLIENT.table.rules.kuitan=false;render();r.push(bar(),RULES.kuitan);CLIENT.table=null;render();r.push(bar());NET.mode='solo';
  r.push(set([10,10,10,21,21,21,5,5,26,26],[{type:'chi',tiles:[0,1,2],base:0,from:3}]));
   r.push(set([1,2,3,31,31,5,5],[{type:'chi',tiles:[0,1,2],base:0,from:3},{type:'chi',tiles:[12,13,14],base:12,from:3}])+([...document.querySelectorAll('.waitBar>.w')].map(e=>e.classList.contains('ng')).join()==='false,true'?'/札の後が薄い':'/'));return r;}),
  ['待ち役なし44','待ち44','待ち役なし44',true,'待ち44','待ちツモのみ22','待ち2役なし2/札の後が薄い']);
 ok('待ちの帯・最後の牌の印・役の説明');
 // 牌の絵: 全種類が別の切り出しで、赤は専用の絵。結果のHTMLは古い版でも出る形で送り、受けた側の設定で描く
 assert.deepEqual(await p.evaluate(()=>{const r=[TILE_FACE,new Set([...Array(34).keys()].map(k=>tileDiv(k).innerHTML).concat([4,13,22].map(k=>tileDiv(k,'',true).innerHTML))).size];
  let sent='';const m=NET.mode,s=NET.started,f=NET.toAll;NET.mode='host';NET.started=true;NET.toAll=o=>sent=o.html;NET.sendOverlay('<div class="handRow">'+tileDiv(13,'winT',true).outerHTML+tileDiv(31).outerHTML+'</div>');NET.mode=m;NET.started=s;NET.toAll=f;
  r.push(/class="art"|artT/.test(sent),/dot/.test(sent));fillResult(sent);const q=document.querySelectorAll('#resBody .tile');r.push(q[0].className,!!q[0].querySelector('.art'));
  document.getElementById('facePat').click();r.push(JSON.parse(PREFS.dump()).face,JSON.parse(PREFS.dump()).art,!!document.querySelector('#hand .art'));PREFS.save();
  TILE_FACE='art';PREFS.load();r.push(TILE_FACE);localStorage.setItem(PREFS.key,JSON.stringify({v:1,face:'pattern'}));PREFS.load();r.push(TILE_FACE);
  localStorage.setItem(PREFS.key,JSON.stringify({v:1,face:'text'}));PREFS.load();r.push(TILE_FACE);localStorage.removeItem(PREFS.key);TILE_FACE='art';return r;}),
  ['art',37,false,true,'tile pin red5 winT artT',true,'pattern',false,false,'pattern','art','text']);
 ok('牌の絵');
 // 無操作: 一人のときは切り替えない。LANでは切り替わり、強さは標準
 assert.deepEqual(await p.evaluate(async()=>{const r=[];UI.autoTimeout=.3;UI.autoLevel='hard';UI.autoPlay=false;NET.mode='solo';
  IDLE.begin();r.push(IDLE.watching,IDLE.sec());NET.mode='client';const send=NET.send;NET.send=()=>{};IDLE.begin();r.push(IDLE.watching);await new Promise(f=>setTimeout(f,900));
  r.push(UI.autoPlay,cpuLevel(0),document.getElementById('autoLvLabel').textContent);setAutoPlay(false);setAutoPlay(true);r.push(cpuLevel(0));setAutoPlay(false);
  NET.mode='host';NET.started=false;r.push(IDLE.sec());NET.started=true;r.push(IDLE.sec());NET.started=false;NET.mode='solo';NET.send=send;UI.autoTimeout=30;UI.autoLevel='normal';return r;}),
  [false,0,true,true,'normal','自分: 標準','hard',0,.3]);
 assert.deepEqual(await p.evaluate(()=>{const r=[];NET.mode='client';setAutoPlay(true,'idle');NET.close();r.push(UI.autoPlay,UI.idleAuto,document.getElementById('autoToggle')?document.getElementById('autoToggle').classList.contains('on'):false);
  setAutoPlay(true);NET.close();r.push(UI.autoPlay);setAutoPlay(false);NET.mode='solo';
  const n=()=>document.querySelectorAll('#yakuOverlay .art').length;document.getElementById('facePat').click();r.push(n());document.getElementById('faceArt').click();r.push(n()===document.querySelectorAll('#yakuOverlay .tile[data-k]').length&&n()>100);return r;}),[false,false,false,true,0,true]);
 ok('無操作の切り替え');
 // 曲: リーチがかかると替わり、結果が出るか次の局で戻る。対局の曲のほかには触らない
 assert.deepEqual(await p.evaluate(()=>{const r=[],ov=document.getElementById('overlay'),hid=ov.classList.contains('hidden'),was=SND.bgmName,keep=G.players.map(p=>p.riichi);ov.classList.add('hidden');
  const set=s=>{G.players.forEach((p,i)=>p.riichi=i===s);render();r.push(SND.bgmName);};SND.play('game');set(-1);set(2);set(0);
  CLIENT.showOverlayHtml('<h2>流局</h2><button class="btn" id="ovBtn">次へ</button>');r.push(SND.bgmName);render();r.push(SND.bgmName);ov.classList.add('hidden');set(-1);
  SND.play('end');set(1);SND.play('title');set(1);if(resultCd)resultCd.stop();
  // 直前の結果の秒読みで、終局の順位表を閉じない
  NET.mode='client';CLIENT.showOverlayHtml('<h2>流局</h2><button class="btn" id="ovBtn">次へ</button>');r.push(!!resultCd);CLIENT.showOverlayHtml('<h2>終局</h2><table class="rankTable"></table><button class="btn" id="ovBtn">次へ</button>');r.push(!!resultCd);NET.mode='solo';
  G.players.forEach((p,i)=>p.riichi=keep[i]);ov.classList.toggle('hidden',hid);SND.play(was||'title');render();return r;}),
  ['game','riichi','riichi','game','game','game','end','title',true,false]);
 // 結果を先に閉じても次の局までリーチの曲へ戻さない / 再戦の参加者 / 続きからの再開 / 二重に隠しても戻る / 音の準備の失敗で描画を止めない
 assert.deepEqual(await p.evaluate(async()=>{const r=[],was=SND.bgmName,keep=G.players.map(p=>p.riichi),ov=document.getElementById('overlay'),hid=ov.classList.contains('hidden');
  const set=s=>{G.players.forEach((p,i)=>p.riichi=i===s);render();r.push(SND.bgmName);};
  SND.play('game');set(-1);set(1);SND.calm();ov.classList.add('hidden');set(1);set(-1);set(1);
  const dice=showDiceRoll;showDiceRoll=async()=>{};SND.play('end');CLIENT.onMsg({t:'dice'});showDiceRoll=dice;r.push(SND.bgmName);
  SND.calm();SND.play('title');playHand({cur:0,needDraw:false}).catch(()=>{});SESSION++;r.push(SND.bgmName);
  SND.init();const c=SND.ctx;if(c){SND.play('game');SND.pauseAll();SND.pauseAll();SND.resumeAll();r.push(!!SND.bgmTimer);const n=SND._newSong;SND._newSong=()=>{throw Error('x');};set(-1);set(2);SND._newSong=n;}
  G.players.forEach((p,i)=>p.riichi=keep[i]);ov.classList.toggle('hidden',hid);SND.play(was||'title');render();return r;}),
  ['game','riichi','game','game','riichi','game','riichi',true,'game','riichi']);
 // リーチ中にタイトルへ戻るとき、対局の曲をはさまない
 assert.deepEqual(await p.evaluate(()=>{const keep=G.players.map(p=>p.riichi),st=document.getElementById('startScreen'),hid=st.classList.contains('hidden'),log=[],f=SND.play;SND._calm=false;SND.play('game');G.players[1].riichi=true;render();
  SND.play=function(n){log.push(n);return f.call(this,n);};document.getElementById('menuTitle').click();SND.play=f;st.classList.toggle('hidden',hid);G.players.forEach((p,i)=>p.riichi=keep[i]);return log;}),['title']);
 ok('曲の切り替え');
 // 鳴きの問い: 先に出た一時メッセージの時計で消えず、割り込みの後も戻り、答えたら消える
 assert.deepEqual(await p.evaluate(async()=>{const r=[],w=ms=>new Promise(f=>setTimeout(f,ms)),msg=()=>document.getElementById('msg').textContent.replace(/^.*(を鳴きますか|組み合わせ|割り込み).*$/,'$1'),old=MSG_TEMP_MS,mode=NET.mode,disc=G.players[1].disc;
  const press=s=>[...document.querySelectorAll('#actions .abtn')].find(b=>b.textContent===s).click();
  MSG_TEMP_MS=120;G.players[1].disc=[{k:2}];UI.noCall=false;setMsgTemp('南2局 開始');const a=humanCallPrompt(['チー'],2,1);r.push(msg());await w(250);r.push(msg());
  setMsgTemp('割り込み');r.push(msg());await w(250);r.push(msg());press('チー');r.push(await a,msg());
  setMsgTemp('割り込み');const c=humanChiSelect([[1,3],[3,4]],2);await w(250);r.push(msg());press('やめる');r.push(await c,msg());
  const b=humanCallPrompt(['チー'],2,1).catch(()=>'中断');abortAllInputs();clearActions();setMsg('');r.push(await b,msg());
  NET.mode='client';const d=humanCallPrompt(['チー'],2,1);MSG_TEMP_MS=old;press('スルー');r.push(await d,msg());NET.mode=mode;G.players[1].disc=disc;render();return r;}),
  ['を鳴きますか','を鳴きますか','割り込み','を鳴きますか','チー','','組み合わせ',null,'','中断','',null,'']);
 // 代打された参加者には、答えられない問いを残さない。ほかの席の代打なら問いへ戻す
 assert.deepEqual(await p.evaluate(async()=>{const r=[],w=ms=>new Promise(f=>setTimeout(f,ms)),msg=()=>document.getElementById('msg').textContent,n=()=>document.querySelectorAll('#actions .abtn').length,st=window.setTimeout,disc=G.players[1].disc;
  NET.mode='client';G.players[1].disc=[{k:2}];window.setTimeout=(f,ms)=>st(f,ms===4000?100:ms);
  humanCallPrompt(['チー'],2,1).catch(()=>{});CLIENT.onMsg({t:'notice',text:'B が無応答: CPUが代打します'});await w(250);r.push(/鳴きますか/.test(msg()),n());
  CLIENT.onMsg({t:'notice',text:'応答がないためCPUが代打しています'});CLIENT.onMsg({t:'notice',text:'A が無応答: CPUが代打します'});await w(250);r.push(msg(),n());
  window.setTimeout=st;setMsg('');NET.mode='solo';G.players[1].disc=disc;render();return r;}),[true,2,'A が無応答: CPUが代打します',0]);
 ok('鳴きの問い');
 // 結果画面: 一人で打つときは待つ。CPU自動とLANは秒読み
 assert.deepEqual(await p.evaluate(async()=>{const r=[],ov=document.getElementById('overlay'),hid=ov.classList.contains('hidden'),h='<h2>流局</h2><button class="btn" id="ovBtn">次へ</button>';
  const one=async()=>{const q=showOverlay(h,{auto:true});r.push(!!resultCd,document.getElementById('resFoot').textContent.trim());document.querySelector('#resFoot button').click();await q;};
  UI.resultAuto=10;UI.autoPlay=false;NET.mode='solo';await one();UI.autoPlay=true;await one();UI.autoPlay=false;NET.mode='host';NET.started=true;await one();NET.started=false;NET.mode='solo';ov.classList.toggle('hidden',hid);return r;}),
  [false,'次へ',true,'次へ (10)',true,'次へ (10)']);
 ok('結果画面の自動送り');
 // 狭い画面で、札と帯が副露を隠さない
 for(const [w,h] of [[320,568],[360,640],[640,360],[393,830]]){
  const q=await open({viewport:{width:w,height:h}});
  for(const n of [2,3,4])assert.deepEqual(await q.evaluate(n=>{deal();const me=G.players[0];me.red=[];me.drawn=null;me.hand=[[24,25,20,21,22,15,15],[24,25,15,15],[23]][n-2];me.cut=[23];me.disc=[{k:23}];
   me.melds=[1,2,3,4].slice(0,n).map(i=>({type:'pon',tiles:[i,i,i],base:i,from:1}));render();
   const e=document.querySelector('.waitBar');if(!document.querySelector('.furiten'))return 'フリテンでない';if(!e)return 'なし';const a=e.getBoundingClientRect();
   return [...document.querySelectorAll('#myMelds .tile')].filter(x=>x.getBoundingClientRect().left<a.right-.5).length;},n),w===640&&n===4?'なし':0,w+'x'+h+' 副露'+n);
  await q.context().close();}
 ok('狭い画面の副露');
 p=await open();
 // 5b
 assert.deepEqual(await p.evaluate(()=>{deal();GAME_LENGTH=4;G.kyoku=4;G.dealer=3;G.honba=2;G.lastWasDraw=false;advanceRound(false);render();
  return [G.over,roundLabel(),G.dealer,document.getElementById('subInfo').textContent,document.getElementById('sc3').innerText[0],buildStateFor(1).kyoku,buildStateFor(1).honba];}),[true,'東4局',3,'2本場 / 供託0','東',4,2]);
 ok('終局後の親と本場');
 // メニュー: どのページでもタブが見え、「戻る」は一覧へ、閉じても続きから壊れない。縦・横・正方形に近い画面
 for(const [width,height] of [[393,852],[320,568],[852,393],[568,320],[720,780]]){
  await p.setViewportSize({width,height});
  const bad=await p.evaluate(()=>{const bad=[],E=id=>document.getElementById(id),inside=id=>{const r=E(id).getBoundingClientRect(),x=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return r.width>30&&r.height>20&&r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&x===E(id);};
   const see=(n,...ids)=>{for(const i of ids)if(!inside(i))bad.push(n+':'+i);};E('titleMenuBtn').onclick();E('tabHelp').click();see('一覧','tabSet','tabHelp','menuResume');const top=E('tabSet').getBoundingClientRect().top;
   for(const n of ['Rule','Yaku','Gloss','Stat','Hist']){E('menu'+n).click();see(n,'tabSet','tabHelp','menuBack','menuResume');const s=E(n.toLowerCase()+'Scroll');if(s.clientHeight<90)bad.push(n+' 本文 '+s.clientHeight);s.scrollTop=99999;see(n+'下','tabSet','menuBack');if(Math.abs(E('tabSet').getBoundingClientRect().top-top)>1)bad.push(n+' タブが動く');
    E('menuBack').click();if(E('paneHelp').classList.contains('hidden')||document.querySelector('.helpPage:not(.hidden)')||inside('menuBack'))bad.push(n+' 戻る');}
   E('menuYaku').click();E('tabSet').click();if(E('paneSet').classList.contains('hidden')||document.querySelector('.helpPage:not(.hidden)'))bad.push('設定へ');
   E('tabHelp').click();E('menuRule').click();E('menuResume').click();if(!E('menuOverlay').classList.contains('hidden')||document.querySelector('.helpPage:not(.hidden)'))bad.push('閉じる');E('tabSet').click();return bad;});
  assert(!bad.length,width+'x'+height+' '+bad.join(' / '));}
 // 終局の「設定を変えて対局」: 続ければ1局、最初からでも1局、タイトルへ戻れば始めない
 assert.deepEqual(await p.evaluate(async()=>{const r=[],E=id=>document.getElementById(id),w=ms=>new Promise(f=>setTimeout(f,ms)),f=gameLoop,st=E('startScreen');let n=0;gameLoop=()=>{n++;};
  for(const id of ['menuResume','menuRestart','menuTitle']){n=0;st.classList.add('hidden');deal();G.over=true;showFinalOverlay();await w(30);E('ovMenu').click();await w(60);E('tabHelp').click();E('menuRule').click();await w(200);E('menuBack').click();E(id).click();await w(400);r.push(n,st.classList.contains('hidden'));}
  gameLoop=f;return r;}),[1,true,1,true,0,false]);
 // 参加者がページを読んでいる間に部屋が閉じたら、メニューも閉じる
 assert.deepEqual(await p.evaluate(()=>{const E=id=>document.getElementById(id),h=i=>E(i).classList.contains('hidden');NET.mode='client';document.body.classList.add('clientMode');E('startScreen').classList.add('hidden');MENU.open(false);E('menuRule').click();
  CLIENT.onMsg({t:'hostgone'});const r=[h('menuOverlay'),h('ruleOverlay'),h('startScreen')];E('noticeOk').click();return r;}),[true,true,false]);
 ok('メニューとヘルプのページ');
 // 参加者
 p=await open();
 assert.deepEqual(await p.evaluate(async()=>{const r=[],sent=[];NET.mode='client';NET.send=o=>sent.push(o);CLIENT.mySeat=1;
  const rule=()=>{document.getElementById('menuRule').click();const s=document.getElementById('ruleScroll').innerText;document.getElementById('menuBack').click();return /古い/.test(s)?'古い':/配牌が終わると/.test(s)?'待ち':/赤ドラ: あり/.test(s)?'卓':'?';};
  CLIENT.onMsg({t:'start'});r.push(rule());
  const mk=(wallN,hand,drawn,disc,o)=>Object.assign({t:'state',seat:1,len:4,rules:RULES,kyoku:1,honba:0,sticks:0,wallN,doraInds:[3],doraRed:[false],dealer:0,turn:1,msg:'',
   players:[0,1,2,3].map(i=>({name:'n'+i,score:25000,riichi:false,disc:disc[i]||[],cut:(disc[i]||[]).map(d=>d.k),melds:[],handN:i===1?hand.length:13,ai:null})),myHand:hand,myDrawn:drawn,myRed:[],myDrawnRed:false,myFuriten:[false,false]},o);
  const h=[0,0,5,5,9,10,11,20,21,22,27,28,30];
  const st=mk(70,h,null,{});CLIENT.onMsg(st);r.push(run().length,rule());
  CLIENT.onMsg(mk(69,h.concat(8),8,{}));r.push(run().map(e=>e.className).join());CLIENT.onMsg(mk(69,h.concat(8),8,{}));r.push(run().length);
  await new Promise(f=>setTimeout(f,200));
  CLIENT.onMsg(mk(68,h,null,{0:[{k:5}]}));r.push(run().filter(e=>e.closest('#rv3')).length);
  document.getElementById('noCallToggle').click();__vib.length=0;
  CLIENT.onMsg({t:'ask',kind:'call',token:7,payload:{opts:['ポン'],kind:5,from:0,chis:[],chankan:false}});await new Promise(f=>setTimeout(f,5));r.push(JSON.stringify(sent.pop()),__vib.length,UI.noCall);
  CLIENT.onMsg(mk(67,h,null,{0:[{k:5}]},{voice:{w:'ロン',s:1,v:'ym',n:3}}));r.push(__vib.join('/'));
  CLIENT.onMsg(mk(67,h,null,{0:[{k:5}]},{voice:{w:'ロン',s:0,v:'ym',n:4}}));r.push(__vib.length);
  CLIENT.onMsg(mk(70,h,null,{}));r.push(UI.noCall,run().length);
  CLIENT.onMsg(mk(69,h,null,{},{rules:undefined}));r.push(rule());
  return r;}),['待ち',0,'卓','hT drawnGap',1,1,'{"t":"act","token":7,"action":null}',0,true,'60,60,120',1,false,0,'古い']);
 ok('参加者の側');
 assert.deepEqual(errs,[]);await b.close();
})().catch(e=>{console.error(e);process.exit(1);});
