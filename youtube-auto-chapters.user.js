// ==UserScript==
// @name         YouTube Auto Chapters
// @namespace    https://github.com/Dmitry5152/youtube-auto-chapters
// @version      1.1.1
// @description  Восстанавливает главы YouTube из таймкодов описания.
// @match        https://www.youtube.com/*
// @updateURL    https://raw.githubusercontent.com/Dmitry5152/youtube-auto-chapters/main/youtube-auto-chapters.user.js
// @downloadURL  https://raw.githubusercontent.com/Dmitry5152/youtube-auto-chapters/main/youtube-auto-chapters.user.js
// @grant        none
// @run-at       document-start
// ==/UserScript==
(() => {
  'use strict';
  const PREFIX = 'yac-';
  const parse = (raw) => {
    const found = new Map();
    let group = '';
    for (const line of String(raw || '').split(/\r?\n/)) {
      const s = line.trim();
      if (!s) continue;
      const m = s.match(/^(?:[-•*]\s*)?\[?((?:\d{1,3}:)?\d{1,3}:\d{2})\]?(?:\(https?:\/\/[^)]+\))?\s*(?:[-–—:|]\s*)?(.*)$/);
      if (!m) {
        if (s.length < 100 && /\p{Lu}/u.test(s) && s === s.toUpperCase() && !/https?:/i.test(s)) group = s;
        continue;
      }
      const bits = m[1].split(':').map(Number);
      if (bits.slice(1).some(n => n >= 60)) continue;
      const time = bits.reduce((a,b) => a*60+b, 0);
      const title = m[2].trim() || 'Фрагмент ' + m[1];
      if (!found.has(time)) found.set(time,{time,title,group});
    }
    return [...found.values()].sort((a,b)=>a.time-b.time);
  };
  const fmt = t => {const a=Math.floor(t/3600),b=Math.floor(t/60)%60,c=Math.floor(t)%60;return (a?a+':'+String(b).padStart(2,'0'):b)+':'+String(c).padStart(2,'0');};
  // Export only for the standalone Node parser tests; no browser global.
  if (typeof document === 'undefined') { if (typeof module !== 'undefined') module.exports={parse,fmt}; return; }
  const style = document.createElement('style');
  style.textContent = `
    #yac-markers{position:absolute;inset:0;pointer-events:none;z-index:35;overflow:visible}
    #yac-markers i{position:absolute;top:0;bottom:0;width:2px;background:#111;box-shadow:0 0 1px #fff;transform:translateX(-1px)}
    #yac-hover{position:absolute;bottom:48px;left:0;max-width:min(420px,80vw);padding:6px 10px;background:rgba(20,20,20,.96);color:white;border-radius:6px;white-space:normal;font:13px Arial,sans-serif;pointer-events:none;z-index:100;display:none;box-shadow:0 2px 6px #0006}
    #yac-panel{color:var(--yt-spec-text-primary,#eee);background:var(--yt-spec-badge-chip-background,rgba(128,128,128,.12));border-radius:12px;padding:12px;margin:12px 0;font:14px Roboto,Arial,sans-serif}
    #yac-panel button{font:inherit;color:inherit;background:transparent;border:0;border-radius:7px;cursor:pointer;padding:7px 9px;text-align:left}
    #yac-panel button:hover,#yac-panel button.yac-active{background:rgba(128,128,128,.25)}
    #yac-panel header{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    #yac-current{flex:1;min-width:120px;font-weight:600;overflow-wrap:anywhere}
    #yac-list{max-height:300px;overflow:auto;margin-top:8px}
    #yac-list button{display:block;width:100%;overflow-wrap:anywhere}
    #yac-list .yac-group{font-weight:bold;opacity:.72;padding:8px 9px 3px}
    #yac-search{box-sizing:border-box;width:100%;padding:7px 9px;margin:8px 0 0;border:1px solid #8886;border-radius:6px;background:transparent;color:inherit;font:inherit}
    #yac-panel [hidden]{display:none!important}
  `;
  function installStyle(){if(!style.isConnected && document.head)document.head.append(style);}
  let id='', chapters=[], signature='', player=null, bar=null, panel=null, markers=null, tip=null, rows=[], active=-2;
  let mouseMove=null,mouseLeave=null;
  const getId=()=>location.pathname==='/watch' ? new URLSearchParams(location.search).get('v') || '' : '';
  const getVideo=()=>player?.querySelector('video.html5-main-video') || player?.querySelector('video');
  const ad=()=>player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting');
  function rawDescription(videoId,p) {
    for(const source of [()=>p?.getPlayerResponse?.(),()=>window.ytInitialPlayerResponse]) {
      try {const d=source()?.videoDetails; if(d?.videoId===videoId && d.shortDescription) return d.shortDescription;} catch {}
    }
    const flexy=document.querySelector('ytd-watch-flexy');
    if (!flexy || flexy.getAttribute('video-id')!==videoId) return '';
    for(const sel of ['#description-inline-expander yt-attributed-string','#description-inline-expander #expanded','#description ytd-text-inline-expander','#description yt-formatted-string']) {
      const el=flexy.querySelector(sel); if(el?.textContent?.trim()) {const candidates=[el.innerText,el.textContent].filter(Boolean);return candidates.sort((a,b)=>parse(b).length-parse(a).length)[0];}
    }
    return '';
  }
  function indexAt(t) {let lo=0,hi=chapters.length;while(lo<hi){const mid=(lo+hi)>>1;if(chapters[mid].time<=t)lo=mid+1;else hi=mid;}return lo-1;}
  const diagnostic=[];
  function log(message, details={}) {
    const entry={time:new Date().toISOString(),message,...details};
    diagnostic.push(entry);if(diagnostic.length>100)diagnostic.shift();
    console.info('[YouTube Auto Chapters 1.1.1]',message,details);
  }
  function seek(t){
    const v=getVideo();if(!v||ad())return false;
    try {
      if(typeof player?.seekTo==='function') player.seekTo(t,true);
      else v.currentTime=t;
      return true;
    } catch(e) {
      try {v.currentTime=t;return true;}catch(err){log('seek failed',{error:String(err)});return false;}
    }
  }
  const consumedKeys=new Set();
  function shortcutDirection(e) {
    if(e.altKey||e.metaKey||e.isComposing)return 0;
    const k=e.code||e.key;
    if(e.ctrlKey&&!e.shiftKey&&(k==='ArrowRight'||k==='ArrowLeft'))return k==='ArrowRight'?1:-1;
    // Backup shortcuts in case the browser reserves Ctrl+Arrow.
    if(!e.ctrlKey&&e.shiftKey&&(k==='KeyL'||k==='KeyJ'||e.key.toLowerCase()==='l'||e.key.toLowerCase()==='j'))return k==='KeyL'||e.key.toLowerCase()==='l'?1:-1;
    return 0;
  }
  function chapterShortcut(e) {
    const k=e.code||e.key;
    if(e.type==='keyup'&&consumedKeys.delete(k)){
      e.preventDefault();e.stopImmediatePropagation();return;
    }
    const direction=shortcutDirection(e);
    if(!direction)return;
    const path=e.composedPath?.()||[e.target];
    if(path.some(el=>el instanceof Element&&(el.isContentEditable||el.matches('textarea, select, [role="textbox"], input:not([type="range"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]), [contenteditable]:not([contenteditable="false"])'))))return;
    if(!getId())return;
    if(!e.repeat)log('shortcut received',{key:e.key,code:e.code,event:e.type,chapters:chapters.length,video:getId()});
    // Refresh immediately if the page just changed or chapters arrived late.
    if(getId()!==id||!player?.isConnected||chapters.length<2)tick();
    const v=getVideo();
    if(getId()!==id||!player?.isConnected||!v||ad()||chapters.length<2||!Number.isFinite(v.currentTime)||!Number.isFinite(v.duration)){
      if(!e.repeat)log('shortcut unavailable',{chapters:chapters.length,player:!!player,ad:!!ad()});return;
    }
    e.preventDefault();e.stopImmediatePropagation();
    if(e.type==='keydown')consumedKeys.add(k);
    if(e.repeat)return;
    const i=indexAt(v.currentTime+0.1);
    const next=direction>0?i+1:Math.max(0,i-1);
    const c=chapters[next];
    if(c){const from=v.currentTime;const ok=seek(c.time);log('chapter seek',{from,to:c.time,ok});}
    else log('chapter boundary',{direction,index:i});
  }
  window.addEventListener('keydown',chapterShortcut,true);
  window.addEventListener('keyup',chapterShortcut,true);
  window.addEventListener('blur',()=>consumedKeys.clear());
  function detachBar(){if(bar&&mouseMove){bar.removeEventListener('mousemove',mouseMove);bar.removeEventListener('mouseleave',mouseLeave);}markers?.remove();tip?.remove();bar=markers=tip=mouseMove=mouseLeave=null;}
  function clear(){detachBar();panel?.remove();panel=null;rows=[];active=-2;chapters=[];signature='';}
  function nativeChapters(){return (player?.querySelectorAll('.ytp-chapters-container .ytp-chapter-hover-container').length||0)>1;}
  function attachBar(next,duration){detachBar();bar=next;markers=document.createElement('div');markers.id='yac-markers';tip=document.createElement('div');tip.id='yac-hover';bar.append(markers,tip);
    for(const c of chapters){if(c.time<=0||c.time>=duration)continue;const mark=document.createElement('i');mark.style.left=(100*c.time/duration)+'%';markers.append(mark);}
    mouseMove=e=>{if(ad()||nativeChapters())return;const r=bar.getBoundingClientRect();if(!r.width)return;const x=Math.max(0,Math.min(r.width,e.clientX-r.left));const i=indexAt(x/r.width*duration);if(i<0){tip.style.display='none';return;}const c=chapters[i];tip.textContent=fmt(c.time)+' — '+c.title;tip.style.display='block';tip.style.left=Math.max(0,Math.min(x-tip.offsetWidth/2,r.width-tip.offsetWidth))+'px';};
    mouseLeave=()=>{if(tip)tip.style.display='none';};bar.addEventListener('mousemove',mouseMove);bar.addEventListener('mouseleave',mouseLeave);
  }
  function button(label,title,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.title=title;b.addEventListener('click',fn);return b;}
  function buildPanel(host){panel?.remove();rows=[];active=-2;panel=document.createElement('section');panel.id='yac-panel';const header=document.createElement('header'),current=document.createElement('span');current.id='yac-current';current.textContent='Главы';header.append(current);
    const search=document.createElement('input');search.id='yac-search';search.type='search';search.placeholder='Поиск по главам…';search.hidden=true;
    const list=document.createElement('div');list.id='yac-list';list.hidden=true;
    const toggle=button('Главы ('+chapters.length+')','Показать список глав',()=>{list.hidden=!list.hidden;search.hidden=list.hidden;toggle.setAttribute('aria-expanded',String(!list.hidden));});toggle.setAttribute('aria-expanded','false');
    header.append(button('◀','Предыдущая глава (Ctrl + ←)',()=>{const v=getVideo();if(v)seek(chapters[Math.max(0,indexAt(v.currentTime)-1)].time);}),button('▶','Следующая глава (Ctrl + →)',()=>{const v=getVideo();if(v){const c=chapters[indexAt(v.currentTime)+1];if(c)seek(c.time);}}),toggle,button('Лог','Скопировать диагностику горячих клавиш',async()=>{const data=JSON.stringify({version:'1.1.1',video:id,chapters:chapters.length,events:diagnostic},null,2);try{await navigator.clipboard.writeText(data);log('diagnostic copied');}catch{window.prompt('Скопируйте диагностику:',data);}}));
    let group='';for(const c of chapters){if(c.group&&c.group!==group){group=c.group;const g=document.createElement('div');g.className='yac-group';g.textContent=group;list.append(g);}const b=button(fmt(c.time)+' — '+c.title,c.title,()=>seek(c.time));b.dataset.search=(c.group+' '+c.title+' '+fmt(c.time)).toLowerCase();list.append(b);rows.push(b);}
    search.addEventListener('input',()=>{const q=search.value.toLowerCase().trim();for(const b of rows)b.hidden=!b.dataset.search.includes(q);for(const g of list.querySelectorAll('.yac-group')){let n=g.nextElementSibling,visible=false;while(n&&!n.classList.contains('yac-group')){if(!n.hidden)visible=true;n=n.nextElementSibling;}g.hidden=!visible;}});
    panel.append(header,search,list);host.prepend(panel);
  }
  function tick(){installStyle();const nextId=getId();if(nextId!==id){clear();id=nextId;player=null;}if(!id)return;
    const p=document.getElementById('movie_player');if(!p)return;if(p!==player){clear();player=p;}
    const v=getVideo();if(!v||ad()){if(markers)markers.hidden=true;if(tip)tip.style.display='none';return;}
    const duration=v.duration;if(!Number.isFinite(duration)||duration<=0)return;
    const raw=rawDescription(id,p);if(!raw)return;
    const sig=id+'\n'+duration+'\n'+raw;
    if(sig!==signature){const next=parse(raw).filter(c=>c.time<duration);clear();signature=sig;if(next.length<2)return;chapters=next;log('chapters loaded',{count:chapters.length,video:id});}
    if(chapters.length<2)return;
    const nextBar=p.querySelector('.ytp-progress-bar-container');
    if(nextBar&&!nativeChapters()){if(nextBar!==bar||!markers?.isConnected)attachBar(nextBar,duration);markers.hidden=false;}else if(bar)detachBar();
    const host=document.querySelector('ytd-watch-flexy #below')||document.querySelector('ytd-watch-flexy #primary-inner');if(host&&!panel?.isConnected)buildPanel(host);
    const i=indexAt(v.currentTime);if(i!==active){active=i;const c=chapters[i];const cur=panel?.querySelector('#yac-current');if(cur)cur.textContent=c?fmt(c.time)+' — '+c.title:'До первой главы';rows.forEach((b,j)=>b.classList.toggle('yac-active',j===i));}
  }
  document.addEventListener('yt-navigate-start',()=>{clear();id='';player=null;});
  document.addEventListener('yt-navigate-finish',tick);
  setInterval(tick,500);tick();
})();
