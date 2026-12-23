/* =====================================================================
 * TEMPORARY™ FOUNDERS CLUB  ·  affiliate system (v1)
 * Lives in the same Apps Script project as TEMPORARY_GS_CANONICAL.gs and
 * uses its helpers (rows_, find_, insert_, patch_, withLock_, cfg_, hash_…).
 *
 * Money is stored EXACTLY in thousandths of a pound (integers): 1 EGP = 1000.
 * Rates like EGP 14.375 are kept exact; only a payout total is rounded to the piaster.
 * Tree: each Founder stores only SPONSOR_ID. Levels are derived by walking
 * up, so the tree can hold any number of people; only 3 levels are paid.
 * Every money change is written to FC_LEDGER (append-only).
 * ===================================================================== */

var FC_SCHEMA = {
  FC_FOUNDERS: ['FOUNDER_ID','LABEL','CODE','NAME','PHONE','EMAIL','SPONSOR_ID','CHILD_SEQ','STATUS','LINK_ACTIVE','OWNER_SOURCE','PASS_SALT','PASS_HASH','MUST_CHANGE','FAILS','LOCK_UNTIL','WALLET_METHOD','WALLET_NUMBER','WALLET_NAME','LANG','CREATED_AT','CREATED_BY','UPDATED_AT','NOTES'],
  FC_LINES: ['LINE_ID','ORDER_ID','ORDER_NUMBER','ORDER_ITEM_ID','DROP_ID','FOUNDER_ID','SELLER_ID','ROLE','PRODUCT_ID','PRODUCT_NAME','QTY','UNIT_MILLI','AMOUNT_MILLI','GROSS_MILLI','TIER','STATUS','DELIVERED_AT','AVAILABLE_AT','APPROVED_AT','APPROVED_BY','CANCELLED_AT','CANCEL_REASON','PAYOUT_ID','PAID_AT','CREATED_AT','UPDATED_AT'],
  FC_LEDGER: ['ENTRY_ID','AT','LINE_ID','FOUNDER_ID','ORDER_ID','EVENT','FROM_STATUS','TO_STATUS','AMOUNT_MILLI','ACTOR','NOTE'],
  FC_RATES: ['PRODUCT_ID','PRODUCT_NAME','SELLER_1_50','SELLER_51_PLUS','LEVEL_1','LEVEL_2','LEVEL_3','ACTIVE','UPDATED_AT'],
  FC_DROPS: ['DROP_ID','NAME','STATUS','STARTED_AT','SOLD_OUT_AT','CLOSED_AT','RATES_JSON','NOTES'],
  FC_PAYOUTS: ['PAYOUT_ID','FOUNDER_ID','NAME','PHONE','METHOD','WALLET','WALLET_NAME','AMOUNT_MILLI','STATUS','LINE_IDS','CREATED_AT','CREATED_BY','PAID_AT','PAID_BY','REFERENCE'],
  FC_SESSIONS: ['SESSION_ID','TOKEN_HASH','FOUNDER_ID','DEVICE_HASH','EXPIRES_AT','REVOKED_AT','CREATED_AT'],
  FC_DEVICES: ['FOUNDER_ID','DEVICE_HASH','CREATED_AT','LAST_SEEN_AT'],
  FC_CODES: ['CODE_ID','FOUNDER_ID','PURPOSE','CODE_HASH','DEVICE_HASH','EXPIRES_AT','TRIES','USED_AT','CREATED_AT'],
  FC_EVENTS: ['EVENT_ID','AT','TYPE','FOUNDER_ID','TEXT_EN','TEXT_AR'],
  FC_FLAGS: ['FLAG_ID','AT','TYPE','FOUNDER_ID','ORDER_ID','DETAIL','STATUS']
};

var FC_RANKS = [['SELLER',0],['BUILDER',10],['LEADER',30],['BOSS',110],['LEGEND',1000]];
var FC_ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L

/* ---------- schema ---------- */
function fcEnsure_(){
  var pr=PropertiesService.getScriptProperties(); if(pr.getProperty('FC_SCHEMA_V3')==='1') return;
  var ss=db_();
  Object.keys(FC_SCHEMA).forEach(function(n){
    var s=ss.getSheetByName(n), cols=FC_SCHEMA[n];
    if(!s){ s=ss.insertSheet(n); s.getRange(1,1,1,cols.length).setValues([cols]); s.setFrozenRows(1); }
    else ensureCols_(s,cols);
  });
  try{ var o=ss.getSheetByName('ORDERS'); if(o) ensureCols_(o,['FC_CODE']); forget_('ORDERS'); }catch(_){}
  fcLock_(true);
  pr.setProperty('FC_SCHEMA_V3','1');
}
/** Money tabs: locked so only the system (and the Sheet owner) can change them. Other editors cannot type in them. */
var FC_MONEY_TABS=['FC_LINES','FC_LEDGER','FC_PAYOUTS','FC_RATES','FC_FOUNDERS'];
function fcLock_(on){
  var ss=db_(), me=Session.getEffectiveUser();
  FC_MONEY_TABS.forEach(function(n){ var sh=ss.getSheetByName(n); if(!sh) return;
    sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function(p){ if(/Founders Club/.test(p.getDescription())) p.remove(); });
    if(!on) return;
    var p=sh.protect().setDescription('Founders Club money — locked. Changes only through admin.'); p.setWarningOnly(false);
    try{ p.addEditor(me); p.removeEditors(p.getEditors().filter(function(u){return u.getEmail()!==me.getEmail();})); if(p.canDomainEdit()) p.setDomainEdit(false); }catch(_){}
  });
}
function TEMPORARY_FC_LOCK(){ fcLock_(true); console.log('Founders Club money tabs locked.'); }
function TEMPORARY_FC_UNLOCK(){ fcLock_(false); console.log('Founders Club money tabs UNLOCKED. Run TEMPORARY_FC_LOCK() to lock again.'); }
/** Run once from the editor: creates the sheets, seeds the rate table, opens Drop 02. */
function TEMPORARY_FC_SETUP(){
  PropertiesService.getScriptProperties().deleteProperty('FC_SCHEMA_V3'); fcEnsure_(); MEMO={};
  withLock_(function(){
    if(!rows_('FC_RATES').length) fcSeedRates_();
    if(!rows_('FC_DROPS').length) insert_('FC_DROPS',{DROP_ID:'DROP-02',NAME:'Drop 02',STATUS:'OPEN',STARTED_AT:now_(),RATES_JSON:JSON.stringify(fcRateMap_())});
    var defs={FC_LINK_DAYS:'7',FC_RETURN_DAYS:'14',FC_MIN_PAYOUT_EGP:'200',FC_TIER_PIECES:'50',FC_BRACKET_1_EGP:'50000',FC_BRACKET_2_EGP:'150000',FC_BRACKET_PCT_1:'100',FC_BRACKET_PCT_2:'50',FC_BRACKET_PCT_3:'30',FC_SOLDOUT_WAIVE_HOURS:'24',FC_SHOUTOUTS:'TRUE',FC_DASHBOARD_URL:'https://temporaryeg26-afk.github.io/order/founders.html',FC_LINK_BASE:'https://temporaryeg26-afk.github.io/order/?fc='};
    Object.keys(defs).forEach(function(k){ if(!find_('CONFIG','KEY',k)) setCfg_(k,defs[k],'Founders Club'); });
  });
  console.log('Founders Club ready. Sheets: '+Object.keys(FC_SCHEMA).join(', '));
}
function fcSeedRates_(){
  var R={hoodie:[200,250,70,40,25],crew:[160,200,56,32,20],boulevard:[115,143.75,40.25,23,14.375],parasola:[89,111.25,31.15,17.8,11.125],regular:[93,116.25,32.55,18.6,11.625]};
  rows_('PRODUCTS').forEach(function(p){
    var n=lo_(p.PRODUCT_NAME), k=null; if(/kid/.test(n)) k=null;
    else if(/boulevard/.test(n)) k='boulevard'; else if(/parasola/.test(n)) k='parasola'; else if(/regular/.test(n)&&/tee|t-shirt|shirt/.test(n)) k='regular';
    else if(/crew/.test(n)) k='crew'; else if(/hood/.test(n)) k='hoodie';
    if(!k) return; var r=R[k];
    insert_('FC_RATES',{PRODUCT_ID:s_(p.PRODUCT_ID),PRODUCT_NAME:s_(p.PRODUCT_NAME),SELLER_1_50:r[0],SELLER_51_PLUS:r[1],LEVEL_1:r[2],LEVEL_2:r[3],LEVEL_3:r[4],ACTIVE:'TRUE',UPDATED_AT:now_()});
  });
}

/* ---------- small helpers ---------- */
function fcP_(egp){ return Math.round(Number(egp||0)*1000); }          // EGP -> thousandths
function fcE_(m){ return Math.round(Number(m||0))/1000; }                // thousandths -> EGP
function fcPhone_(v){ var d=s_(v).replace(/\D/g,''); if(d.indexOf('20')===0&&d.length===12) d='0'+d.slice(2); return d.slice(-11); }
function fcRand_(n,alpha){ var a=alpha||FC_ALPHA, b=Utilities.getUuid()+Utilities.getUuid(), out=''; for(var i=0;out.length<n;i++){ var h=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,b+i+Math.random()); for(var j=0;j<h.length&&out.length<n;j++) out+=a.charAt((h[j]&255)%a.length); } return out; }
function fcPwHash_(salt,pw){ var h=salt+'|'+pw; for(var i=0;i<400;i++) h=hash_(salt+h); return h; }
function fcLog_(line,event,from,to,amount,actor,note){ insert_('FC_LEDGER',{ENTRY_ID:uuid_('LED'),AT:now_(),LINE_ID:line?s_(line.LINE_ID):'',FOUNDER_ID:line?s_(line.FOUNDER_ID):'',ORDER_ID:line?s_(line.ORDER_ID):'',EVENT:event,FROM_STATUS:from||'',TO_STATUS:to||'',AMOUNT_MILLI:amount==null?(line?line.AMOUNT_MILLI:''):amount,ACTOR:actor||'SYSTEM',NOTE:T_(s_(note).slice(0,400))}); }
function fcFlag_(type,fid,oid,detail){ insert_('FC_FLAGS',{FLAG_ID:uuid_('FLG'),AT:now_(),TYPE:type,FOUNDER_ID:fid||'',ORDER_ID:oid||'',DETAIL:T_(s_(detail).slice(0,400)),STATUS:'OPEN'}); }
function fcFounders_(){ var m={}; rows_('FC_FOUNDERS').forEach(function(f){ m[s_(f.FOUNDER_ID)]=f; }); return m; }
function fcByCode_(code){ var c=up_(code).replace(/[^A-Z0-9]/g,''); return c?find_('FC_FOUNDERS','CODE',c):null; }
function fcOpenDrop_(){ var d=rows_('FC_DROPS'); var o=d.filter(function(x){return up_(x.STATUS)==='OPEN';}); return o.length?o[o.length-1]:(d.length?d[d.length-1]:null); }
function fcRateMap_(){ var m={}; rows_('FC_RATES').forEach(function(r){ if(!bool_(r.ACTIVE,true)) return; m[s_(r.PRODUCT_ID)]={name:s_(r.PRODUCT_NAME),s1:fcP_(r.SELLER_1_50),s2:fcP_(r.SELLER_51_PLUS),l1:fcP_(r.LEVEL_1),l2:fcP_(r.LEVEL_2),l3:fcP_(r.LEVEL_3)}; }); return m; }
function fcDropRates_(drop){ try{ var j=JSON.parse(s_(drop&&drop.RATES_JSON)||'{}'); if(Object.keys(j).length) return j; }catch(_){} return fcRateMap_(); }
function fcTeamLine_(l){ return ['L1','L2','L3'].indexOf(up_(l.ROLE))>=0; }
function fcLive_(l){ return ['CANCELLED'].indexOf(up_(l.STATUS))<0; }
/** Up to 3 eligible uplines; suspended accounts are skipped (chain continues upward). */
function fcUplines_(fid,map){ var out=[], seen={}, cur=map[fid]; cur=cur?map[s_(cur.SPONSOR_ID)]:null;
  while(cur&&out.length<3){ var id=s_(cur.FOUNDER_ID); if(seen[id]) break; seen[id]=1; if(up_(cur.STATUS)==='ACTIVE') out.push(cur); cur=map[s_(cur.SPONSOR_ID)]; } return out; }
function fcChildren_(map){ var ch={}; Object.keys(map).forEach(function(id){ var sp=s_(map[id].SPONSOR_ID); if(sp){ (ch[sp]=ch[sp]||[]).push(map[id]); } }); return ch; }
function fcDownCount_(fid,ch){ var n=0, st=(ch[fid]||[]).slice(), seen={}; while(st.length){ var x=st.pop(), id=s_(x.FOUNDER_ID); if(seen[id]) continue; seen[id]=1; n++; (ch[id]||[]).forEach(function(c){st.push(c);}); } return n; }
function fcRank_(team){ var r=FC_RANKS[0], nx=null; for(var i=0;i<FC_RANKS.length;i++){ if(team>=FC_RANKS[i][1]) r=FC_RANKS[i]; else { nx=FC_RANKS[i]; break; } } return {rank:r[0],next:nx?nx[0]:null,toNext:nx?nx[1]-team:0}; }
function fcBracket_(teamPi){ var b1=fcP_(cfgNum_('FC_BRACKET_1_EGP',50000)), b2=fcP_(cfgNum_('FC_BRACKET_2_EGP',150000)), p1=cfgNum_('FC_BRACKET_PCT_1',100)/100, p2=cfgNum_('FC_BRACKET_PCT_2',50)/100, p3=cfgNum_('FC_BRACKET_PCT_3',30)/100;
  var t=Math.max(0,teamPi); return Math.round(Math.min(t,b1)*p1+Math.max(0,Math.min(t,b2)-b1)*p2+Math.max(0,t-b2)*p3); }
function fcMail_(to,subject,html,text){ if(!/@/.test(s_(to))) return; try{ MailApp.sendEmail({to:s_(to),subject:subject,htmlBody:fcMailWrap_(html),body:text||subject,name:'TEMPORARY™ Founders Club'}); }catch(e){ console.error('FC_MAIL '+e); } }
function fcMailWrap_(inner){ return '<div style="background:#0b0809;padding:28px 16px;font-family:Arial,sans-serif"><div style="max-width:520px;margin:0 auto;background:#1a0d11;border:1px solid #5a3a2a;border-radius:16px;padding:26px;color:#f1e8dd"><div style="font-size:11px;letter-spacing:4px;color:#d4b06a;margin-bottom:16px">TEMPORARY™ · FOUNDERS CLUB</div>'+inner+'<div style="margin-top:22px;font-size:11px;color:#9c8a82">TEMPORARY™ Founders Club</div></div></div>'; }
function fcBtn_(url,label){ return '<a href="'+url+'" style="display:inline-block;margin-top:14px;background:#d4b06a;color:#1b0e07;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">'+label+'</a>'; }
function fcEgp_(m){ var v=Math.round(fcE_(m)*100)/100; return 'EGP '+v.toLocaleString('en-US',{maximumFractionDigits:2}); }

/* =====================================================================
 * ORDER HOOKS (called from TEMPORARY_GS_CANONICAL.gs)
 * ===================================================================== */
/** Order confirmed (online paid or COD confirmed) -> create PENDING lines. */
function fcOnConfirmed_(orderId){
  fcEnsure_();
  var o=find_('ORDERS','ORDER_ID',orderId); if(!o) return;
  if(rows_('FC_LINES').some(function(l){return s_(l.ORDER_ID)===s_(orderId);})) return;   // idempotent
  var map=fcFounders_(), buyerPhone=fcPhone_(o.PHONE), buyerEmail=lo_(o.EMAIL);
  // Owner rule: a Founder's own order counts as their "purchase" (no commission on it).
  var own=Object.keys(map).map(function(k){return map[k];}).filter(function(f){ return fcPhone_(f.PHONE)===buyerPhone||(buyerEmail&&lo_(f.EMAIL)===buyerEmail); })[0];
  if(own) fcReleaseHeld_(s_(own.FOUNDER_ID),'SYSTEM');
  var code=up_(o.FC_CODE); if(!code) return;
  var seller=fcByCode_(code); if(!seller){ fcFlag_('UNKNOWN_CODE','',orderId,'Code '+code+' not found'); return; }
  if(up_(seller.STATUS)!=='ACTIVE'){ fcFlag_('SUSPENDED_CODE',seller.FOUNDER_ID,orderId,'Sale through a suspended Founder'); return; }
  // Self-referral: phone / email / address match
  var selfAddr=rows_('ORDERS').filter(function(x){ return fcPhone_(x.PHONE)===fcPhone_(seller.PHONE)&&s_(x.ORDER_ID)!==s_(orderId); }).map(function(x){return lo_(x.DELIVERY_ADDRESS).replace(/\s+/g,' ');});
  if(fcPhone_(seller.PHONE)===buyerPhone||(buyerEmail&&lo_(seller.EMAIL)===buyerEmail)||(lo_(o.DELIVERY_ADDRESS)&&selfAddr.indexOf(lo_(o.DELIVERY_ADDRESS).replace(/\s+/g,' '))>=0)){
    fcFlag_('SELF_REFERRAL',seller.FOUNDER_ID,orderId,'Buyer matches the Founder (phone/email/address). No commission.'); return; }
  var drop=fcOpenDrop_(), dropId=drop?s_(drop.DROP_ID):'', rates=fcDropRates_(drop), t=now_();
  var items=where_('ORDER_ITEMS','ORDER_ID',orderId), lines=rows_('FC_LINES');
  var sold=lines.filter(function(l){ return s_(l.FOUNDER_ID)===s_(seller.FOUNDER_ID)&&up_(l.ROLE)==='SELLER'&&s_(l.DROP_ID)===dropId&&fcLive_(l); }).reduce(function(n,l){return n+num_(l.QTY,0);},0);
  var tierN=cfgNum_('FC_TIER_PIECES',50), ups=fcUplines_(seller.FOUNDER_ID,map), out=[];
  items.forEach(function(it){
    var r=rates[s_(it.PRODUCT_ID)]; if(!r) return;
    var pay=Math.floor(num_(it.QUANTITY,1)); if(!pay) return;
    var lo=Math.max(0,Math.min(pay,tierN-sold)), hi=pay-lo; sold+=pay;
    var base={ORDER_ID:orderId,ORDER_NUMBER:s_(o.ORDER_NUMBER),ORDER_ITEM_ID:s_(it.ORDER_ITEM_ID),DROP_ID:dropId,SELLER_ID:s_(seller.FOUNDER_ID),PRODUCT_ID:s_(it.PRODUCT_ID),PRODUCT_NAME:s_(it.PRODUCT_NAME),STATUS:'PENDING',CREATED_AT:t,UPDATED_AT:t};
    if(lo) out.push(Object.assign({},base,{LINE_ID:uuid_('FCL'),FOUNDER_ID:s_(seller.FOUNDER_ID),ROLE:'SELLER',QTY:lo,UNIT_MILLI:r.s1,AMOUNT_MILLI:r.s1*lo,TIER:'1-'+tierN}));
    if(hi) out.push(Object.assign({},base,{LINE_ID:uuid_('FCL'),FOUNDER_ID:s_(seller.FOUNDER_ID),ROLE:'SELLER',QTY:hi,UNIT_MILLI:r.s2,AMOUNT_MILLI:r.s2*hi,TIER:(tierN+1)+'+'}));
    ups.forEach(function(u,i){ var rate=[r.l1,r.l2,r.l3][i]; if(rate>0) out.push(Object.assign({},base,{LINE_ID:uuid_('FCL'),FOUNDER_ID:s_(u.FOUNDER_ID),ROLE:'L'+(i+1),QTY:pay,UNIT_MILLI:rate,AMOUNT_MILLI:rate*pay,GROSS_MILLI:rate*pay,TIER:''})); });
  });
  if(!out.length) return;
  insertMany_('FC_LINES',out); out.forEach(function(l){ fcLog_(l,'CREATED','','PENDING',l.AMOUNT_MILLI,'SYSTEM','Order '+s_(o.ORDER_NUMBER)); });
  fcReleaseHeld_(s_(seller.FOUNDER_ID),'SYSTEM');
  // achievements + emails
  var before=sold-out.filter(function(l){return up_(l.ROLE)==='SELLER';}).reduce(function(n,l){return n+num_(l.QTY,0);},0);
  if(before<tierN&&sold>=tierN) fcEvent_('TIER',seller.FOUNDER_ID,'🏆 A Founder just hit '+tierN+' pieces this drop!','🏆 فاوندر وصل '+tierN+' قطعة في الدروب ده!');
  var per={}; out.forEach(function(l){ (per[l.FOUNDER_ID]=per[l.FOUNDER_ID]||[]).push(l); });
  Object.keys(per).forEach(function(fid){ var f=map[fid]; if(!f) return; var sum=per[fid].reduce(function(n,l){return n+num_(l.AMOUNT_MILLI,0);},0), mine=up_(per[fid][0].ROLE)==='SELLER';
    fcMail_(f.EMAIL,(mine?'🔥 New sale through your link: +':'💸 Your team made a sale: +')+fcEgp_(sum),
      '<h2 style="font-family:Georgia,serif;font-weight:normal;margin:0 0 6px">'+(mine?'Cha-ching! 🔥':'Your team is moving 💸')+'</h2><div style="font-size:30px;color:#f3dda4;margin:8px 0">+'+fcEgp_(sum)+'</div><p style="color:#d9c3b7">'+(mine?'A new order came through your link.':'Someone in your team just sold.')+' It is <b>pending</b> and confirms 14 days after delivery.</p><p dir="rtl" style="color:#d9c3b7">'+(mine?'مبيعة جديدة من لينكك!':'فريقك عمل مبيعة!')+' +'+fcEgp_(sum)+' — بتتأكد بعد ١٤ يوم من التسليم.</p>'+fcBtn_(cfg_('FC_DASHBOARD_URL',''),'Open my dashboard'));
  });
}
/** Owner check + start the 14-day window. */
function fcOnDelivered_(orderId){
  fcEnsure_();
  var o=find_('ORDERS','ORDER_ID',orderId); if(!o) return; var t=now_(), days=cfgNum_('FC_RETURN_DAYS',14), avail=new Date(t.getTime()+days*86400000);
  // a Founder's own delivered order activates their link (they own the product)
  rows_('FC_FOUNDERS').forEach(function(f){ if(fcPhone_(f.PHONE)===fcPhone_(o.PHONE)&&!bool_(f.LINK_ACTIVE,false)){ patch_('FC_FOUNDERS',f._row,{LINK_ACTIVE:'TRUE',OWNER_SOURCE:'ORDER '+s_(o.ORDER_NUMBER),UPDATED_AT:t}); fcLog_(null,'LINK_ACTIVATED','','',0,'SYSTEM',s_(f.FOUNDER_ID)+' owns the product (order '+s_(o.ORDER_NUMBER)+')'); } });
  rows_('FC_LINES').filter(function(l){ return s_(l.ORDER_ID)===s_(orderId)&&up_(l.STATUS)==='PENDING'; }).forEach(function(l){
    patch_('FC_LINES',l._row,{STATUS:'WAITING',DELIVERED_AT:t,AVAILABLE_AT:avail,UPDATED_AT:t}); fcLog_(l,'DELIVERED','PENDING','WAITING',null,'SYSTEM','Return window ends '+Utilities.formatDate(avail,'Africa/Cairo','yyyy-MM-dd'));
  });
}
function fcOnCanceled_(orderId,actor){
  fcEnsure_(); var t=now_();
  rows_('FC_LINES').filter(function(l){ return s_(l.ORDER_ID)===s_(orderId)&&['PENDING','WAITING','READY','HELD','APPROVED'].indexOf(up_(l.STATUS))>=0; }).forEach(function(l){ fcCancelLine_(l,'Order cancelled / refused',actor||'SYSTEM',t); });
}
function fcCancelLine_(l,reason,actor,t){
  var from=up_(l.STATUS); if(['PAID','IN_PAYOUT','CANCELLED'].indexOf(from)>=0) throw err_('FC_LINE_LOCKED','This line is already '+from.toLowerCase()+' and cannot be cancelled.');
  patch_('FC_LINES',l._row,{STATUS:'CANCELLED',CANCELLED_AT:t||now_(),CANCEL_REASON:T_(s_(reason).slice(0,200)),UPDATED_AT:t||now_()});
  fcLog_(l,'CANCELLED',from,'CANCELLED',-num_(l.AMOUNT_MILLI,0),actor,reason);
  var f=find_('FC_FOUNDERS','FOUNDER_ID',l.FOUNDER_ID); if(f&&from!=='CANCELLED') fcMail_(f.EMAIL,'Order returned: '+fcEgp_(l.AMOUNT_MILLI)+' cancelled','<p>An order linked to you ('+s_(l.ORDER_NUMBER)+') was returned or cancelled, so '+fcEgp_(l.AMOUNT_MILLI)+' was removed from your pending money.</p><p dir="rtl">طلب مرتبط بيك اترجع أو اتلغى، فاتشال '+fcEgp_(l.AMOUNT_MILLI)+' من فلوسك المعلقة.</p>');
  if(fcTeamLine_(l)&&from==='APPROVED') fcRecalcBracket_(s_(l.FOUNDER_ID),s_(l.DROP_ID),actor);
}
function fcEvent_(type,fid,en,ar){ insert_('FC_EVENTS',{EVENT_ID:uuid_('EVT'),AT:now_(),TYPE:type,FOUNDER_ID:fid||'',TEXT_EN:T_(en),TEXT_AR:T_(ar)}); }

/* =====================================================================
 * HOURLY: 14 days passed -> READY (needs owner approval) + daily email
 * ===================================================================== */
function fcHourly_(){
  if(PropertiesService.getScriptProperties().getProperty('FC_SCHEMA_V3')!=='1') return;
  withLock_(function(){
    var nowMs=Date.now(), t=now_(), moved=0;
    rows_('FC_LINES').forEach(function(l){ if(up_(l.STATUS)==='WAITING'&&ms_(l.AVAILABLE_AT)&&ms_(l.AVAILABLE_AT)<=nowMs){ patch_('FC_LINES',l._row,{STATUS:'READY',UPDATED_AT:t}); fcLog_(l,'RETURN_WINDOW_PASSED','WAITING','READY',null,'SYSTEM','Waiting for owner approval'); moved++; } });
    var day=Utilities.formatDate(t,'Africa/Cairo','yyyy-MM-dd'), hr=Number(Utilities.formatDate(t,'Africa/Cairo','H')), pr=PropertiesService.getScriptProperties();
    if(hr>=9&&pr.getProperty('FC_DAILY_MAIL')!==day){ pr.setProperty('FC_DAILY_MAIL',day); fcDailyApprovalMail_(); }
  });
}
function fcDailyApprovalMail_(){
  var ready=rows_('FC_LINES').filter(function(l){return up_(l.STATUS)==='READY';}); if(!ready.length) return;
  var map=fcFounders_(), by={}; ready.forEach(function(l){ (by[l.ORDER_ID]=by[l.ORDER_ID]||[]).push(l); });
  var total=ready.reduce(function(n,l){return n+num_(l.AMOUNT_MILLI,0);},0);
  var rows=Object.keys(by).map(function(oid){ var ls=by[oid], s=ls.filter(function(l){return up_(l.ROLE)==='SELLER';})[0]||ls[0], f=map[s_(s.SELLER_ID)]||{};
    return '<tr><td style="padding:6px 0;border-bottom:1px solid #3a2a24">'+escHtml_(s.ORDER_NUMBER)+'</td><td style="border-bottom:1px solid #3a2a24">'+escHtml_(f.NAME)+' <span style="color:#d4b06a">'+escHtml_(f.LABEL)+'</span></td><td style="border-bottom:1px solid #3a2a24">'+escHtml_(ls[0].PRODUCT_NAME)+'</td><td style="text-align:right;border-bottom:1px solid #3a2a24">'+fcEgp_(ls.reduce(function(n,l){return n+num_(l.AMOUNT_MILLI,0);},0))+'</td></tr>'; }).join('');
  var to=list_(cfg_('ADMIN_NOTIFICATION_EMAILS','')).slice(0,3).join(','); if(!to) return;
  fcMail_(to,'Founders Club: '+Object.keys(by).length+' sale(s) ready to approve','<h2 style="font-family:Georgia,serif;font-weight:normal">Ready to approve</h2><p style="color:#d9c3b7">These orders passed the 14-day return window. Nothing is paid until you approve.</p><table style="width:100%;font-size:13px;color:#f1e8dd;border-collapse:collapse">'+rows+'</table><p style="margin-top:12px">Total if approved: <b style="color:#f3dda4">'+fcEgp_(total)+'</b></p>'+fcBtn_('https://temporaryeg26-afk.github.io/order/admin.html#founders','Open approvals'));
}

/* =====================================================================
 * BRACKETS + ACTIVE RULE (team money, per Founder, per drop)
 * ===================================================================== */
function fcDropActive_(fid,drop){
  if(!drop) return true;
  var waive=cfgNum_('FC_SOLDOUT_WAIVE_HOURS',24); if(ms_(drop.SOLD_OUT_AT)&&ms_(drop.STARTED_AT)&&(ms_(drop.SOLD_OUT_AT)-ms_(drop.STARTED_AT))<=waive*3600000) return true;
  var did=s_(drop.DROP_ID);
  if(rows_('FC_LINES').some(function(l){ return s_(l.FOUNDER_ID)===fid&&up_(l.ROLE)==='SELLER'&&s_(l.DROP_ID)===did&&fcLive_(l); })) return true;
  var f=find_('FC_FOUNDERS','FOUNDER_ID',fid); if(!f) return false; var ph=fcPhone_(f.PHONE), a=ms_(drop.STARTED_AT), b=ms_(drop.CLOSED_AT)||Date.now();
  return rows_('ORDERS').some(function(o){ return fcPhone_(o.PHONE)===ph&&REVENUE_STATUSES.indexOf(up_(o.ORDER_STATUS))>=0&&ms_(o.CREATED_AT)>=a&&ms_(o.CREATED_AT)<=b; });
}
/* Team brackets are applied LIVE, line by line, when a team sale is approved:
 * paid = bracket(team so far + this sale) - bracket(team so far), per Founder per drop.
 * So the drop never has to close first, and nothing is ever clawed back. */
function fcTeamSoFar_(fid,dropId){ return rows_('FC_LINES').filter(function(l){ return s_(l.FOUNDER_ID)===fid&&s_(l.DROP_ID)===dropId&&fcTeamLine_(l)&&['APPROVED','IN_PAYOUT','PAID'].indexOf(up_(l.STATUS))>=0; }).reduce(function(n,l){return n+num_(l.GROSS_MILLI,num_(l.AMOUNT_MILLI,0));},0); }
function fcApproveTeamLine_(l,actor,t){
  var fid=s_(l.FOUNDER_ID), did=s_(l.DROP_ID), gross=num_(l.GROSS_MILLI,num_(l.AMOUNT_MILLI,0)), before=fcTeamSoFar_(fid,did);
  var pay=fcBracket_(before+gross)-fcBracket_(before);
  patch_('FC_LINES',l._row,{STATUS:'APPROVED',GROSS_MILLI:gross,AMOUNT_MILLI:pay,APPROVED_AT:t,APPROVED_BY:actor,UPDATED_AT:t});
  fcLog_(l,'APPROVED',up_(l.STATUS),'APPROVED',pay,actor,pay===gross?'':'Team bracket: '+fcEgp_(gross)+' → '+fcEgp_(pay)+' (team so far this drop '+fcEgp_(before)+')');
  return pay;
}
/** Releases team money that was held because the Founder had no sale/purchase in the drop yet. */
function fcReleaseHeld_(fid,actor){
  var held=rows_('FC_LINES').filter(function(l){ return s_(l.FOUNDER_ID)===fid&&up_(l.STATUS)==='HELD'; }); if(!held.length) return 0;
  var t=now_(), n=0; held.forEach(function(l){ var d=find_('FC_DROPS','DROP_ID',l.DROP_ID); if(fcDropActive_(fid,d)){ fcApproveTeamLine_(find_('FC_LINES','LINE_ID',l.LINE_ID),actor||'SYSTEM',t); n++; } }); return n;
}
/** If an approved team line is later cancelled, re-balance so the paid total = bracket(gross total). */
function fcRecalcBracket_(fid,dropId,actor){
  var ls=rows_('FC_LINES').filter(function(l){ return s_(l.FOUNDER_ID)===fid&&s_(l.DROP_ID)===dropId; });
  var ok=ls.filter(function(l){ return fcTeamLine_(l)&&['APPROVED','IN_PAYOUT','PAID'].indexOf(up_(l.STATUS))>=0; });
  var gross=ok.reduce(function(n,l){return n+num_(l.GROSS_MILLI,num_(l.AMOUNT_MILLI,0));},0), paid=ok.reduce(function(n,l){return n+num_(l.AMOUNT_MILLI,0);},0);
  var adj=ls.filter(function(l){return up_(l.ROLE)==='ADJ'&&fcLive_(l);}).reduce(function(n,l){return n+num_(l.AMOUNT_MILLI,0);},0);
  var delta=fcBracket_(gross)-paid-adj; if(!delta) return;
  var d=find_('FC_DROPS','DROP_ID',dropId)||{};
  var l={LINE_ID:uuid_('FCL'),ORDER_ID:'',ORDER_NUMBER:'',DROP_ID:dropId,FOUNDER_ID:fid,SELLER_ID:'',ROLE:'ADJ',PRODUCT_NAME:'Team bracket correction · '+s_(d.NAME),QTY:0,UNIT_MILLI:0,AMOUNT_MILLI:delta,GROSS_MILLI:0,TIER:'',STATUS:'APPROVED',APPROVED_AT:now_(),APPROVED_BY:'SYSTEM',CREATED_AT:now_(),UPDATED_AT:now_()};
  insert_('FC_LINES',l); fcLog_(l,'BRACKET_CORRECTION','','APPROVED',delta,actor||'SYSTEM','After a cancelled team sale: team '+fcEgp_(gross)+' → should be paid '+fcEgp_(fcBracket_(gross)));
}

/* =====================================================================
 * FOUNDER AUTH + DASHBOARD  (public routes, own session tokens)
 * ===================================================================== */
function fcSession_(p){
  fcEnsure_(); var raw=s_(p&&p.fcToken); if(!raw) throw err_('FC_AUTH_REQUIRED','Please sign in.');
  var h=hash_(raw), s=rows_('FC_SESSIONS').filter(function(r){return safeEq_(s_(r.TOKEN_HASH),h);})[0];
  if(!s||s_(s.REVOKED_AT)||ms_(s.EXPIRES_AT)<=Date.now()) throw err_('FC_SESSION_ENDED','Your session ended. Please sign in again.');
  var f=find_('FC_FOUNDERS','FOUNDER_ID',s.FOUNDER_ID); if(!f||up_(f.STATUS)!=='ACTIVE') throw err_('FC_ACCOUNT_SUSPENDED','This account is not active. Contact TEMPORARY™.');
  return {session:s,founder:f};
}
function fcNewSession_(f,dev){ var raw=Utilities.getUuid()+fcRand_(24), t=now_(); insert_('FC_SESSIONS',{SESSION_ID:uuid_('FSS'),TOKEN_HASH:hash_(raw),FOUNDER_ID:s_(f.FOUNDER_ID),DEVICE_HASH:dev,EXPIRES_AT:new Date(t.getTime()+30*86400000),CREATED_AT:t}); return raw; }
function fcSendCode_(f,purpose,dev){
  var code=fcRand_(6,'0123456789'), t=now_();
  rows_('FC_CODES').filter(function(c){return s_(c.FOUNDER_ID)===s_(f.FOUNDER_ID)&&s_(c.PURPOSE)===purpose&&!s_(c.USED_AT);}).forEach(function(c){ patch_('FC_CODES',c._row,{USED_AT:t}); });
  var id=uuid_('FCC'); insert_('FC_CODES',{CODE_ID:id,FOUNDER_ID:s_(f.FOUNDER_ID),PURPOSE:purpose,CODE_HASH:hash_(id+code),DEVICE_HASH:dev||'',EXPIRES_AT:new Date(t.getTime()+15*60000),TRIES:0,CREATED_AT:t});
  var what=purpose==='RESET'?'reset your password':'sign in on a new device';
  fcMail_(f.EMAIL,'Your Founders Club code: '+code,'<p>Use this code to '+what+':</p><div style="font-size:34px;letter-spacing:8px;color:#f3dda4;margin:10px 0">'+code+'</div><p style="color:#9c8a82">It expires in 15 minutes. If this wasn\'t you, ignore this email and tell TEMPORARY™.</p><p dir="rtl">الكود ده صالح لمدة ١٥ دقيقة.</p>','Your code: '+code);
  return id;
}
function fcCheckCode_(id,code,purpose){
  var c=find_('FC_CODES','CODE_ID',id); if(!c||s_(c.PURPOSE)!==purpose||s_(c.USED_AT)||ms_(c.EXPIRES_AT)<Date.now()) throw err_('FC_CODE_EXPIRED','This code expired. Please request a new one.');
  if(num_(c.TRIES,0)>=5) throw err_('FC_CODE_LOCKED','Too many tries. Please request a new code.');
  if(!safeEq_(hash_(id+s_(code).replace(/\D/g,'')),s_(c.CODE_HASH))){ patch_('FC_CODES',c._row,{TRIES:num_(c.TRIES,0)+1}); SpreadsheetApp.flush(); throw err_('FC_CODE_WRONG','Wrong code.'); }
  patch_('FC_CODES',c._row,{USED_AT:now_()}); return c;
}
function fcLogin_(p){
  fcEnsure_();
  return withLock_(function(){
    var ph=fcPhone_(p.phone), dev=hash_('dev|'+s_(p.deviceId).slice(0,80)); if(!ph||!s_(p.password)) throw err_('FC_LOGIN_FAILED','Enter your phone number and password.');
    var f=rows_('FC_FOUNDERS').filter(function(x){return fcPhone_(x.PHONE)===ph;})[0], bad=err_('FC_LOGIN_FAILED','Wrong phone number or password.');
    if(!f) throw bad; if(up_(f.STATUS)!=='ACTIVE') throw err_('FC_ACCOUNT_SUSPENDED','This account is not active. Contact TEMPORARY™.');
    if(ms_(f.LOCK_UNTIL)>Date.now()) throw err_('FC_LOCKED','Too many wrong tries. Try again in 15 minutes.');
    if(!safeEq_(fcPwHash_(s_(f.PASS_SALT),s_(p.password)),s_(f.PASS_HASH))){ var n=num_(f.FAILS,0)+1; patch_('FC_FOUNDERS',f._row,{FAILS:n>=5?0:n,LOCK_UNTIL:n>=5?new Date(Date.now()+15*60000):''}); SpreadsheetApp.flush(); throw bad; }
    patch_('FC_FOUNDERS',f._row,{FAILS:0,LOCK_UNTIL:''});
    var trusted=rows_('FC_DEVICES').some(function(d){return s_(d.FOUNDER_ID)===s_(f.FOUNDER_ID)&&s_(d.DEVICE_HASH)===dev;});
    var first=!rows_('FC_DEVICES').some(function(d){return s_(d.FOUNDER_ID)===s_(f.FOUNDER_ID);})&&bool_(f.MUST_CHANGE,false);
    if(trusted||first){ if(first) insert_('FC_DEVICES',{FOUNDER_ID:s_(f.FOUNDER_ID),DEVICE_HASH:dev,CREATED_AT:now_(),LAST_SEEN_AT:now_()}); return {token:fcNewSession_(f,dev),mustChange:bool_(f.MUST_CHANGE,false)}; }
    return {needCode:true,challengeId:fcSendCode_(f,'DEVICE',dev),email:s_(f.EMAIL).replace(/^(.).*(@.*)$/,'$1•••$2')};
  });
}
function fcVerifyDevice_(p){
  fcEnsure_();
  return withLock_(function(){
    var c=fcCheckCode_(s_(p.challengeId),p.code,'DEVICE'), dev=hash_('dev|'+s_(p.deviceId).slice(0,80));
    if(s_(c.DEVICE_HASH)!==dev) throw err_('FC_CODE_EXPIRED','Please sign in again on this device.');
    var f=find_('FC_FOUNDERS','FOUNDER_ID',c.FOUNDER_ID); if(!f||up_(f.STATUS)!=='ACTIVE') throw err_('FC_ACCOUNT_SUSPENDED','This account is not active.');
    insert_('FC_DEVICES',{FOUNDER_ID:s_(f.FOUNDER_ID),DEVICE_HASH:dev,CREATED_AT:now_(),LAST_SEEN_AT:now_()});
    return {token:fcNewSession_(f,dev),mustChange:bool_(f.MUST_CHANGE,false)};
  });
}
function fcPwRule_(pw){ pw=s_(pw); if(pw.length<8||!/\d/.test(pw)||!/[A-Za-z\u0600-\u06FF]/.test(pw)) throw err_('FC_WEAK_PASSWORD','Use at least 8 characters with letters and numbers.'); return pw; }
function fcSetPassword_(p){
  return withLock_(function(){ var s=fcSession_(p), f=s.founder, pw=fcPwRule_(p.newPassword);
    if(!bool_(f.MUST_CHANGE,false)&&!safeEq_(fcPwHash_(s_(f.PASS_SALT),s_(p.currentPassword)),s_(f.PASS_HASH))) throw err_('FC_LOGIN_FAILED','Your current password is wrong.');
    var salt=Utilities.getUuid(); patch_('FC_FOUNDERS',f._row,{PASS_SALT:salt,PASS_HASH:fcPwHash_(salt,pw),MUST_CHANGE:'FALSE',UPDATED_AT:now_()});
    rows_('FC_SESSIONS').forEach(function(r){ if(s_(r.FOUNDER_ID)===s_(f.FOUNDER_ID)&&s_(r.SESSION_ID)!==s_(s.session.SESSION_ID)&&!s_(r.REVOKED_AT)) patch_('FC_SESSIONS',r._row,{REVOKED_AT:now_()}); });
    return {ok:true}; });
}
function fcForgot_(p){
  fcEnsure_();
  return withLock_(function(){ var ph=fcPhone_(p.phone), f=rows_('FC_FOUNDERS').filter(function(x){return fcPhone_(x.PHONE)===ph&&up_(x.STATUS)==='ACTIVE';})[0];
    if(!f) return {challengeId:uuid_('FCC')}; // same answer whether or not the phone exists
    return {challengeId:fcSendCode_(f,'RESET','')}; });
}
function fcReset_(p){
  return withLock_(function(){ var c=fcCheckCode_(s_(p.challengeId),p.code,'RESET'), f=find_('FC_FOUNDERS','FOUNDER_ID',c.FOUNDER_ID), pw=fcPwRule_(p.newPassword), salt=Utilities.getUuid();
    patch_('FC_FOUNDERS',f._row,{PASS_SALT:salt,PASS_HASH:fcPwHash_(salt,pw),MUST_CHANGE:'FALSE',FAILS:0,LOCK_UNTIL:'',UPDATED_AT:now_()});
    rows_('FC_SESSIONS').forEach(function(r){ if(s_(r.FOUNDER_ID)===s_(f.FOUNDER_ID)&&!s_(r.REVOKED_AT)) patch_('FC_SESSIONS',r._row,{REVOKED_AT:now_()}); });
    return {ok:true}; });
}
function fcLogout_(p){ return withLock_(function(){ var s=fcSession_(p); patch_('FC_SESSIONS',find_('FC_SESSIONS','SESSION_ID',s.session.SESSION_ID)._row,{REVOKED_AT:now_()}); return {ok:true}; }); }
function fcSaveProfile_(p){
  return withLock_(function(){ var s=fcSession_(p), f=s.founder, m=up_(p.walletMethod), patch={UPDATED_AT:now_()};
    if(m){ if(['INSTAPAY','VODAFONE_CASH'].indexOf(m)<0) throw err_('FC_WALLET_INVALID','Choose InstaPay or Vodafone Cash.'); var w=s_(p.walletNumber).slice(0,60); if(w.length<4) throw err_('FC_WALLET_INVALID','Enter your wallet number or InstaPay address.');
      patch.WALLET_METHOD=m; patch.WALLET_NUMBER=T_(w); patch.WALLET_NAME=T_(s_(p.walletName).slice(0,80)); fcLog_(null,'WALLET_CHANGED','','',0,s_(f.FOUNDER_ID),m+' '+w.slice(-4)); }
    if(p.lang) patch.LANG=lo_(p.lang)==='ar'?'ar':'en';
    patch_('FC_FOUNDERS',f._row,patch); return {ok:true}; });
}
function fcDashboard_(p){
  var s=fcSession_(p), f=s.founder, fid=s_(f.FOUNDER_ID), map=fcFounders_(), ch=fcChildren_(map), drop=fcOpenDrop_(), did=drop?s_(drop.DROP_ID):'';
  var all=rows_('FC_LINES'), mine=all.filter(function(l){return s_(l.FOUNDER_ID)===fid;}), sum=function(a){return a.reduce(function(n,l){return n+num_(l.AMOUNT_MILLI,0);},0);};
  var inDrop=mine.filter(function(l){return s_(l.DROP_ID)===did&&fcLive_(l);});
  var by=function(role){ return sum(inDrop.filter(function(l){return up_(l.ROLE)===role;})); };
  var pieces=inDrop.filter(function(l){return up_(l.ROLE)==='SELLER';}).reduce(function(n,l){return n+num_(l.QTY,0);},0), tierN=cfgNum_('FC_TIER_PIECES',50);
  var teamDrop=by('L1')+by('L2')+by('L3');
  // team (3 levels) with pieces sold this drop
  var soldBy={}; all.forEach(function(l){ if(up_(l.ROLE)==='SELLER'&&s_(l.DROP_ID)===did&&fcLive_(l)) soldBy[l.FOUNDER_ID]=(soldBy[l.FOUNDER_ID]||0)+num_(l.QTY,0); });
  var mem=function(x,lv){ return {name:s_(x.NAME),joined:iso_(x.CREATED_AT),pieces:soldBy[s_(x.FOUNDER_ID)]||0,level:lv,sponsor:s_(x.SPONSOR_ID)===fid?'':s_((map[s_(x.SPONSOR_ID)]||{}).NAME).split(' ')[0],active:up_(x.STATUS)==='ACTIVE'}; };
  var l1=(ch[fid]||[]), l2=[], l3=[]; l1.forEach(function(a){ (ch[s_(a.FOUNDER_ID)]||[]).forEach(function(b){ l2.push(b); (ch[s_(b.FOUNDER_ID)]||[]).forEach(function(c){ l3.push(c); }); }); });
  var team=fcDownCount_(fid,ch), rk=fcRank_(team);
  var now=Date.now(), wallet={pending:sum(mine.filter(function(l){return ['PENDING','WAITING','READY'].indexOf(up_(l.STATUS))>=0;})),confirmed:0,inPayout:sum(mine.filter(function(l){return up_(l.STATUS)==='IN_PAYOUT';})),paid:sum(mine.filter(function(l){return up_(l.STATUS)==='PAID';}))};
  wallet.confirmed=sum(mine.filter(function(l){return up_(l.STATUS)==='APPROVED';}));
  wallet.teamOnHold=sum(mine.filter(function(l){return up_(l.STATUS)==='HELD';}));
  var d=new Date(), add=(4-d.getDay()+7)%7; var nextThu=new Date(d.getFullYear(),d.getMonth(),d.getDate()+add);
  var sales=mine.filter(function(l){return up_(l.ROLE)!=='ADJ'||true;}).slice(-60).reverse().map(function(l){ return {order:s_(l.ORDER_NUMBER),product:s_(l.PRODUCT_NAME),qty:num_(l.QTY,0),role:up_(l.ROLE),amount:fcE_(l.AMOUNT_MILLI),status:up_(l.STATUS),daysLeft:ms_(l.AVAILABLE_AT)?Math.max(0,Math.ceil((ms_(l.AVAILABLE_AT)-now)/86400000)):null,at:iso_(l.CREATED_AT),seller:up_(l.ROLE)==='SELLER'||up_(l.ROLE)==='ADJ'?'':s_((map[s_(l.SELLER_ID)]||{}).NAME).split(' ')[0]}; });
  var payouts=rows_('FC_PAYOUTS').filter(function(x){return s_(x.FOUNDER_ID)===fid;}).reverse().slice(0,20).map(function(x){return {amount:fcE_(x.AMOUNT_MILLI),status:up_(x.STATUS),at:iso_(x.PAID_AT||x.CREATED_AT),method:s_(x.METHOD)};});
  var allSellerDrops={}; all.forEach(function(l){ if(s_(l.FOUNDER_ID)===fid&&up_(l.ROLE)==='SELLER'&&fcLive_(l)) allSellerDrops[l.DROP_ID]=(allSellerDrops[l.DROP_ID]||0)+num_(l.QTY,0); });
  var soldOutDrops={}; rows_('FC_DROPS').forEach(function(x){ if(ms_(x.SOLD_OUT_AT)) soldOutDrops[s_(x.DROP_ID)]=1; });
  var badges={first:mine.some(function(l){return up_(l.ROLE)==='SELLER'&&fcLive_(l);}),squad:l1.length>0,fifty:Object.keys(allSellerDrops).some(function(k){return allSellerDrops[k]>=tierN;}),soldout:Object.keys(allSellerDrops).some(function(k){return soldOutDrops[k];}),owner:bool_(f.LINK_ACTIVE,false)};
  var events=bool_(cfg_('FC_SHOUTOUTS','TRUE'),true)?rows_('FC_EVENTS').slice(-6).reverse().filter(function(e){return s_(e.FOUNDER_ID)!==fid;}).map(function(e){return {id:s_(e.EVENT_ID),en:s_(e.TEXT_EN),ar:s_(e.TEXT_AR),at:iso_(e.AT)};}):[];
  return {
    me:{name:s_(f.NAME),first:s_(f.NAME).split(' ')[0],code:s_(f.CODE),link:s_(cfg_('FC_LINK_BASE','https://temporaryeg26-afk.github.io/order/?fc='))+s_(f.CODE),linkActive:bool_(f.LINK_ACTIVE,false),mustChange:bool_(f.MUST_CHANGE,false),lang:s_(f.LANG)||'en',wallet:{method:s_(f.WALLET_METHOD),number:s_(f.WALLET_NUMBER),name:s_(f.WALLET_NAME)}},
    rank:{rank:rk.rank,next:rk.next,toNext:rk.toNext,team:team},
    drop:{name:drop?s_(drop.NAME):'',own:fcE_(by('SELLER')),l1:fcE_(by('L1')),l2:fcE_(by('L2')),l3:fcE_(by('L3')),total:fcE_(by('SELLER')+teamDrop),teamEstimate:fcE_(fcBracket_(teamDrop)),active:drop?fcDropActive_(fid,drop):true},
    tier:{pieces:pieces,target:tierN,low:fcE_((fcRateMap_()[Object.keys(fcRateMap_())[0]]||{}).s1||0)},
    rates:Object.keys(fcRateMap_()).map(function(k){var r=fcRateMap_()[k];return {name:r.name,s1:fcE_(r.s1),s2:fcE_(r.s2)};}),
    team:{l1:l1.map(function(x){return mem(x,1);}),l2:l2.map(function(x){return mem(x,2);}),l3:l3.map(function(x){return mem(x,3);})},
    wallet:{pending:fcE_(wallet.pending),confirmed:fcE_(wallet.confirmed),teamOnHold:fcE_(wallet.teamOnHold),inPayout:fcE_(wallet.inPayout),paid:fcE_(wallet.paid),nextPayout:iso_(nextThu),min:cfgNum_('FC_MIN_PAYOUT_EGP',200)},
    sales:sales,payouts:payouts,badges:badges,events:events,linkDays:cfgNum_('FC_LINK_DAYS',7)
  };
}
var FC_PUBLIC_ROUTES={ fclogin:fcLogin_, fcverify:fcVerifyDevice_, fcsetpassword:fcSetPassword_, fcforgot:fcForgot_, fcreset:fcReset_, fclogout:fcLogout_, fcdashboard:fcDashboard_, fcprofile:fcSaveProfile_,
  fccheck:function(p){ fcEnsure_(); var f=fcByCode_(p.code); return {valid:!!(f&&up_(f.STATUS)==='ACTIVE')}; } };

/* =====================================================================
 * ADMIN
 * ===================================================================== */
function fcNextTopLabel_(){ var used={}; rows_('FC_FOUNDERS').forEach(function(f){ if(!s_(f.SPONSOR_ID)) used[s_(f.LABEL)]=1; });
  for(var n=0;n<100000;n++){ var x=n, s=''; do{ s=String.fromCharCode(65+x%26)+s; x=Math.floor(x/26)-1; }while(x>=0); if(!used[s]) return s; } }
function fcUniqueCode_(){ var used={}; rows_('FC_FOUNDERS').forEach(function(f){used[s_(f.CODE)]=1;}); for(var i=0;i<50;i++){ var c=fcRand_(6); if(!used[c]) return c; } throw err_('FC_CODE_FAIL','Try again.'); }
/** Who brought this phone? = the Founder code on their earliest order that had one. */
function fcSponsorFromOrders_(phone){ var ph=fcPhone_(phone), os=rows_('ORDERS').filter(function(o){return fcPhone_(o.PHONE)===ph&&up_(o.FC_CODE);}).sort(function(a,b){return ms_(a.CREATED_AT)-ms_(b.CREATED_AT);});
  for(var i=0;i<os.length;i++){ var f=fcByCode_(os[i].FC_CODE); if(f) return f; } return null; }
function w_fcCreateFounder_(p,sess){
  fcEnsure_();
  var name=req_(p.name,'FC_NAME_REQUIRED',120), phone=fcPhone_(p.phone), email=email_(p.email); if(phone.length<10) throw err_('PHONE_INVALID','Enter a valid phone number.');
  var all=rows_('FC_FOUNDERS'); if(all.some(function(f){return fcPhone_(f.PHONE)===phone;})) throw err_('FC_EXISTS','A Founder with this phone already exists.'); if(all.some(function(f){return lo_(f.EMAIL)===email;})) throw err_('FC_EXISTS','A Founder with this email already exists.');
  var sp=null, how='';
  if(s_(p.sponsorId)==='NONE'){ sp=null; how='Top level (chosen)'; }
  else if(s_(p.sponsorId)){ sp=find_('FC_FOUNDERS','FOUNDER_ID',p.sponsorId); if(!sp) throw err_('FC_SPONSOR_NOT_FOUND','Sponsor not found.'); how='Chosen by admin'; }
  else { sp=fcSponsorFromOrders_(phone); how=sp?'Bought through '+s_(sp.LABEL)+"'s link":'Top level'; }
  if(sp&&(fcPhone_(sp.PHONE)===phone)) throw err_('FC_SELF_SPONSOR','A Founder cannot sponsor themselves.');
  var label, t=now_();
  if(sp){ var seq=num_(sp.CHILD_SEQ,0)+1; patch_('FC_FOUNDERS',sp._row,{CHILD_SEQ:seq,UPDATED_AT:t}); label=s_(sp.LABEL)+'.'+seq; } else label=fcNextTopLabel_();
  var temp=fcRand_(4,'ABCDEFGHJKMNPQRSTUVWXYZ')+fcRand_(4,'23456789'), salt=Utilities.getUuid(), owned=bool_(p.owner,false)||rows_('ORDERS').some(function(o){return fcPhone_(o.PHONE)===phone&&up_(o.ORDER_STATUS)==='DELIVERED';});
  var f={FOUNDER_ID:uuid_('FDR'),LABEL:label,CODE:fcUniqueCode_(),NAME:T_(name),PHONE:T_(phone),EMAIL:email,SPONSOR_ID:sp?s_(sp.FOUNDER_ID):'',CHILD_SEQ:0,STATUS:'ACTIVE',LINK_ACTIVE:owned?'TRUE':'FALSE',OWNER_SOURCE:owned?(bool_(p.owner,false)?'Confirmed by admin':'Delivered order'):'',PASS_SALT:salt,PASS_HASH:fcPwHash_(salt,temp),MUST_CHANGE:'TRUE',FAILS:0,LANG:lo_(p.lang)==='ar'?'ar':'en',CREATED_AT:t,CREATED_BY:s_(sess.adminId),UPDATED_AT:t,NOTES:T_(how)};
  insert_('FC_FOUNDERS',f); fcLog_(null,'FOUNDER_CREATED','','',0,'ADMIN '+s_(sess.adminId),label+' '+name+' · '+how);
  audit_('ADMIN',sess.adminId,'FC_FOUNDER_CREATED','FC_FOUNDER',f.FOUNDER_ID,null,{label:label,sponsor:f.SPONSOR_ID},null);
  var link=s_(cfg_('FC_LINK_BASE','https://temporaryeg26-afk.github.io/order/?fc='))+f.CODE, dash=s_(cfg_('FC_DASHBOARD_URL',''));
  fcMail_(email,'Welcome to the TEMPORARY™ Founders Club','<h2 style="font-family:Georgia,serif;font-weight:normal;margin:0 0 8px">Welcome, '+escHtml_(name.split(' ')[0])+'.</h2><p style="color:#d9c3b7">You are now a Founder. Every order placed through your link pays you, and your team pays you too, up to 3 levels.</p>'+
    '<p style="margin:16px 0 4px;color:#9c8a82;font-size:12px">YOUR LINK</p><div style="background:#0b0809;border:1px dashed #d4b06a;border-radius:10px;padding:10px;color:#f3dda4;word-break:break-all">'+link+'</div>'+
    '<p style="margin:16px 0 4px;color:#9c8a82;font-size:12px">SIGN IN</p><p>Phone: <b>'+phone+'</b><br>Temporary password: <b style="color:#f3dda4;letter-spacing:2px">'+temp+'</b><br><span style="color:#9c8a82;font-size:12px">You will set your own password the first time you sign in.</span></p>'+fcBtn_(dash,'Open my dashboard')+
    '<div dir="rtl" style="margin-top:20px;border-top:1px solid #3a2a24;padding-top:14px;color:#d9c3b7">أهلاً بيك في Founders Club. أي طلب من لينكك بيكسبك، وفريقك بيكسبك كمان لحد ٣ مستويات.<br>اللينك بتاعك فوق، وتسجيل الدخول برقم موبايلك وكلمة السر المؤقتة، وهتغيرها أول مرة تدخل.</div>'+
    '<p style="color:#9c8a82;font-size:12px;margin-top:14px">Your link counts for '+cfgNum_('FC_LINK_DAYS',7)+' days after someone clicks it. Tip: on your phone, open the dashboard and choose "Add to Home Screen".</p>');
  return {founder:fcAdminRow_(f,{}),tempPasswordSent:true,sponsorHow:how,noRevision:true};
}
function fcAdminRow_(f,extra){ extra=extra||{}; return {id:s_(f.FOUNDER_ID),label:s_(f.LABEL),code:s_(f.CODE),name:s_(f.NAME),phone:s_(f.PHONE),email:s_(f.EMAIL),sponsorId:s_(f.SPONSOR_ID),status:up_(f.STATUS),owner:bool_(f.LINK_ACTIVE,false),ownerSource:s_(f.OWNER_SOURCE),wallet:s_(f.WALLET_METHOD)?(s_(f.WALLET_METHOD)+' · '+s_(f.WALLET_NUMBER)):'',walletName:s_(f.WALLET_NAME),created:iso_(f.CREATED_AT),notes:s_(f.NOTES),team:extra.team||0,direct:extra.direct||0,pieces:extra.pieces||0,balance:extra.balance||0,returns:extra.returns||0,rank:extra.rank||'SELLER'}; }
function fcBalances_(){ var b={}, lines={};
  rows_('FC_LINES').forEach(function(l){ if(up_(l.STATUS)!=='APPROVED') return; var k=s_(l.FOUNDER_ID); b[k]=(b[k]||0)+num_(l.AMOUNT_MILLI,0); (lines[k]=lines[k]||[]).push(l); }); return {sum:b,lines:lines}; }
function r_fcOverview_(p,sess){
  fcEnsure_();
  var map=fcFounders_(), ch=fcChildren_(map), drop=fcOpenDrop_(), did=drop?s_(drop.DROP_ID):'', lines=rows_('FC_LINES'), bal=fcBalances_().sum, soldBy={}, cnt={}, ret={};
  lines.forEach(function(l){ if(up_(l.ROLE)!=='SELLER') return; var k=s_(l.FOUNDER_ID); cnt[k]=(cnt[k]||0)+1; if(up_(l.STATUS)==='CANCELLED') ret[k]=(ret[k]||0)+1; if(s_(l.DROP_ID)===did&&fcLive_(l)) soldBy[k]=(soldBy[k]||0)+num_(l.QTY,0); });
  var founders=Object.keys(map).map(function(id){ var f=map[id], team=fcDownCount_(id,ch); return fcAdminRow_(f,{team:team,direct:(ch[id]||[]).length,pieces:soldBy[id]||0,balance:fcE_(bal[id]||0),returns:cnt[id]?Math.round(100*(ret[id]||0)/cnt[id]):0,rank:fcRank_(team).rank}); })
    .sort(function(a,b){ var A=a.label.split('.'), B=b.label.split('.'); for(var i=0;i<Math.max(A.length,B.length);i++){ if(A[i]===undefined) return -1; if(B[i]===undefined) return 1; var x=/^\d+$/.test(A[i])?Number(A[i]):A[i], y=/^\d+$/.test(B[i])?Number(B[i]):B[i]; if(typeof x===typeof y){ if(typeof x==='number'){ if(x!==y) return x-y; } else { if(x.length!==y.length) return x.length-y.length; if(x!==y) return x<y?-1:1; } } } return 0; });
  var ready=lines.filter(function(l){return up_(l.STATUS)==='READY';}), byO={};
  ready.forEach(function(l){ var k=s_(l.ORDER_ID); if(!byO[k]) byO[k]={orderId:k,order:s_(l.ORDER_NUMBER),seller:'',sellerLabel:'',sellerOwner:true,delivered:iso_(l.DELIVERED_AT),items:{},lines:[]}; var o=byO[k], f=map[s_(l.FOUNDER_ID)]||{};
    if(up_(l.ROLE)==='SELLER'){ o.seller=s_(f.NAME); o.sellerLabel=s_(f.LABEL); o.sellerOwner=bool_(f.LINK_ACTIVE,false); o.items[s_(l.ORDER_ITEM_ID)+s_(l.TIER)]=s_(l.PRODUCT_NAME)+' ×'+num_(l.QTY,0); }
    o.lines.push({id:s_(l.LINE_ID),role:up_(l.ROLE),name:s_(f.NAME),label:s_(f.LABEL),amount:fcE_(l.AMOUNT_MILLI),product:s_(l.PRODUCT_NAME),qty:num_(l.QTY,0)}); });
  var approvals=Object.keys(byO).map(function(k){ var o=byO[k]; o.items=Object.keys(o.items).map(function(x){return o.items[x];}).join(', '); o.total=o.lines.reduce(function(n,l){return n+l.amount;},0); return o; });
  var top=founders.slice().sort(function(a,b){return b.pieces-a.pieces;}).filter(function(f){return f.pieces>0;}).slice(0,3);
  var linkSales=lines.filter(function(l){return up_(l.ROLE)==='SELLER'&&s_(l.DROP_ID)===did&&fcLive_(l);}), pcs=linkSales.reduce(function(n,l){return n+num_(l.QTY,0);},0);
  var orderIds={}; linkSales.forEach(function(l){orderIds[s_(l.ORDER_ID)]=1;}); var revenue=0; Object.keys(orderIds).forEach(function(id){ var o=find_('ORDERS','ORDER_ID',id); if(o) revenue+=num_(o.TOTAL,0)-num_(o.DELIVERY_FEE,0); });
  var comm=lines.filter(function(l){return s_(l.DROP_ID)===did&&fcLive_(l)&&up_(l.ROLE)!=='ADJ';}).reduce(function(n,l){return n+num_(l.AMOUNT_MILLI,0);},0);
  var payable=Object.keys(bal).reduce(function(n,k){ return n+(bal[k]>=fcP_(cfgNum_('FC_MIN_PAYOUT_EGP',200))?bal[k]:0); },0);
  return {founders:founders,approvals:approvals,top:top,drop:drop?{id:did,name:s_(drop.NAME),status:up_(drop.STATUS),started:iso_(drop.STARTED_AT),soldOut:iso_(drop.SOLD_OUT_AT)}:null,
    kpi:{founders:founders.length,linkPieces:pcs,waiting:approvals.length,payable:fcE_(payable),commissionPct:revenue?Math.round(1000*fcE_(comm)/revenue)/10:0},
    flags:rows_('FC_FLAGS').filter(function(x){return up_(x.STATUS)==='OPEN';}).slice(-50).reverse().map(function(x){return {id:s_(x.FLAG_ID),at:iso_(x.AT),type:s_(x.TYPE),founder:s_((map[s_(x.FOUNDER_ID)]||{}).LABEL)+' '+s_((map[s_(x.FOUNDER_ID)]||{}).NAME),order:s_((find_('ORDERS','ORDER_ID',x.ORDER_ID)||{}).ORDER_NUMBER),detail:s_(x.DETAIL)};}),
    settings:{shoutouts:bool_(cfg_('FC_SHOUTOUTS','TRUE'),true),linkBase:s_(cfg_('FC_LINK_BASE','')),dashboard:s_(cfg_('FC_DASHBOARD_URL',''))}};
}
function r_fcFounder_(p,sess){
  fcEnsure_(); var f=find_('FC_FOUNDERS','FOUNDER_ID',p.id); if(!f) throw err_('FC_NOT_FOUND','Founder not found.');
  var map=fcFounders_(), lines=rows_('FC_LINES').filter(function(l){return s_(l.FOUNDER_ID)===s_(f.FOUNDER_ID);}).reverse().slice(0,200);
  return {founder:fcAdminRow_(f,{}),sponsor:f.SPONSOR_ID?fcAdminRow_(map[s_(f.SPONSOR_ID)]||{},{}):null,
    lines:lines.map(function(l){return {id:s_(l.LINE_ID),order:s_(l.ORDER_NUMBER),role:up_(l.ROLE),product:s_(l.PRODUCT_NAME),qty:num_(l.QTY,0),amount:fcE_(l.AMOUNT_MILLI),status:up_(l.STATUS),at:iso_(l.CREATED_AT),drop:s_(l.DROP_ID),reason:s_(l.CANCEL_REASON)};}),
    ledger:rows_('FC_LEDGER').filter(function(x){return s_(x.FOUNDER_ID)===s_(f.FOUNDER_ID)||s_(x.NOTE).indexOf(s_(f.FOUNDER_ID))>=0;}).slice(-80).reverse().map(function(x){return {at:iso_(x.AT),event:s_(x.EVENT),from:s_(x.FROM_STATUS),to:s_(x.TO_STATUS),amount:fcE_(x.AMOUNT_MILLI),actor:s_(x.ACTOR),note:s_(x.NOTE)};})};
}
function w_fcUpdateFounder_(p,sess){
  fcEnsure_(); var f=find_('FC_FOUNDERS','FOUNDER_ID',p.id); if(!f) throw err_('FC_NOT_FOUND','Founder not found.'); var patch={UPDATED_AT:now_()}, note=[];
  if(p.status){ var st=up_(p.status); if(['ACTIVE','SUSPENDED'].indexOf(st)<0) throw err_('FC_STATUS_INVALID','Invalid status.'); patch.STATUS=st; note.push('status '+st);
    if(st==='SUSPENDED') rows_('FC_SESSIONS').forEach(function(r){ if(s_(r.FOUNDER_ID)===s_(f.FOUNDER_ID)&&!s_(r.REVOKED_AT)) patch_('FC_SESSIONS',r._row,{REVOKED_AT:now_()}); }); }
  if(p.owner!==undefined){ patch.LINK_ACTIVE=bool_(p.owner,false)?'TRUE':'FALSE'; patch.OWNER_SOURCE=bool_(p.owner,false)?'Confirmed by admin':''; note.push('owner '+patch.LINK_ACTIVE); }
  if(p.email){ patch.EMAIL=email_(p.email); note.push('email'); }
  if(p.name){ patch.NAME=T_(req_(p.name,'FC_NAME_REQUIRED',120)); }
  patch_('FC_FOUNDERS',f._row,patch); fcLog_(null,'FOUNDER_UPDATED','','',0,'ADMIN '+s_(sess.adminId),s_(f.LABEL)+' '+note.join(', ')+(p.reason?' · '+s_(p.reason):''));
  audit_('ADMIN',sess.adminId,'FC_FOUNDER_UPDATED','FC_FOUNDER',s_(f.FOUNDER_ID),null,patch,{reason:s_(p.reason)}); return {ok:true,noRevision:true};
}
/** Move a Founder (and their whole team) under a new sponsor. Logged, loop-safe, relabels the subtree. */
function w_fcMoveFounder_(p,sess){
  fcEnsure_(); var reason=req_(p.reason,'FC_REASON_REQUIRED',300), map=fcFounders_(), f=map[s_(p.id)]; if(!f) throw err_('FC_NOT_FOUND','Founder not found.');
  var to=s_(p.sponsorId)==='NONE'?null:map[s_(p.sponsorId)]; if(s_(p.sponsorId)!=='NONE'&&!to) throw err_('FC_SPONSOR_NOT_FOUND','Sponsor not found.');
  var ch=fcChildren_(map); if(to){ var st=[s_(f.FOUNDER_ID)], seen={}; while(st.length){ var x=st.pop(); if(x===s_(to.FOUNDER_ID)) throw err_('FC_LOOP','You cannot move a Founder under someone in their own team.'); if(seen[x]) continue; seen[x]=1; (ch[x]||[]).forEach(function(c){st.push(s_(c.FOUNDER_ID));}); } }
  var t=now_(), old=s_(f.LABEL), newLabel;
  if(to){ var seq=num_(to.CHILD_SEQ,0)+1; patch_('FC_FOUNDERS',to._row,{CHILD_SEQ:seq,UPDATED_AT:t}); newLabel=s_(to.LABEL)+'.'+seq; } else newLabel=fcNextTopLabel_();
  patch_('FC_FOUNDERS',f._row,{SPONSOR_ID:to?s_(to.FOUNDER_ID):'',LABEL:newLabel,UPDATED_AT:t});
  rows_('FC_FOUNDERS').forEach(function(x){ var L=s_(x.LABEL); if(L.indexOf(old+'.')===0&&s_(x.FOUNDER_ID)!==s_(f.FOUNDER_ID)) patch_('FC_FOUNDERS',x._row,{LABEL:newLabel+L.slice(old.length),UPDATED_AT:t}); });
  fcLog_(null,'FOUNDER_MOVED','','',0,'ADMIN '+s_(sess.adminId),s_(f.FOUNDER_ID)+' '+old+' → '+newLabel+' · '+reason);
  audit_('ADMIN',sess.adminId,'FC_FOUNDER_MOVED','FC_FOUNDER',s_(f.FOUNDER_ID),{label:old},{label:newLabel},{reason:reason});
  return {ok:true,label:newLabel,noRevision:true};
}
function w_fcResetPassword_(p,sess){
  fcEnsure_(); var f=find_('FC_FOUNDERS','FOUNDER_ID',p.id); if(!f) throw err_('FC_NOT_FOUND','Founder not found.');
  var temp=fcRand_(4,'ABCDEFGHJKMNPQRSTUVWXYZ')+fcRand_(4,'23456789'), salt=Utilities.getUuid();
  patch_('FC_FOUNDERS',f._row,{PASS_SALT:salt,PASS_HASH:fcPwHash_(salt,temp),MUST_CHANGE:'TRUE',FAILS:0,LOCK_UNTIL:'',UPDATED_AT:now_()});
  rows_('FC_SESSIONS').forEach(function(r){ if(s_(r.FOUNDER_ID)===s_(f.FOUNDER_ID)&&!s_(r.REVOKED_AT)) patch_('FC_SESSIONS',r._row,{REVOKED_AT:now_()}); });
  fcMail_(f.EMAIL,'Your new Founders Club password','<p>Your password was reset by TEMPORARY™.</p><p>Temporary password: <b style="color:#f3dda4;letter-spacing:2px">'+temp+'</b></p><p style="color:#9c8a82">You will set your own password when you sign in.</p>'+fcBtn_(cfg_('FC_DASHBOARD_URL',''),'Sign in'));
  fcLog_(null,'PASSWORD_RESET','','',0,'ADMIN '+s_(sess.adminId),s_(f.FOUNDER_ID)); return {ok:true,noRevision:true};
}
function w_fcApprove_(p,sess){
  fcEnsure_(); var ids=(Array.isArray(p.lineIds)?p.lineIds:[]).map(s_), t=now_(), map=fcFounders_(), done=0, held=0, skipped=[], per={};
  if(p.all) ids=rows_('FC_LINES').filter(function(l){return up_(l.STATUS)==='READY';}).map(function(l){return s_(l.LINE_ID);});
  var set={}; ids.forEach(function(i){set[i]=1;});
  rows_('FC_LINES').forEach(function(l){ if(!set[s_(l.LINE_ID)]) return; if(up_(l.STATUS)!=='READY'){ skipped.push(s_(l.ORDER_NUMBER)+': '+up_(l.STATUS)); return; }
    if(up_(l.ROLE)==='SELLER'&&!bool_((map[s_(l.FOUNDER_ID)]||{}).LINK_ACTIVE,false)){ skipped.push(s_(l.ORDER_NUMBER)+': seller link not active (does not own the product yet)'); return; }
    var who='ADMIN '+s_(sess.adminId), amt;
    if(fcTeamLine_(l)){
      if(!fcDropActive_(s_(l.FOUNDER_ID),find_('FC_DROPS','DROP_ID',l.DROP_ID))){ patch_('FC_LINES',l._row,{STATUS:'HELD',APPROVED_AT:t,APPROVED_BY:s_(sess.adminId),UPDATED_AT:t}); fcLog_(l,'HELD','READY','HELD',null,who,'Approved, held until this Founder makes 1 sale or purchase this drop'); held++; return; }
      amt=fcApproveTeamLine_(l,who,t);
    } else { patch_('FC_LINES',l._row,{STATUS:'APPROVED',APPROVED_AT:t,APPROVED_BY:s_(sess.adminId),UPDATED_AT:t}); fcLog_(l,'APPROVED','READY','APPROVED',null,who,''); amt=num_(l.AMOUNT_MILLI,0); }
    done++; per[s_(l.FOUNDER_ID)]=(per[s_(l.FOUNDER_ID)]||0)+amt; });
  Object.keys(per).forEach(function(fid){ var f=map[fid]; if(f) fcMail_(f.EMAIL,'✓ Confirmed: '+fcEgp_(per[fid])+' is yours','<h2 style="font-family:Georgia,serif;font-weight:normal">Confirmed ✓</h2><div style="font-size:28px;color:#f3dda4">'+fcEgp_(per[fid])+'</div><p style="color:#d9c3b7">The return window passed and TEMPORARY™ approved it. It goes into the next Thursday payout.</p><p dir="rtl">اتأكدت ✓ وهتنزل في قبض يوم الخميس.</p>'+fcBtn_(cfg_('FC_DASHBOARD_URL',''),'Open my dashboard')); });
  audit_('ADMIN',sess.adminId,'FC_APPROVED','FC_LINES',String(done),null,{lines:done},null);
  if(held) skipped.push(held+' team line(s) approved but HELD: that Founder has no sale or purchase this drop yet (released automatically when they do)');
  return {approved:done,held:held,skipped:skipped,noRevision:true};
}
function w_fcReject_(p,sess){
  fcEnsure_(); var reason=req_(p.reason,'FC_REASON_REQUIRED',200), ids={}; (Array.isArray(p.lineIds)?p.lineIds:[]).forEach(function(i){ids[s_(i)]=1;}); var t=now_(), n=0;
  rows_('FC_LINES').forEach(function(l){ if(ids[s_(l.LINE_ID)]){ fcCancelLine_(l,reason,'ADMIN '+s_(sess.adminId),t); n++; } });
  return {rejected:n,noRevision:true};
}
function r_fcRates_(){ fcEnsure_(); var used={}; rows_('FC_RATES').forEach(function(r){used[s_(r.PRODUCT_ID)]=1;});
  return {rates:rows_('FC_RATES').map(function(r){return {productId:s_(r.PRODUCT_ID),name:s_(r.PRODUCT_NAME),s1:num_(r.SELLER_1_50,0),s2:num_(r.SELLER_51_PLUS,0),l1:num_(r.LEVEL_1,0),l2:num_(r.LEVEL_2,0),l3:num_(r.LEVEL_3,0),active:bool_(r.ACTIVE,true)};}),
    products:rows_('PRODUCTS').filter(function(p){return !used[s_(p.PRODUCT_ID)];}).map(function(p){return {productId:s_(p.PRODUCT_ID),name:s_(p.PRODUCT_NAME)};})}; }
function w_fcSaveRate_(p,sess){
  fcEnsure_(); var id=req_(p.productId,'FC_PRODUCT_REQUIRED',60), prod=find_('PRODUCTS','PRODUCT_ID',id), r=find_('FC_RATES','PRODUCT_ID',id), v=function(k){ var n=Number(p[k]); if(!isFinite(n)||n<0) throw err_('FC_RATE_INVALID','Rates must be 0 or more.'); return n; };
  var row={PRODUCT_ID:id,PRODUCT_NAME:s_(prod?prod.PRODUCT_NAME:(r?r.PRODUCT_NAME:id)),SELLER_1_50:v('s1'),SELLER_51_PLUS:v('s2'),LEVEL_1:v('l1'),LEVEL_2:v('l2'),LEVEL_3:v('l3'),ACTIVE:p.active===false?'FALSE':'TRUE',UPDATED_AT:now_()};
  if(r) patch_('FC_RATES',r._row,row); else insert_('FC_RATES',row);
  fcLog_(null,'RATE_CHANGED','','',0,'ADMIN '+s_(sess.adminId),row.PRODUCT_NAME+' '+[row.SELLER_1_50,row.SELLER_51_PLUS,row.LEVEL_1,row.LEVEL_2,row.LEVEL_3].join('/')+' (applies from the next drop)');
  return {ok:true,note:'New rates apply from the next drop. The open drop keeps the rates it started with.',noRevision:true};
}
function r_fcDrops_(){ fcEnsure_(); return {drops:rows_('FC_DROPS').slice().reverse().map(function(d){return {id:s_(d.DROP_ID),name:s_(d.NAME),status:up_(d.STATUS),started:iso_(d.STARTED_AT),soldOut:iso_(d.SOLD_OUT_AT),closed:iso_(d.CLOSED_AT)};})}; }
function w_fcOpenDrop_(p,sess){
  fcEnsure_(); var name=req_(p.name,'FC_NAME_REQUIRED',60); if(rows_('FC_DROPS').some(function(d){return up_(d.STATUS)==='OPEN';})) throw err_('FC_DROP_OPEN','Close the current drop first.');
  var id='DROP-'+name.replace(/[^A-Za-z0-9]+/g,'').toUpperCase().slice(0,16)+'-'+Utilities.formatDate(now_(),'Africa/Cairo','yyMMdd');
  insert_('FC_DROPS',{DROP_ID:id,NAME:T_(name),STATUS:'OPEN',STARTED_AT:now_(),RATES_JSON:JSON.stringify(fcRateMap_())});
  fcEvent_('DROP',"",'🚀 '+name+' is LIVE. Share your link now!','🚀 '+name+' نزل! ابعت لينكك دلوقتي');
  fcLog_(null,'DROP_OPENED','','',0,'ADMIN '+s_(sess.adminId),id); return {ok:true,id:id,noRevision:true};
}
function w_fcSoldOut_(p,sess){ fcEnsure_(); var d=find_('FC_DROPS','DROP_ID',p.id); if(!d) throw err_('FC_NOT_FOUND','Drop not found.'); patch_('FC_DROPS',d._row,{SOLD_OUT_AT:now_()}); fcEvent_('SOLDOUT','','🏆 '+s_(d.NAME)+' is SOLD OUT. Legends.','🏆 '+s_(d.NAME)+' خلص! أساطير'); fcLog_(null,'DROP_SOLD_OUT','','',0,'ADMIN '+s_(sess.adminId),s_(d.DROP_ID)); return {ok:true,noRevision:true}; }
function w_fcCloseDrop_(p,sess){
  fcEnsure_(); var d=find_('FC_DROPS','DROP_ID',p.id); if(!d) throw err_('FC_NOT_FOUND','Drop not found.'); if(up_(d.STATUS)==='CLOSED') throw err_('FC_DROP_CLOSED','Already closed.');
  patch_('FC_DROPS',d._row,{STATUS:'CLOSED',CLOSED_AT:now_()});
  var who='ADMIN '+s_(sess.adminId), t=now_(), ids={}; d=find_('FC_DROPS','DROP_ID',p.id);
  rows_('FC_LINES').forEach(function(l){ if(s_(l.DROP_ID)===s_(d.DROP_ID)&&up_(l.STATUS)==='HELD') ids[s_(l.FOUNDER_ID)]=1; });
  Object.keys(ids).forEach(function(fid){ if(fcDropActive_(fid,d)) fcReleaseHeld_(fid,who); else rows_('FC_LINES').forEach(function(l){ if(s_(l.FOUNDER_ID)===fid&&s_(l.DROP_ID)===s_(d.DROP_ID)&&up_(l.STATUS)==='HELD') fcCancelLine_(l,'No sale or purchase in this drop (active rule)',who,t); }); });
  fcLog_(null,'DROP_CLOSED','','',0,who,s_(d.DROP_ID)+' · held team money settled for '+Object.keys(ids).length+' Founders');
  return {ok:true,founders:Object.keys(ids).length,noRevision:true};
}
function r_fcPayouts_(){ fcEnsure_(); var map=fcFounders_(), b=fcBalances_(), min=fcP_(cfgNum_('FC_MIN_PAYOUT_EGP',200));
  var due=Object.keys(b.sum).filter(function(k){return b.sum[k]>0;}).map(function(k){ var f=map[k]||{}; return {id:k,label:s_(f.LABEL),name:s_(f.NAME),amount:fcE_(b.sum[k]),eligible:b.sum[k]>=min&&!!s_(f.WALLET_METHOD),wallet:s_(f.WALLET_METHOD)?s_(f.WALLET_METHOD)+' · '+s_(f.WALLET_NUMBER):'',walletName:s_(f.WALLET_NAME),status:up_(f.STATUS)}; });
  return {due:due,min:fcE_(min),payouts:rows_('FC_PAYOUTS').slice(-200).reverse().map(function(x){return {id:s_(x.PAYOUT_ID),name:s_(x.NAME),phone:s_(x.PHONE),method:s_(x.METHOD),wallet:s_(x.WALLET),walletName:s_(x.WALLET_NAME),amount:fcE_(x.AMOUNT_MILLI),status:up_(x.STATUS),created:iso_(x.CREATED_AT),paid:iso_(x.PAID_AT),ref:s_(x.REFERENCE)};})}; }
function w_fcBuildPayout_(p,sess){
  fcEnsure_(); var map=fcFounders_(), b=fcBalances_(), min=fcP_(cfgNum_('FC_MIN_PAYOUT_EGP',200)), t=now_(), made=[];
  Object.keys(b.sum).forEach(function(fid){ var f=map[fid]; if(!f||up_(f.STATUS)!=='ACTIVE'||!s_(f.WALLET_METHOD)||b.sum[fid]<min) return;
    var id=uuid_('FPO'), ls=b.lines[fid];
    insert_('FC_PAYOUTS',{PAYOUT_ID:id,FOUNDER_ID:fid,NAME:s_(f.NAME),PHONE:s_(f.PHONE),METHOD:s_(f.WALLET_METHOD),WALLET:s_(f.WALLET_NUMBER),WALLET_NAME:s_(f.WALLET_NAME),AMOUNT_MILLI:Math.round(b.sum[fid]/10)*10,STATUS:'READY',LINE_IDS:ls.map(function(l){return s_(l.LINE_ID);}).join(','),CREATED_AT:t,CREATED_BY:s_(sess.adminId)});
    ls.forEach(function(l){ patch_('FC_LINES',l._row,{STATUS:'IN_PAYOUT',PAYOUT_ID:id,UPDATED_AT:t}); fcLog_(l,'IN_PAYOUT','APPROVED','IN_PAYOUT',null,'ADMIN '+s_(sess.adminId),id); });
    made.push(id); });
  return {created:made.length,noRevision:true};
}
function w_fcMarkPaid_(p,sess){
  fcEnsure_(); var ids={}; (Array.isArray(p.payoutIds)?p.payoutIds:[]).forEach(function(i){ids[s_(i)]=1;}); var t=now_(), n=0, map=fcFounders_();
  rows_('FC_PAYOUTS').forEach(function(x){ if(!ids[s_(x.PAYOUT_ID)]||up_(x.STATUS)!=='READY') return;
    patch_('FC_PAYOUTS',x._row,{STATUS:'PAID',PAID_AT:t,PAID_BY:s_(sess.adminId),REFERENCE:T_(s_(p.reference).slice(0,80))}); n++;
    rows_('FC_LINES').forEach(function(l){ if(s_(l.PAYOUT_ID)===s_(x.PAYOUT_ID)&&up_(l.STATUS)==='IN_PAYOUT'){ patch_('FC_LINES',l._row,{STATUS:'PAID',PAID_AT:t,UPDATED_AT:t}); fcLog_(l,'PAID','IN_PAYOUT','PAID',null,'ADMIN '+s_(sess.adminId),s_(x.PAYOUT_ID)); } });
    var f=map[s_(x.FOUNDER_ID)]; if(f) fcMail_(f.EMAIL,'💸 Payday: '+fcEgp_(x.AMOUNT_MILLI)+' sent','<h2 style="font-family:Georgia,serif;font-weight:normal">Payday 💸</h2><div style="font-size:30px;color:#f3dda4">'+fcEgp_(x.AMOUNT_MILLI)+'</div><p style="color:#d9c3b7">Sent to your '+escHtml_(s_(x.METHOD).replace('_',' '))+' ('+escHtml_(s_(x.WALLET).slice(-4))+'). Keep going, the next drop is yours.</p><p dir="rtl">فلوسك اتبعتت 💸</p>'+fcBtn_(cfg_('FC_DASHBOARD_URL',''),'Open my dashboard'));
  });
  return {paid:n,noRevision:true};
}
/** Cancel a payout that was built but not sent: lines go back to APPROVED. */
function w_fcCancelPayout_(p,sess){
  fcEnsure_(); var x=find_('FC_PAYOUTS','PAYOUT_ID',p.id); if(!x||up_(x.STATUS)!=='READY') throw err_('FC_PAYOUT_LOCKED','Only unsent payouts can be cancelled.'); var t=now_();
  patch_('FC_PAYOUTS',x._row,{STATUS:'CANCELLED',PAID_BY:s_(sess.adminId),PAID_AT:t});
  rows_('FC_LINES').forEach(function(l){ if(s_(l.PAYOUT_ID)===s_(x.PAYOUT_ID)&&up_(l.STATUS)==='IN_PAYOUT'){ patch_('FC_LINES',l._row,{STATUS:'APPROVED',PAYOUT_ID:'',UPDATED_AT:t}); fcLog_(l,'PAYOUT_CANCELLED','IN_PAYOUT','APPROVED',null,'ADMIN '+s_(sess.adminId),s_(x.PAYOUT_ID)); } });
  return {ok:true,noRevision:true};
}
function w_fcFlag_(p,sess){ fcEnsure_(); var x=find_('FC_FLAGS','FLAG_ID',p.id); if(!x) throw err_('FC_NOT_FOUND','Flag not found.'); patch_('FC_FLAGS',x._row,{STATUS:'CLOSED'}); return {ok:true,noRevision:true}; }
function w_fcSettings_(p,sess){ fcEnsure_(); if(p.shoutouts!==undefined) setCfg_('FC_SHOUTOUTS',bool_(p.shoutouts,true)?'TRUE':'FALSE','Founders Club'); return {ok:true,noRevision:true}; }
function w_fcShoutout_(p,sess){ fcEnsure_(); var en=req_(p.en,'FC_TEXT_REQUIRED',200); fcEvent_('ADMIN','',en,s_(p.ar).slice(0,200)||en); fcLog_(null,'SHOUTOUT','','',0,'ADMIN '+s_(sess.adminId),en); return {ok:true,noRevision:true}; }

var FC_ADMIN_READS={ fcOverview:r_fcOverview_, fcFounder:r_fcFounder_, fcRates:r_fcRates_, fcDrops:r_fcDrops_, fcPayouts:r_fcPayouts_ };
var FC_ADMIN_WRITES={
  fcCreateFounder:['CONTENT_WRITE',w_fcCreateFounder_], fcUpdateFounder:['CONTENT_WRITE',w_fcUpdateFounder_], fcMoveFounder:['CONTENT_WRITE',w_fcMoveFounder_], fcResetPassword:['CONTENT_WRITE',w_fcResetPassword_],
  fcApprove:['CONTENT_WRITE',w_fcApprove_], fcReject:['CONTENT_WRITE',w_fcReject_], fcSaveRate:['CONTENT_WRITE',w_fcSaveRate_],
  fcOpenDrop:['CONTENT_WRITE',w_fcOpenDrop_], fcSoldOut:['CONTENT_WRITE',w_fcSoldOut_], fcCloseDrop:['CONTENT_WRITE',w_fcCloseDrop_],
  fcBuildPayout:['CONTENT_WRITE',w_fcBuildPayout_], fcMarkPaid:['CONTENT_WRITE',w_fcMarkPaid_], fcCancelPayout:['CONTENT_WRITE',w_fcCancelPayout_],
  fcFlag:['CONTENT_WRITE',w_fcFlag_], fcSettings:['CONTENT_WRITE',w_fcSettings_], fcShoutout:['CONTENT_WRITE',w_fcShoutout_]
};

/* =====================================================================
 * TESTS — run TEMPORARY_FC_SELFTEST() from the editor. Pure maths, no sheet writes.
 * ===================================================================== */
function TEMPORARY_FC_SELFTEST(){
  var ok=[], eq=function(name,a,b){ ok.push((a===b?'PASS ':'FAIL ')+name+' → '+a+(a===b?'':' (expected '+b+')')); };
  var tier=function(n){ var lo=Math.min(n,50), hi=Math.max(0,n-50); return lo*200+hi*250; };
  eq('1. 10 pieces',tier(10),2000); eq('2. 60 pieces',tier(60),12500);
  eq('3. team example',tier(5)+100*70+500*40,28000);
  eq('5. bracket 80,000',fcE_(fcBracket_(fcP_(80000))),65000); eq('6. bracket 297,000',fcE_(fcBracket_(fcP_(297000))),144100);
  var map={A:{FOUNDER_ID:'A',STATUS:'ACTIVE',SPONSOR_ID:''},A1:{FOUNDER_ID:'A1',STATUS:'ACTIVE',SPONSOR_ID:'A'},A11:{FOUNDER_ID:'A11',STATUS:'ACTIVE',SPONSOR_ID:'A1'},A111:{FOUNDER_ID:'A111',STATUS:'ACTIVE',SPONSOR_ID:'A11'},A1111:{FOUNDER_ID:'A1111',STATUS:'ACTIVE',SPONSOR_ID:'A111'}};
  eq('4. uplines of A1111',fcUplines_('A1111',map).map(function(f){return f.FOUNDER_ID;}).join(','),'A111,A11,A1');
  map.A11.STATUS='SUSPENDED'; eq('banned upline skipped',fcUplines_('A1111',map).map(function(f){return f.FOUNDER_ID;}).join(','),'A111,A1,A');
  console.log(ok.join('\n')); return ok;
}
