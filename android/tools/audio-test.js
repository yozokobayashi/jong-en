// 曲と音の検査: node android/tools/audio-test.js
// 実際の index.html の合成を OfflineAudioContext で鳴らし、譜面の拍数・音程・大きさ・音量0・音割れを見る
const {chromium}=require('playwright'),assert=require('assert'),path=require('path');
(async()=>{const b=await chromium.launch();
const open=async()=>{const p=await b.newPage();p.on('pageerror',e=>{throw e;});await p.goto('file://'+path.resolve(__dirname,'../../index.html'));
 await p.evaluate(()=>{const db=x=>+(20*Math.log10(Math.sqrt(x)+1e-9)).toFixed(1);window.bounce=async(sec,fn)=>{const c=new OfflineAudioContext(2,48000*sec,48000),A=window.AudioContext;SND.stopBgm();SND.ctx=null;Object.defineProperty(c,'state',{value:'running'});window.AudioContext=function(){return c;};SND.init();window.AudioContext=A;fn();return (await c.startRendering()).getChannelData(0);};
  window.stat=(d,a=0,z=d.length/48000)=>{let s=0,pk=0;for(let i=a*48000|0;i<z*48000;i++){s+=d[i]*d[i];pk=Math.max(pk,Math.abs(d[i]));}return {rms:db(s/((z-a)*48000)),pk:+pk.toFixed(3)};};
  window.song=(n,sec)=>bounce(sec,()=>{const s=BGM.songs[n];SND._newSong(s.vol);let t=.1,i=0;while(t<sec)t=BGM.play(s,i++,t);});});return p;};
const jobs=['title','game','riichi','end'].map(n=>async()=>{const p=await open();return [n,await p.evaluate(async n=>stat(await song(n,BGM.bars(BGM.songs[n]).length*240/BGM.songs[n].bpm|0),3),n)];});
jobs.push(async()=>{const p=await open();return ['他',await p.evaluate(async()=>{const o={beats:[],cents:{}};
 for(const n in BGM.songs)BGM.bars(BGM.songs[n]).forEach((x,i)=>{if(x.sec.lead&&x.mel.reduce((a,m)=>a+m[1],0)!==4)o.beats.push(n+i);});
 o.beats.push(...Object.values(BGM.songs).flatMap(s=>s.form.filter(f=>f.lead&&s.parts[f.p].mel.split('|').length!==s.parts[f.p].ch.length).map(f=>f.p)));
 const cents=(d,f)=>{let best=0,bl=0;const C=48000/f;for(let L=C*.97;L<=C*1.03;L+=C/2000){let s=0;for(let i=0;i<5000;i++){const x=7200+i+L*4,j=x|0,q=x-j;s+=d[7200+i]*(d[j]*(1-q)+d[j+1]*q);}if(s>best){best=s;bl=L;}}return +(1200*Math.log2(C/bl)).toFixed(1);};
 for(const k of ['koto','flute','erhu'])for(const n of ['A3','D5','A5'])o.cents[k+n]=cents(await bounce(1,()=>{SND._newSong(1);SND.song.wet.disconnect();const f=BGM.n(n);k==='koto'?BGM.koto(f,0,.3):BGM[k](f,0,.9,.1);}),BGM.n(n));
 for(const k of ['tile','riichi','gong','fanfare'])o[k]=stat(await bounce(2,()=>SND[k]()),0,1);
 const v=UI.volBgm;UI.volBgm=0;o.zero=stat(await song('end',6));UI.volBgm=1;const m=UI.volMaster;UI.volMaster=1;o.max=stat(await song('end',20));UI.volBgm=v;UI.volMaster=m;return o;})];});
const R=Object.fromEntries(await Promise.all(jobs.map(j=>j())));await b.close();
console.log(JSON.stringify(R));
const o=R['他'];assert.deepEqual(o.beats,[]);for(const k in o.cents)assert(Math.abs(o.cents[k])<8,k+' '+o.cents[k]);
assert.equal(o.zero.pk,0);assert(o.max.pk<1);
for(const n of ['title','game','riichi','end'])assert(R[n].rms>-38&&R[n].rms<-22,n+' '+R[n].rms);
assert(R.game.rms<R.title.rms);console.log('ok  曲と音');})();
