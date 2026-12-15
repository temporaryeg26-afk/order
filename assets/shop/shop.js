/* TEMPORARY store layouts (10 themes). Loaded only when one of these themes is active.
   Reads products, colours, designs, stock and print placement from the site (Google Sheet). Never writes anything.
   Every piece opens a quick panel (colour, design, front/back, 20x20 / 30x30); "Customize & buy" opens the site's own customizer. */
(function(){
'use strict';
const BASE=((document.currentScript&&document.currentScript.src)||'assets/shop/shop.js').replace(/shop\.js.*$/,'');
const ROOT=BASE.replace(/assets\/shop\/$/,'');
const A=n=>ROOT+'assets/'+n;
const IDS=['ivory','maison','atelier','drop','broadcast','edition','swift','hyper','concept','index','sleek'];
const FONTS={ivory:'Playfair+Display:ital,wght@0,400;0,500;0,600;1,400&family=Inter:wght@400;500;600',maison:'Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Inter:wght@400;500;600',atelier:'Inter:wght@400;500;600;700',drop:'Archivo:wdth,wght@62..125,400..900',broadcast:'Manrope:wght@400;500;700;800',edition:'Bodoni+Moda:ital,opsz,wght@0,6..96,400;1,6..96,400&family=Manrope:wght@400;500;700',swift:'',hyper:'Archivo:wdth,wght@62..125,400..900&family=Inter:wght@400;500;600',concept:'Fraunces:ital,opsz,wght@0,9..144,300..600;1,9..144,300..600&family=Inter:wght@400;500;600',index:'IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600',sleek:'Jost:wght@300;400;500;600'};
let api=null,host=null,root=null,live=false,cleans=[],panel=null,lastFocus=null;
const ST=new Map(); /* per product: {c,d,side,ps} */

const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ar=()=>api&&api.lang()==='ar';
const L=(en,a)=>ar()&&a?a:en;
const lc=s=>String(s||'').toLowerCase();
function el(tag,cls,html,par){const e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;if(par)par.appendChild(e);return e}

/* ---------------- data ---------------- */
const P=()=>api.products();
const DS=()=>api.designs();
const liveD=()=>{const d=DS().filter(x=>!x.soldOut);return d.length?d:DS()};
function st(p){let s=ST.get(p.productId);if(!s){const ds=liveD();s={c:api.previewColor(p)||p.colors[0]||'',d:(ds[0]||{}).designId||'',side:'BACK',ps:20};ST.set(p.productId,s)}if(!p.colors.some(c=>lc(c)===lc(s.c)))s.c=p.colors[0]||'';return s}
const dById=id=>DS().find(d=>d.designId===id)||null;
function kind(p){const s=lc((p.productName||'')+' '+api.pName(p));if(/kid|child|junior/.test(s))return 'kids';if(/hood/.test(s))return 'hoodies';if(/crew|sweat/.test(s))return 'crewnecks';if(/long/.test(s))return 'long';return 'tees'}
const KINDS=[['all','All','الكل'],['tees','T-shirts','تيشيرتات'],['long','Long sleeve','كم طويل'],['crewnecks','Crewnecks','كرونك'],['hoodies','Hoodies','هوديز'],['kids','Kids','أطفال']];
function kindsPresent(){const h=new Set(P().map(kind));return KINDS.filter(k=>k[0]==='all'||h.has(k[0]))}
const money=p=>api.money(p.price,p.currency);
function stockLine(d){if(!d)return api.t('limitedRun');if(d.soldOut)return api.t('soldOut');const n=Number(d.remaining)||0,m=Number(d.productionLimit)||0;if(!api.showLeft(n))return L('Limited run · per design','كمية محدودة لكل تصميم');return m?api.t('designLeft',{n,m}):api.t('piecesLeft',{n})}
function editionLine(){const ds=DS(),lim=ds.map(d=>Number(d.productionLimit)||0),same=lim.length&&lim.every(x=>x&&x===lim[0]);const rem=ds.map(d=>Number(d.remaining)||0),rs=rem.every(x=>x===rem[0]),rm=Math.min(...rem);return same?(rs?L(`${ds.length} designs · ${rem[0]} of ${lim[0]} left of each · never restocked`,`${ds.length} تصميم · فاضل ${rem[0]} من ${lim[0]} من كل تصميم · مفيش إعادة إنتاج`):L(`${ds.length} designs · only ${rm} left · never restocked`,`${ds.length} تصميم · فاضل ${rm} بس · مفيش إعادة إنتاج`)):L('Limited pieces per design · never restocked','كمية محدودة لكل تصميم · مفيش إعادة إنتاج')}

/* ---------------- figure: one model from the mockup, with the design + logo placed by the customizer's own rows ---------------- */
const FS=1.25,FI=1199/1312,FO=(FS-FI)/2;/* customizer stage is 4:5 around the 1312x1199 mockup: convert its % to mockup % */
function layer(f,url,g,cls){if(!url||!g)return;const v2=f.parentNode&&f.parentNode.classList.contains('v2');g=v2?Object.assign({},g,{height:(g.height||g.width)*0.8}):Object.assign({},g,{top:((g.top/100)*FS-FO)/FI*100,height:(g.height||g.width)*FS/FI});const a=el('div','sp-a '+(cls||''),'<img alt="" draggable="false">',f);Object.assign(a.style,{width:g.width+'%',height:(g.height||g.width)+'%',left:g.left+'%',top:g.top+'%',opacity:g.opacity==null?1:g.opacity,transform:`translate(-50%,-50%) rotate(${g.rotation||0}deg)`});a.firstChild.src=url}
function fig(p,o){o=o||{};const s=st(p),f=el('div','sp-fig'+(o.cls?' '+o.cls:''));f.innerHTML='<div class="sp-in"><img class="sp-b" alt="" draggable="false" loading="lazy" decoding="async"></div>';paintFig(f,p,o);return f}
function paintFig(f,p,o){o=o||{};const s=st(p),c=o.c||s.c,view=o.view||s.side,d=o.d===undefined?dById(s.d):o.d,ps=o.ps||s.ps,inn=f.firstChild,b=inn.firstChild,m=api.mockup(p,c);if(b.getAttribute('src')!==m)b.src=m;f.classList.toggle('v2',/\/mockups\/v2\//.test(m));window.tmpTone&&tmpTone(f,c);b.alt=api.pName(p)+(c?' · '+api.cName(c):'');
 inn.classList.toggle('bk',view==='BACK');inn.querySelectorAll('.sp-a').forEach(x=>x.remove());const side=s.side;
if(o.plain)return;
 if(d)layer(inn,api.art(d,side)||api.art(d,'FRONT'),api.placement(p.productId,c,'DESIGN',d.designId,side,ps),'ds');layer(inn,api.logoUrl(),api.placement(p.productId,c,'LOGO','',side==='FRONT'?'BACK':'FRONT',api.logoCm()),'lg')}

/* ---------------- product card ---------------- */
function swatches(p,on,par,big){const s=st(p),w=el('div','sp-sw'+(big?' big':''),null,par);p.colors.forEach(c=>{const b=el('button',lc(c)===lc(s.c)?'on':'',null,w);b.type='button';b.style.setProperty('--c',api.hex(c));b.title=api.cName(c);b.setAttribute('aria-label',api.cName(c));b.onclick=e=>{e.stopPropagation();s.c=c;[...w.children].forEach(x=>x.classList.toggle('on',x===b));on(c)}});return w}
function card(p,o){o=o||{};const a=el('article','sp-card'+(o.cls?' '+o.cls:''));a.tabIndex=0;a.setAttribute('role','button');a.setAttribute('aria-label',api.pName(p)+' · '+money(p));
 const ph=el('div','sp-ph',null,a);const f=fig(p,{view:o.view});ph.appendChild(f);if(o.num)el('span','sp-num',String(o.num).padStart(2,'0'),ph);
 const meta=el('div','sp-meta',null,a);el('div','sp-nm',`<b>${esc(api.pName(p))}</b><span>${esc(money(p))}</span>`,meta);
 if(o.sw!==false&&p.colors.length>1)swatches(p,()=>paintFig(f,p,{view:o.view}),meta);
 if(o.quick){const q=el('button','sp-quick',esc(L('Choose','اختار')),meta);q.type='button'}
 const go=()=>openPanel(p);a.onclick=go;a.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}};a._f=f;a._p=p;return a}

/* ---------------- quick panel ---------------- */
function openPanel(p){closePanel(true);lastFocus=document.activeElement;const s=st(p);let view=s.side;
 const ov=el('div','sp-ov',null,document.body);ov.setAttribute('role','dialog');ov.setAttribute('aria-modal','true');ov.setAttribute('aria-label',api.pName(p));ov.dataset.th=api.theme();ov.dir=ar()?'rtl':'ltr';
 const sh=el('div','sp-sheet',null,ov);const x=el('button','sp-x','<span aria-hidden="true">×</span>',sh);x.type='button';x.setAttribute('aria-label',L('Close','إغلاق'));
 const vis=el('div','sp-vis',null,sh),f=fig(p,{view,cls:'lg'});vis.appendChild(f);const flip=el('div','sp-flip',null,vis);
 const info=el('div','sp-info',null,sh);
 const draw=()=>{paintFig(f,p,{view});[...flip.children].forEach(b=>b.classList.toggle('on',b.dataset.v===view));const d=dById(s.d);
  info.innerHTML=`<span class="sp-k">${esc(d?api.dName(d):'')}${d?' · ':''}${esc(stockLine(d))}</span><h3>${esc(api.pName(p))}</h3><div class="sp-price">${esc(money(p))}</div>`;
  if(p.colors.length){const r=el('div','sp-row',`<label>${esc(L('Colour','اللون'))} · <b>${esc(api.cName(s.c))}</b></label>`,info);swatches(p,()=>draw(),r,true)}
  if(DS().length){const r=el('div','sp-row',`<label>${esc(L('Design','التصميم'))}</label>`,info),w=el('div','sp-dz',null,r);DS().forEach(dd=>{const u=api.art(dd,'FRONT')||api.art(dd,'BACK'),b=el('button',dd.designId===s.d?'on':'',(u?`<img src="${esc(u)}" alt="" loading="lazy" decoding="async">`:'')+`<span>${esc(api.dName(dd))}</span>`,w);b.type='button';b.disabled=!!dd.soldOut;b.onclick=()=>{s.d=dd.designId;view=s.side;draw()}})}
  const r2=el('div','sp-row sp-two',null,info);
  const seg=(lab,key,opts)=>{const g=el('div','',`<label>${esc(lab)}</label>`,r2),w=el('div','sp-seg',null,g);opts.forEach(([v,t])=>{const b=el('button',String(s[key])===String(v)?'on':'',esc(t),w);b.type='button';b.onclick=()=>{s[key]=key==='ps'?Number(v):v;if(key==='side')view=v;draw()}})};
  seg(L('Design placement','مكان التصميم'),'side',[['FRONT',L('Front','قدّام')],['BACK',L('Back','ضهر')]]);
  seg(L('Print size','مقاس الطباعة'),'ps',[[20,'20 × 20 cm'],[30,'30 × 30 cm']]);
  el('p','sp-note',esc(L('The logo goes on the other side.','اللوجو بيتطبع على الناحية التانية.')),info);
  const acts=el('div','sp-acts',null,info);const buy=el('button','sp-buy',esc(L('Customize & buy','خصّص واشتري')),acts);buy.type='button';buy.disabled=!!(d&&d.soldOut);
  buy.onclick=()=>{const pid=p.productId,did=s.d,sd=s.side,ps=s.ps,c=s.c;closePanel();api.open(pid,did,sd,ps,c)};
  const det=el('a','sp-det',esc(L('Full details','كل التفاصيل')),acts);det.href='#/product/'+encodeURIComponent(p.productId);det.onclick=()=>closePanel()};
 [['FRONT',L('Front view','قدّام')],['BACK',L('Back view','ضهر')]].forEach(([v,t])=>{const b=el('button','',esc(t),flip);b.type='button';b.dataset.v=v;b.onclick=()=>{view=v;draw()}});
 draw();ov.onclick=e=>{if(e.target===ov)closePanel()};x.onclick=()=>closePanel();
 const key=e=>{if(e.key==='Escape')closePanel();if(e.key==='Tab'){const q=[...sh.querySelectorAll('button:not([disabled]),a[href]')];if(!q.length)return;const i=q.indexOf(document.activeElement);if(e.shiftKey&&(i<=0)){e.preventDefault();q[q.length-1].focus()}else if(!e.shiftKey&&i===q.length-1){e.preventDefault();q[0].focus()}}};
 document.addEventListener('keydown',key);panel={ov,key};document.documentElement.classList.add('sp-lock');requestAnimationFrame(()=>{ov.classList.add('on');x.focus({preventScroll:true})});
 if(api.track)try{api.track(p)}catch(_){}}
function closePanel(now){if(!panel)return;const {ov,key}=panel;panel=null;document.removeEventListener('keydown',key);document.documentElement.classList.remove('sp-lock');if(now){ov.remove();return}ov.classList.remove('on');setTimeout(()=>ov.remove(),380);if(lastFocus&&lastFocus.focus)try{lastFocus.focus({preventScroll:true})}catch(_){}}

/* ---------------- shared bits ---------------- */
function reveal(){if(matchMedia('(prefers-reduced-motion: reduce)').matches||!('IntersectionObserver'in window)){root.querySelectorAll('.rv').forEach(x=>x.classList.add('in'));return}const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{rootMargin:'0px 0px -8% 0px'});root.querySelectorAll('.rv').forEach(x=>io.observe(x));cleans.push(()=>io.disconnect())}
const drop=()=>esc(api.dropLabel()||'Drop 01');
function head(par,kick,title,sub,cls){return el('header','sp-head rv'+(cls?' '+cls:''),`${kick?`<span class="sp-kick">${kick}</span>`:''}<h2>${title}</h2>${sub?`<p>${sub}</p>`:''}`,par)}
function grid(par,list,o){const g=el('div','sp-grid'+(o&&o.cls?' '+o.cls:''),null,par);list.forEach((p,i)=>{const c=card(p,Object.assign({},o||{},{num:o&&o.num?i+1:0}));c.classList.add('rv');c.style.transitionDelay=(i%4)*60+'ms';g.appendChild(c)});return g}
function filters(par,onChange){const bar=el('div','sp-filters rv',null,par),chips=el('div','sp-chips',null,bar);let k='all',c='';
 kindsPresent().forEach(([id,en,a])=>{const b=el('button',id==='all'?'on':'',esc(L(en,a)),chips);b.type='button';b.onclick=()=>{k=id;[...chips.children].forEach(x=>x.classList.toggle('on',x===b));onChange(k,c)}});
 const cols=[...new Map(P().flatMap(p=>p.colors).map(x=>[lc(x),x])).values()];if(cols.length>1){const w=el('div','sp-cf',null,bar);cols.forEach(col=>{const b=el('button','',null,w);b.type='button';b.style.setProperty('--c',api.hex(col));b.title=api.cName(col);b.setAttribute('aria-label',api.cName(col));b.onclick=()=>{c=c===col?'':col;[...w.children].forEach(x=>x.classList.toggle('on',x===b&&c));onChange(k,c)}})}return bar}
function applyFilter(g,k,c){[...g.children].forEach(cd=>{const p=cd._p,ok=(k==='all'||kind(p)===k)&&(!c||p.colors.some(x=>lc(x)===lc(c)));cd.hidden=!ok;if(ok&&c){st(p).c=p.colors.find(x=>lc(x)===lc(c));paintFig(cd._f,p);const sw=cd.querySelector('.sp-sw');if(sw)[...sw.children].forEach((b,i)=>b.classList.toggle('on',lc(p.colors[i])===lc(c)))}})}
function bigImg(par,src,cls,alt){const f=el('figure','sp-img rv'+(cls?' '+cls:''),`<img src="${esc(src)}" alt="${esc(alt||'')}" loading="lazy" decoding="async">`,par);return f}
function statement(par,cls){return el('section','sp-state rv'+(cls?' '+cls:''),`<p>${esc(L('Same mindset. Different generation.','نفس العقلية. جيل مختلف.'))}</p><span>TEMPORARY™ · ${drop()}</span>`,par)}
function editionBlock(par){const ds=DS();const s=el('section','sp-ed rv',`<span class="sp-kick">${drop()}</span><h2>${esc(L('The edition','الإصدار'))}</h2><p>${esc(editionLine())}</p>`,par);const w=el('div','sp-edd',null,s);ds.forEach(d=>{const u=api.art(d,'FRONT')||api.art(d,'BACK');el('div','',`${u?`<img src="${esc(u)}" alt="" loading="lazy">`:''}<b>${esc(api.dName(d))}</b><span>${esc(stockLine(d))}</span>`,w)});return s}

/* ================= the 10 layouts ================= */
const LAY={};
/* 1 MAISON — after Prestige: one huge image per screen, generous space, quiet type */
LAY.maison=r=>{
 const h=el('section','sp-hero mz-hero',`<img src="${esc(A('heroes/main.webp'))}" alt="" fetchpriority="high"><div class="mz-cap rv"><span class="sp-kick">${drop()}</span><h1>${esc(L('Everything is temporary.','كل حاجة مؤقتة.'))}</h1><p>${esc(editionLine())}</p><a class="sp-link" href="#mzPieces">${esc(L('Discover the pieces','اكتشف القطع'))}</a></div>`,r);
 const sp=el('section','mz-split',null,r);bigImg(sp,A('cine/vault-in.webp'),'mz-tall');el('div','mz-copy rv',`<span class="sp-kick">${esc(L('The house','البيت'))}</span><h2>${esc(L('Made to order. Made to last.','بيتعمل مخصوص ليك. ويعيش معاك.'))}</h2><p>${esc(L('Every piece is printed after you order it, in the design, placement and size you choose. Limited pieces per design, never restocked.','كل قطعة بتتطبع بعد ما تطلبها، بالتصميم والمكان والمقاس اللي تختاره. كمية محدودة لكل تصميم ومفيش إعادة إنتاج.'))}</p>`,sp);
 const s=el('section','sp-sec',null,r);s.id='mzPieces';head(s,drop(),esc(L('The pieces','القطع')));grid(s,P(),{cls:'mz-grid',sw:true});
 const lb=el('section','mz-look',null,r);bigImg(lb,A('cine/mirror.webp'));bigImg(lb,A('cine/fitting.webp'));
 statement(r,'mz-state');
};
/* 2 ATELIER — after Symmetry: organised merchandising, filters, swatches */
LAY.atelier=r=>{
 const s=el('section','sp-sec at-sec',null,r);head(s,drop(),esc(L('Shop the collection','تسوّق المجموعة')),esc(editionLine()));
 let g;filters(s,(k,c)=>applyFilter(g,k,c));g=grid(s,P(),{cls:'at-grid'});
 editionBlock(r);
};
/* 3 DROP — after Impulse: a shoppable hero, then the drop */
LAY.drop=r=>{
 const h=el('section','dr-hero',`<img class="dr-bg" src="${esc(A('cine/runway.webp'))}" alt=""><div class="dr-shade"></div><div class="dr-t rv"><span class="sp-kick">${drop()}</span><h1>${esc(L('Shop the look','اختار اللوك'))}</h1><p>${esc(L('Tap a piece to choose your design.','اضغط على أي قطعة واختار تصميمك.'))}</p></div>`,r);
 const line=el('div','dr-line',null,h);const ps=P().slice(0,Math.min(4,P().length));ps.forEach((p,i)=>{const w=el('button','dr-m',null,line);w.type='button';w.setAttribute('aria-label',api.pName(p));w.appendChild(fig(p,{view:'FRONT'}));el('span','dr-pin','<i>+</i><em>'+esc(api.pName(p))+' · '+esc(money(p))+'</em>',w);w.onclick=()=>openPanel(p);w.style.setProperty('--i',i)});
 const st2=el('section','dr-stats rv',`<div><b>${DS().length}</b><span>${esc(L('designs','تصميم'))}</span></div><div><b>${esc(String(Math.min(...DS().map(d=>Number(d.remaining)||0))||'—'))}</b><span>${esc(L('pieces left','قطعة فاضلة'))}</span></div><div><b>0</b><span>${esc(L('restocks','إعادة إنتاج'))}</span></div>`,r);
 const s=el('section','sp-sec',null,r);head(s,'',esc(L('The drop','الدروب')));grid(s,P(),{cls:'dr-grid'});
};
/* 4 BROADCAST — after Broadcast: fast shopping in swipeable rows, one tap to choose */
LAY.broadcast=r=>{
 const h=el('section','bc-top rv',`<span class="sp-kick">${drop()}</span><h1>${esc(L('New this drop','الجديد في الدروب'))}</h1><p>${esc(editionLine())}</p>`,r);
 kindsPresent().filter(k=>k[0]!=='all').forEach(([id,en,a])=>{const list=P().filter(p=>kind(p)===id);if(!list.length)return;const s=el('section','bc-row rv',`<div class="bc-h"><h2>${esc(L(en,a))}</h2><span>${list.length} ${esc(L(list.length>1?'pieces':'piece','قطعة'))}</span></div>`,r);const tr=el('div','bc-track',null,s);list.forEach(p=>tr.appendChild(card(p,{quick:true})))});
 editionBlock(r);
};
/* 5 THE EDITION — after Be Yours: every piece told as a story */
LAY.edition=r=>{
 el('section','ed-top rv',`<span class="sp-kick">${drop()}</span><h1>${esc(L('The Edition','الإصدار'))}</h1><p>${esc(editionLine())}</p>`,r);
 const nav=el('nav','ed-nav',null,r);nav.setAttribute('aria-label',L('Pieces','القطع'));
 P().forEach((p,i)=>{const id='ed-'+i;const a=el('a','',esc(api.pName(p)),nav);a.href='#'+id;a.onclick=e=>{e.preventDefault();document.getElementById(id).scrollIntoView({behavior:'smooth',block:'start'})};
  const d=dById(st(p).d),u=d?(api.art(d,'FRONT')||api.art(d,'BACK')):'';
  const ch=el('article','ed-ch',null,r);ch.id=id;
  const a1=el('div','ed-a rv',null,ch);a1.appendChild(fig(p,{view:'BACK'}));el('span','ed-cap',esc(L('The design · on the back','التصميم · على الضهر')),a1);
  const tx=el('div','ed-b rv',`<span class="sp-kick">N°${String(i+1).padStart(2,'0')}</span><h2>${esc(api.pName(p))}</h2><div class="sp-price">${esc(money(p))}</div>
   <dl><div><dt>${esc(L('The design','التصميم'))}</dt><dd>${esc(d?api.dName(d):'—')}${u?`<img src="${esc(u)}" alt="" loading="lazy" decoding="async">`:''}</dd></div><div><dt>${esc(L('The fit','القَصّة'))}</dt><dd>${esc(/oversized/i.test(p.productName)?L('Oversized, dropped shoulders','أوفر سايز، كتف نازل'):L('Regular fit','قَصّة عادية'))}</dd></div><div><dt>${esc(L('The colours','الألوان'))}</dt><dd>${p.colors.map(c=>esc(api.cName(c))).join(' · ')}</dd></div><div><dt>${esc(L('The edition','الإصدار'))}</dt><dd>${esc(stockLine(d))}</dd></div></dl>`,ch);
  const b=el('button','sp-buy',esc(L('Choose your piece','اختار قطعتك')),tx);b.type='button';b.onclick=()=>openPanel(p);
  const a2=el('div','ed-c rv',null,ch);a2.appendChild(fig(p,{view:'FRONT'}));el('span','ed-cap',esc(L('The fit · front','القَصّة · قدّام')),a2)});
};
/* 6 SWIFT — after Enterprise: the lightest, fastest store for Instagram traffic */
LAY.swift=r=>{
 el('section','sw-top',`<h1>${drop()}</h1><p>${esc(editionLine())}</p>`,r);
 const s=el('section','sp-sec sw-sec',null,r);let g;filters(s,(k,c)=>applyFilter(g,k,c));g=grid(s,P(),{cls:'sw-grid',sw:false});
};
/* 7 HYPER — after Hyper: bold type, numbered index, strict grid */
LAY.hyper=r=>{
 el('section','hy-top rv',`<span class="sp-kick">TEMPORARY™ / ${drop()}</span><h1>${esc(L('Not for','مش')).toUpperCase()}<br>${esc(L('everyone.','لأي حد.')).toUpperCase()}</h1><p>${esc(editionLine())}</p>`,r);
 const ix=el('ol','hy-index rv',null,r);P().forEach((p,i)=>{const li=el('li','',`<span>${String(i+1).padStart(2,'0')}</span><b>${esc(api.pName(p))}</b><em>${esc(money(p))}</em>`,ix);li.tabIndex=0;li.onclick=()=>openPanel(p);li.onkeydown=e=>{if(e.key==='Enter')openPanel(p)}});
 const s=el('section','sp-sec',null,r);grid(s,P(),{cls:'hy-grid',num:true});
};
/* 8 CONCEPT — after Concept: editorial mosaic mixing rooms and pieces */
LAY.concept=r=>{
 el('section','co-top rv',`<span class="sp-kick">${drop()}</span><h1><i>${esc(L('Temporary','مؤقت'))}</i> ${esc(L('people,','ناس،'))}<br>${esc(L('bolder today.','أجرأ النهارده.'))}</h1>`,r);
 const m=el('section','co-mosaic',null,r);const rooms=['cine/rooftop.webp','cine/metro.webp','cine/darkroom.webp','cine/museum.webp'];let ri=0;
 P().forEach((p,i)=>{if(i%3===1&&ri<rooms.length){const f=bigImg(m,A(rooms[ri++]),'co-room');if(ri===1)el('figcaption','',esc(L('Opening night · Cairo','ليلة الافتتاح · القاهرة')),f)}const c=card(p);c.classList.add('rv');if(i%4===0)c.classList.add('co-wide');m.appendChild(c)});
 statement(r,'co-state');
};
/* 9 INDEX — after Eurus: every piece in every colour, at a glance */
LAY.index=r=>{
 el('section','ix-top rv',`<span class="sp-kick">${drop()} · INDEX</span><h1>${esc(L('Every piece, every colour.','كل قطعة، بكل لون.'))}</h1><p>${esc(editionLine())}</p>`,r);
 const t=el('section','ix-list',null,r);
 P().forEach((p,i)=>{const row=el('div','ix-row rv',`<div class="ix-h"><span>${String(i+1).padStart(2,'0')}</span><b>${esc(api.pName(p))}</b><em>${esc(money(p))}</em></div>`,t);const w=el('div','ix-cols',null,row);
  p.colors.forEach(c=>{const b=el('button','ix-c',null,w);b.type='button';b.setAttribute('aria-label',api.pName(p)+' · '+api.cName(c));b.appendChild(fig(p,{c,view:'FRONT',d:null}));el('span','',`<i style="--c:${esc(api.hex(c))}"></i>${esc(api.cName(c))}`,b);b.onclick=()=>{st(p).c=c;openPanel(p)}})});
};
/* 10 SLEEK — after Sleek: one piece fills the screen; swipe to the next */
LAY.sleek=r=>{
 const deck=el('section','sl-deck',null,r);deck.setAttribute('aria-label',L('Pieces','القطع'));const dots=el('div','sl-dots',null,r);
 P().forEach((p,i)=>{const sl=el('div','sl-slide',null,deck);sl.appendChild(fig(p,{view:'BACK'}));el('div','sl-t',`<span>${String(i+1).padStart(2,'0')} / ${String(P().length).padStart(2,'0')}</span><h2>${esc(api.pName(p))}</h2><p>${esc(money(p))}</p>`,sl);const b=el('button','sp-buy',esc(L('Choose','اختار')),sl.lastChild);b.type='button';b.onclick=()=>openPanel(p);
  const d=el('button','',null,dots);d.type='button';d.setAttribute('aria-label',api.pName(p));d.onclick=()=>sl.scrollIntoView({behavior:'smooth',block:'nearest',inline:'start'})});
 const set=()=>{const i=Math.round(deck.scrollLeft/Math.max(1,deck.clientWidth))*(ar()?-1:1);[...dots.children].forEach((d,j)=>d.classList.toggle('on',j===Math.abs(i)))};deck.addEventListener('scroll',set,{passive:true});set();
 el('p','sl-hint',esc(L('Swipe · tap Choose','اسحب · اضغط اختار')),r);
};

/* ================= IVORY — quiet luxury (default look) ================= */
const IV=n=>ROOT+'assets/ivory/'+n+'.webp';
function ivRoute(){return /^#\/shop/.test(location.hash)?'shop':'home'}
function ivCounter(d){if(!d)return '';const m=Number(d.productionLimit)||0,n=Math.max(0,Number(d.remaining)||0);if(!m)return '';if(d.soldOut||n<=0)return `<div class="iv-cnt so">${esc(L('Sold out. Never restocked.','خلصت. مش هتتعمل تاني.'))}</div>`;
 return `<div class="iv-cnt"><span>${esc(L(`${n} of ${m} left in this design`,`فاضل ${n} من ${m} في التصميم ده`))}</span><i style="--p:${Math.round(n/m*100)}%"></i></div>`}
function ivTile(p,r){const s=st(p),a=el('a','iv-tile',null,r);a.href='#/product/'+encodeURIComponent(p.productId);const f=fig(p,{view:'FRONT',plain:true,cls:'iv-fig'});a.appendChild(f);
 const cs=p.colors||[];el('div','iv-tm',`<b>${esc(api.pName(p))}</b><span>${esc(money(p))}</span>`,a);
 const dots=el('div','iv-dots',null,a);cs.forEach(c=>{const b=el('button','',null,dots);b.type='button';b.style.setProperty('--c',api.hex(c));b.title=api.cName(c);b.setAttribute('aria-label',api.cName(c));if(lc(c)===lc(s.c))b.classList.add('on');
  b.onclick=e=>{e.preventDefault();e.stopPropagation();s.c=c;paintFig(f,p,{view:'FRONT',plain:true});dots.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b))}});return a}
function ivShop(r){el('div','iv-sh',`<h1 class="iv-h">${esc(L('The collection','الكولكشن'))}</h1>`,r);const bar=el('div','iv-chips',null,r),grid=el('div','iv-grid',null,r);
 const ks=[['all','All','الكل'],['hoodies','Hoodies','هوديز'],['crewnecks','Crewnecks','كرونك'],['tees','T-shirts','تيشيرتات'],['kids','Kids','أطفال']].filter(k=>k[0]==='all'||P().some(p=>kind(p)===k[0]));let cur='all';
 const draw=()=>{grid.innerHTML='';P().filter(p=>cur==='all'||kind(p)===cur).forEach(p=>ivTile(p,grid))};
 ks.forEach(k=>{const b=el('button',k[0]===cur?'on':'',esc(L(k[1],k[2])),bar);b.type='button';b.onclick=()=>{cur=k[0];bar.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));draw()}});draw()}
function ivHome(r){const ds=DS();
 const hero=el('section','iv-hero',`<img src="${IV('hero-01-home-couple-green-white-hoodies')}" alt="${esc(L('Two people in TEMPORARY hoodies in old Cairo','اتنين لابسين هوديز TEMPORARY في القاهرة القديمة'))}" fetchpriority="high"><div class="iv-hc"><h1>${esc(L('Everything is temporary.','كل حاجة مؤقتة.'))}<em>${esc(L('Own the moment.','عيش اللحظة.'))}</em></h1><i class="iv-rule"></i><div class="iv-dc" id="ivDc"></div></div>`,r);
 const dc=hero.querySelector('#ivDc');ds.slice(0,2).forEach(d=>{const c=el('div','iv-card',`<h3>${esc(api.dName(d))}</h3><img src="${esc(api.art(d,'BACK')||api.art(d,'FRONT')||'')}" alt="${esc(api.dName(d))}" loading="eager">${ivCounter(d)}`,dc);const b=el('a','iv-btn',esc(L('Shop this design →','تسوق التصميم ←')),c);b.href='#/shop?design='+encodeURIComponent(d.designId)});
 el('section','iv-trust',[['M3 7h18v10H3zM7 11h4','Pay online, free delivery · or cash on delivery','ادفع أونلاين والتوصيل مجاني · أو كاش عند الاستلام'],['M3 7h11v8H3zM14 10h4l3 3v2h-7M6 18a1.5 1.5 0 1 0 0-.1M17 18a1.5 1.5 0 1 0 0-.1','Made to order, delivered within up to 8 working days','بيتعمل مخصوص ليك، ويوصل خلال ٨ أيام عمل كحد أقصى'],['M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9 12l2 2 4-4','Exchange and defects policy','سياسة الاستبدال والعيوب']].map(x=>`<div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${x[0]}"/></svg><span>${esc(L(x[1],x[2]))}</span></div>`).join(''),r);
 [['hero-02-back-keep-it-real-black-hoodie',/keep/i],['hero-03-back-too-smart-green-hoodie',/smart/i]].forEach(([im,rx],i)=>{const d=ds.find(x=>rx.test(x.designName||''));if(!d)return;const s=el('section','iv-story'+(i?' rev':''),`<figure><img src="${IV(im)}" alt="${esc(api.dName(d))}" loading="lazy"><figcaption>${esc(L('Created visual','صورة توضيحية'))}</figcaption></figure><div><span class="iv-k">${esc(L('Design 0'+(i+1),'تصميم 0'+(i+1)))}</span><h2>${esc(api.dName(d))}</h2><a class="iv-btn" href="#/shop?design=${encodeURIComponent(d.designId)}">${esc(L('Shop this design →','تسوق التصميم ←'))}</a></div>`,r)});
 el('section','iv-band',`<img src="${IV('hero-05-detail-chest-patch-brown-fabric')}" alt="${esc(L('TEMPORARY patch on the chest','باتش TEMPORARY على الصدر'))}" loading="lazy"><div><span class="iv-k">${esc(L('The detail','التفصيلة'))}</span><h2>${esc(L('A small mark on the chest. The story on the back.','علامة صغيرة على الصدر. والحكاية على الضهر.'))}</h2><p>${esc(L('Your design is printed on the back. The TEMPORARY patch sits on the front left chest.','التصميم بيتطبع على الضهر، وباتش TEMPORARY على الصدر من الشمال.'))}</p></div>`,r);
 el('section','iv-founder',`<span class="iv-k" style="color:#c9a07a">${esc(L('Founder · Drop 01','Founder · دروب 01'))}</span><h2 style="color:#f1e7d7;margin:12px 0 30px;font-size:clamp(28px,3.4vw,44px);line-height:1.12">${esc(L('Buy from Drop 01. Become a Founder.','اشتري من دروب 01. وبقيت Founder.'))}</h2><ul>${[[L('Your own serial number and authenticity card','رقم تسلسلي وكارت أصالة باسمك'),'M4 6h16v12H4zM8 10h8M8 14h5'],[L('Your pieces saved in your private collection','قطعك محفوظة في مجموعتك الخاصة'),'M4 5h16v14H4zM4 9h16'],[L('First to see the next drop','أول ناس تشوف الدروب الجاية'),'M12 4v8l5 3M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18'],[L('A birthday surprise from us','مفاجأة مننا في عيد ميلادك'),'M4 11h16v9H4zM12 11v9M4 11l2-4h12l2 4M12 7c-2-3-5-3-5-1s3 1 5 1c2 0 5 1 5-1s-3-2-5 1']].map(x=>`<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${x[1]}"/></svg><span>${esc(x[0])}</span></li>`).join('')}</ul><a class="iv-btn" href="#/shop">${esc(L('Shop Drop 01 →','تسوق دروب 01 ←'))}</a>`,r);
 {const sec=el('section','iv-worn',`<span class="iv-k">${esc(L('Worn in Cairo','متلبسة في القاهرة'))}</span><h2>${esc(L('Our ambassadors','سفراء TEMPORARY'))}</h2><div class="iv-vids"></div>`,r);const vs=sec.querySelector('.iv-vids');
  [['carolina','Carolina'],['tarek','Tarek']].forEach(([f,n])=>{el('figure','iv-vid',`<video preload="none" playsinline muted loop autoplay controls poster="${ROOT}assets/ivory/amb/${f}.webp" aria-label="${esc(n)}"><source src="${ROOT}assets/ivory/amb/${f}.mp4" type="video/mp4"></video><figcaption><b>${esc(n)}</b> · ${esc(L('Ambassador. Received the piece as a gift from TEMPORARY.','سفير. القطعة وصلته هدية من TEMPORARY.'))}</figcaption>`,vs)})}
 {const w=r.querySelector('.iv-worn'),tr=r.querySelector('.iv-trust');if(w&&tr)tr.after(w);if(w&&'IntersectionObserver' in window){const io=new IntersectionObserver(es=>es.forEach(e=>{const v=e.target;if(e.isIntersecting){v.preload='auto';v.play&&v.play().catch(()=>{})}else v.pause&&v.pause()}),{threshold:.35});w.querySelectorAll('video').forEach(v=>io.observe(v))}}
 {const rv=(api.reviews&&api.reviews())||[];if(rv.length>=3){const sec=el('section','iv-rv',`<span class="iv-k">${esc(L('Reviews','التقييمات'))}</span><h2>${esc(L('Words from the first wearers','كلام أول ناس لبسوها'))}</h2><div class="iv-rvl"></div>`,r);sec.querySelector('.iv-rvl').innerHTML=rv.slice(0,6).map(api.rvCard).join('');el('a','iv-btn ghost',esc(L('Read all '+rv.length+' reviews →','اقرا كل التقييمات ('+rv.length+') ←')),sec).href='#/reviews'}}
 el('section','iv-about',`<img src="${IV('hero-04-rooftop-sunset-duo')}" alt="${esc(L('Cairo rooftop at sunset','سطح في القاهرة وقت الغروب'))}" loading="lazy"><div><span class="iv-k">${esc(L('Cairo roots','من القاهرة'))}</span><h2>${esc(L('Made in Cairo. 200 pieces per design. Never restocked.','معمول في القاهرة. ٢٠٠ قطعة لكل تصميم. مش هيتعمل تاني.'))}</h2><a class="iv-btn ghost" href="#/about">${esc(L('Our story →','حكايتنا ←'))}</a></div>`,r)}
LAY.ivory=r=>{if(ivRoute()==='shop')ivShop(r);else ivHome(r)};

/* ================= shell ================= */
let cssP=null;
function ensure(id){if(!cssP)cssP=new Promise(ok=>{const l=document.createElement('link');l.rel='stylesheet';l.href=BASE+'shop.css?v=8';l.onload=ok;l.onerror=ok;document.head.appendChild(l);setTimeout(ok,4000)});
 const f=FONTS[id];if(f&&!document.getElementById('spf-'+id)){const l=document.createElement('link');l.id='spf-'+id;l.rel='stylesheet';l.href='https://fonts.googleapis.com/css2?family='+f+'&display=swap';document.head.appendChild(l)}return cssP}
function unmount(){closePanel(true);cleans.forEach(f=>{try{f()}catch(_){}});cleans=[];if(root){root.remove();root=null}live=false}
function mount(id,a,h){if(!LAY[id]||!a||!h)return false;unmount();api=a;host=h;if(!P().length)return false;live=true;const tok={};mount._t=tok;
 ensure(id).then(()=>{if(!live||mount._t!==tok||!h.isConnected)return;try{root=el('div','sp-root sp-'+id,null,h);root.dir=ar()?'rtl':'ltr';LAY[id](root);reveal()}catch(e){console.error('shop',e);unmount();h.dispatchEvent(new Event('cinefail'))}});return true}
window.TemporaryShop={ids:IDS,has:id=>!!LAY[id],mount,unmount,ensure,open:id=>{const p=P().find(x=>x.productId===id);if(p)openPanel(p)}};
})();
