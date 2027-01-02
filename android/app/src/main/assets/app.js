/* アプリの中で開いたときだけ index.html の先頭へ差し込まれる（GameServer）。ブラウザの参加者には渡らない。 */
(function(){
  'use strict';
  var get=function(path){return fetch(path).then(function(r){return r.ok?r.text():'';}).catch(function(){return '';});};

  /* 読み上げ: index.html は __nativeTTS が真なら __ttsQueue.push() する。積まずにそのままアプリへ渡す */
  var q=[];
  q.push=function(o){
    get('/app/say?t='+encodeURIComponent(o.t)+'&p='+o.p+'&r='+o.r+'&v='+o.v);
    return 0;
  };
  window.__ttsQueue=q;
  (function ready(left){
    get('/app/tts').then(function(s){
      if(s==='1')window.__nativeTTS=true;            // 日本語の声が使えると分かってから立てる
      else if(s!=='0'&&left>0)setTimeout(ready,1000,left-1);
    });
  })(15);

  /* WAN 対戦の中継の住所（relay/ を Cloudflare に置いたもの。秘密ではない）。空なら WAN の画面を出さない。読み直しで部屋が消えたときのため、常駐の印は毎回下ろす */
  if(typeof window.__relay!=='string')window.__relay='wss://jongen-relay.jongen.workers.dev';
  get('/app/wan?on=0');

  var el=function(id){return document.getElementById(id);};
  var shown=function(id){var e=el(id);return !!e&&!e.classList.contains('hidden');};

  /* 戻るキー: 上に出ている窓から閉じる。'exit' を返したらアプリを裏へ回す */
  var CLOSERS=[
    ['noticeOverlay',function(){var c=el('noticeCancel');return c&&c.style.display!=='none'?'noticeCancel':'noticeOk';}],
    ['nameOverlay','nameCancel'],['personaOverlay','pClose'],
    ['yakuOverlay','menuBack'],['glossOverlay','menuBack'],['histOverlay','menuBack'],
    ['ruleOverlay','menuBack'],['statOverlay','menuBack'],['proOverlay','menuBack'],['farOverlay','menuBack'],['kickOverlay','menuBack'],
    ['menuOverlay',function(){return el('menuOverlay').classList.contains('again')?'menuAgainBack':'menuResume';}],
    ['whereOverlay','whereCancel'],['joinOverlay','joinCancel'],['lobbyOverlay','lobbyCancel']   // メニューより下に出る
  ];
  window.__appBack=function(){
    for(var i=0;i<CLOSERS.length;i++){
      if(!shown(CLOSERS[i][0]))continue;
      var b=CLOSERS[i][1];
      b=el(typeof b==='function'?b():b);
      if(b)b.click();
      return 'closed';
    }
    if(shown('startScreen'))return 'exit';
    if(shown('overlay'))return 'stay';               // 局の結果は、画面のボタンで選んでもらう
    var m=el('menuBtn');
    if(m)m.click();
    return 'menu';
  };

  /* 対局中とロビーでは画面を消さない（参加者は画面が消えて切れると席に戻れない） */
  document.addEventListener('DOMContentLoaded',function(){
    var last=null;
    var check=function(){
      var on=!shown('startScreen')||shown('lobbyOverlay');
      if(on===last)return;
      last=on;
      get('/app/awake?on='+(on?1:0));
    };
    ['startScreen','lobbyOverlay'].forEach(function(id){
      if(el(id))new MutationObserver(check).observe(el(id),{attributes:true,attributeFilter:['class']});
    });
    check();
  });
})();
