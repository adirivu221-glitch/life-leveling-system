const KEY='lls_v3_save';
const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];

// Japan Standard Time (Asia/Tokyo) helpers
function jstParts(dateObj=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{
  timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false
 }).formatToParts(dateObj);
 const m={};parts.forEach(p=>m[p.type]=p.value);
 return {year:Number(m.year),month:Number(m.month),day:Number(m.day),hour:Number(m.hour)%24,minute:Number(m.minute),second:Number(m.second),dateStr:`${m.year}-${m.month}-${m.day}`};
}
const today=()=>jstParts().dateStr;
const toJstDateStr=iso=>jstParts(new Date(iso)).dateStr;
const weekKey=()=>{
 const p=jstParts();
 const j=new Date(Date.UTC(p.year,p.month-1,p.day));
 const day=j.getUTCDay()||7;
 j.setUTCDate(j.getUTCDate()-day+1);
 return j.toISOString().slice(0,10);
};
function addDaysStr(dateStr,delta){
 const [y,m,d]=dateStr.split('-').map(Number);
 const dt=new Date(Date.UTC(y,m-1,d+delta));
 return dt.toISOString().slice(0,10);
}
// Deadline for approving dateStr's multiplier: next day 02:00:00 JST
function multiplierDeadlineMs(dateStr){
 const nextDay=addDaysStr(dateStr,1);
 return new Date(`${nextDay}T02:00:00+09:00`).getTime();
}
function isBeforeMultiplierDeadline(dateStr){
 return Date.now()<=multiplierDeadlineMs(dateStr);
}

// 3 quests to permanently remove & never auto-recreate
const REMOVED_DEFAULT_QUEST_NAMES=new Set([
 'プログラミングに触れる',
 '英単語を15分学習する',
 '自分のメイン目標を進める'
]);

const defaults=()=>({
 playerName:'冒険者',level:1,exp:0,stage:1,rank:1,levelCap:10,targetDate:'2027-05-01',
 stats:{academic:0,physical:0,appearance:0,music:0,social:0,creation:0},
 quests:[],
 history:[],activeTimer:null,exploration:null,explores:0,materials:0,dayMode:'night',lastDaily:today(),lastWeekly:weekKey(),equippedTitle:'新米冒険者',
 calendar:{
  events:[],
  multipliers:{},
  notifications:{
   dailySummaryEnabled:false,
   dailySummaryTime:'08:00',
   sentLog:{}
  },
  aiHooks:{enabled:false,monthlyComments:{}}
 },
 training:{
  sessions:[],
  prHistory:[]
 }
});

function computeInitialLevelCap(level){
 const lv=Math.max(1,Number(level)||1);
 return Math.min(100,Math.ceil(lv/10)*10);
}

function sanitizeQuests(quests){
 if(!Array.isArray(quests))return [];
 return quests.filter(q=>q&&!REMOVED_DEFAULT_QUEST_NAMES.has(String(q.name||'').trim()));
}

function ensureStateShape(s){
 const def=defaults();
 if(!s||typeof s!=='object')return def;
 s.stats=Object.assign({},def.stats,s.stats||{});
 s.quests=Array.isArray(s.quests)?sanitizeQuests(s.quests):def.quests;
 if(!Array.isArray(s.history))s.history=[];
 s.level=Math.max(1,Number(s.level)||1);
 s.quests.forEach(q=>{
  if(q&&q.type==='main'&&typeof q.cleared!=='boolean'){
   q.cleared=Boolean(q.doneKey);
  }
 });
 const mainsInit=s.quests.filter(q=>q&&q.type==='main');
 if(mainsInit.length>0){
  const clInit=mainsInit.filter(q=>Boolean(q.cleared||q.doneKey)).length;
  const denom=mainsInit.length+1;
  s.levelCap=clInit>=mainsInit.length?100:Math.min(100,Math.max(1,Math.floor(100*((clInit+1)/denom))));
 }else if(typeof s.levelCap!=='number'||isNaN(s.levelCap)){
  s.levelCap=Math.min(100,Math.max(10,s.level));
 }
 if(!s.calendar||typeof s.calendar!=='object')s.calendar={events:[],multipliers:{},notifications:def.calendar.notifications,aiHooks:{enabled:false,monthlyComments:{}}};
 if(!Array.isArray(s.calendar.events))s.calendar.events=[];
 s.calendar.events.forEach(ev=>{
  if(typeof ev.notifyEnabled!=='boolean')ev.notifyEnabled=false;
  if(typeof ev.notifyBeforeMin!=='number'||isNaN(ev.notifyBeforeMin))ev.notifyBeforeMin=30;
 });
 if(!s.calendar.multipliers||typeof s.calendar.multipliers!=='object')s.calendar.multipliers={};
 if(!s.calendar.notifications||typeof s.calendar.notifications!=='object'){
  s.calendar.notifications={dailySummaryEnabled:false,dailySummaryTime:'08:00',sentLog:{}};
 }
 if(typeof s.calendar.notifications.dailySummaryEnabled!=='boolean')s.calendar.notifications.dailySummaryEnabled=false;
 if(!s.calendar.notifications.dailySummaryTime)s.calendar.notifications.dailySummaryTime='08:00';
 if(!s.calendar.notifications.sentLog||typeof s.calendar.notifications.sentLog!=='object')s.calendar.notifications.sentLog={};
 if(!s.calendar.aiHooks||typeof s.calendar.aiHooks!=='object')s.calendar.aiHooks={enabled:false,monthlyComments:{}};
 if(!s.training||typeof s.training!=='object')s.training={sessions:[],prHistory:[]};
 if(!Array.isArray(s.training.sessions))s.training.sessions=[];
 if(!Array.isArray(s.training.prHistory))s.training.prHistory=[];
 s.training.sessions=s.training.sessions.filter(sess=>sess&&typeof sess==='object').map(sess=>{
  const validSplit=['PUSH','PULL','LEG'].includes(sess.split)?sess.split:'PUSH';
  const exList=Array.isArray(sess.exercises)?sess.exercises.filter(ex=>ex&&typeof ex==='object'&&String(ex.name||'').trim()).map(ex=>({
   name:String(ex.name).trim(),
   sets:Array.isArray(ex.sets)?ex.sets.filter(st=>st&&typeof st==='object').map(st=>({
    weight:Math.max(0,Number(st.weight)||0),
    reps:Math.max(1,Math.round(Number(st.reps)||0))
   })):[]
  })).filter(ex=>ex.sets.length>0):[];
  return {
   id:sess.id||Date.now()+Math.floor(Math.random()*10000),
   date:typeof sess.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(sess.date)?sess.date:today(),
   split:validSplit,
   memo:typeof sess.memo==='string'?sess.memo:'',
   exercises:exList,
   createdAt:sess.createdAt||new Date().toISOString()
  };
 });
 return s;
}

let state;
try{state=ensureStateShape(JSON.parse(localStorage.getItem(KEY))||defaults())}catch{state=defaults()}
backupAndMergeHistoricalTraining();
function save(){localStorage.setItem(KEY,JSON.stringify(state))}
function xpNeed(){return 100+(state.level-1)*8}
function typeName(t){return({daily:'デイリー',weekly:'ウィークリー',main:'メイン',side:'サイド',challenge:'チャレンジ'})[t]||t}
function statName(s){return({academic:'アカデミック',physical:'フィジカル',appearance:'アピアランス',music:'ミュージック',social:'ソーシャル',creation:'クリエーション'})[s]||s}

// Dynamic Level Cap based on Main Quests: 100 * (clearedMainCount / totalMainCount)
function getMainQuests(){
 return (state.quests||[]).filter(q=>q&&q.type==='main');
}
function isMainQuestCleared(q){
 return Boolean(q&&(q.cleared===true||q.doneKey));
}
function calcDynamicLevelCap(){
 const mains=getMainQuests();
 const total=mains.length;
 if(total<=0){
  // 0 main quests registered: safe fallback without NaN or lowering current level
  return Math.min(100,Math.max(10,Number(state.level)||1));
 }
 const cleared=mains.filter(isMainQuestCleared).length;
 if(cleared>=total)return 100;
  const denom=total+1;
 return Math.min(100,Math.max(1,Math.floor(100*((cleared+1)/denom))));
}
function syncLevelCap(){
 const prevCap=typeof state.levelCap==='number'&&!isNaN(state.levelCap)?state.levelCap:calcDynamicLevelCap();
 const nextCap=calcDynamicLevelCap();
 state.levelCap=nextCap;
 // Never lower current level when cap decreases; only cap future level-ups
 return {prevCap,nextCap};
}
function getLevelCap(){
 syncLevelCap();
 return Math.min(100,Math.max(0,Number(state.levelCap)||0));
}
function isAtLevelCap(){
 const cap=getLevelCap();
 return state.level>=cap&&state.level<100;
}

// Calendar categories
const CAL_CATEGORIES={
 parttime:{label:'バイト',cls:'cat-parttime',countable:true},
 play:{label:'遊び・外出',cls:'cat-play',countable:true},
 other:{label:'その他',cls:'cat-other',countable:true},
 university:{label:'大学',cls:'cat-university',countable:false},
 workout:{label:'筋トレ',cls:'cat-workout',countable:false},
 study:{label:'勉強',cls:'cat-study',countable:false}
};
const COUNTABLE_CATS=new Set(['parttime','play','other']);

// Calendar UI state (JST current month & selected date)
const initJst=jstParts();
let calViewYear=initJst.year;
let calViewMonth=initJst.month;
let calSelectedDate=initJst.dateStr;

function calcMultiplierFromCount(count){
 if(count<=0)return 1.00;
 if(count===1)return 1.125;
 if(count===2)return 1.25;
 if(count===3)return 1.375;
 if(count===4)return 1.50;
 if(count===5)return 1.625;
 return 1.75;
}
function formatMult(m){
 return Number(m).toFixed(m*1000%10===0?2:3)+'倍';
}
function getEventsForDate(dateStr){
 return state.calendar.events
  .filter(e=>e.date===dateStr)
  .sort((a,b)=>(a.startTime||'00:00').localeCompare(b.startTime||'00:00'));
}
function getCountableEventCount(dateStr){
 return getEventsForDate(dateStr).filter(e=>COUNTABLE_CATS.has(e.category)).length;
}
function getProposedMultiplier(dateStr){
 return calcMultiplierFromCount(getCountableEventCount(dateStr));
}
function settleExpiredMultipliers(){
 const checkedDates=new Set([
  ...state.calendar.events.map(e=>e.date),
  ...Object.keys(state.calendar.multipliers)
 ]);
 checkedDates.forEach(dateStr=>{
  const rec=state.calendar.multipliers[dateStr];
  if(!isBeforeMultiplierDeadline(dateStr)){
   if(!rec||!rec.approved){
    state.calendar.multipliers[dateStr]={
     approved:false,
     lockedDefault:true,
     multiplier:1.00,
     settledAt:new Date().toISOString()
    };
   }
  }
 });
}
function getEffectiveMultiplier(dateStr=today()){
 settleExpiredMultipliers();
 const rec=state.calendar.multipliers[dateStr];
 if(rec&&rec.approved&&typeof rec.multiplier==='number'){
  return rec.multiplier;
 }
 return 1.00;
}

function approveMultiplier(dateStr){
 if(!isBeforeMultiplierDeadline(dateStr)){
  settleExpiredMultipliers();
  save();
  toast('承認期限（翌日午前2時）を過ぎているため1.0倍で確定しています');
  renderCalendar();
  return;
 }
 const proposed=getProposedMultiplier(dateStr);
 state.calendar.multipliers[dateStr]={
  approved:true,
  lockedDefault:false,
  multiplier:proposed,
  approvedAt:new Date().toISOString()
 };
 save();
 render();
 toast(`${dateStr} のEXP倍率を ${formatMult(proposed)} で承認しました！`);
}

function refreshPeriods(){
 const d=today(),w=weekKey();
 if(state.lastDaily!==d){state.quests.forEach(q=>{if(q.type==='daily')q.doneKey=''});state.lastDaily=d}
 if(state.lastWeekly!==w){state.quests.forEach(q=>{if(q.type==='weekly')q.doneKey=''});state.lastWeekly=w}
 settleExpiredMultipliers();
}
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2600)}
function showScreen(name){$$('.screen').forEach(s=>s.classList.toggle('active',s.id===name+'Screen'));$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.screen===name));if(name==='explore')$$('.nav-item').forEach(b=>b.classList.remove('active'));render()}
function addHistory(title,detail,reward){state.history.unshift({date:new Date().toISOString(),title,detail,reward})}

// Respects levelCap: cannot level up beyond getLevelCap() until Main Quest unlocks next 10 levels
function gainXP(amount){
 const cap=getLevelCap();
 state.exp+=amount;
 let ups=0;
 while(state.exp>=xpNeed()){
  if(state.level>=cap){
   // Hold excess EXP at cap-1 until Main Quest unlocks next cap
   state.exp=Math.min(state.exp,xpNeed()-1);
   break;
  }
  state.exp-=xpNeed();
  state.level++;
  ups++;
  if(state.level%10===0)state.rank++;
 }
 return ups;
}

function visibleQuests(filter='all'){return state.quests.filter(q=>{if(!q)return false;if(filter!=='all'&&q.type!==filter)return false;if(q.type==='main')return !isMainQuestCleared(q);return q.doneKey!==(q.type==='weekly'?weekKey():today())})}
let currentFilter='all';
function questCard(q){
 const done=q.doneKey===(q.type==='weekly'?weekKey():today());
 const mult=getEffectiveMultiplier(today());
 const boostedXp=Math.round(q.xp*mult);
 const xpDisp=mult>1?`✦ ${boostedXp} EXP <small style="color:#a5c58e">(基本${q.xp} × ${formatMult(mult)})</small>`:`✦ ${q.xp} EXP`;
 const mainBadge=(()=>{
 if(q.type!=='main')return '';
 const mAll=getMainQuests();
 const mCleared=mAll.filter(isMainQuestCleared).length;
 const nextCap=mAll.length>0?Math.min(100,Math.floor(100*((mCleared+2)/(mAll.length+1)))):100;
 return ` ・ 🔓クリアで上限Lv.${nextCap}`;
})();
 const deadlineLine=(q.type==='main'&&q.deadline)?(()=>{
  const remaining=Math.ceil((Date.parse(q.deadline+'T00:00:00Z')-Date.parse(today()+'T00:00:00Z'))/86400000);
  const label=remaining>0?`あと${remaining}日`:remaining===0?'期限は今日':'期限超過';
  return `<div class="quest-deadline ${remaining<0?'is-overdue':''}">📅 期限：${esc(q.deadline)}（${label}）</div>`;
 })():'';
 const deadlineButton=q.type==='main'?`<button class="small-button deadline-edit-button" data-edit-deadline="${q.id}">期限設定</button>`:'';
 return `<article class="quest-card ${q.type==='main'?'is-main-quest':''}"><div class="quest-card-top"><div><div class="quest-title">${esc(q.name)}</div><div class="quest-meta">${typeName(q.type)}${mainBadge} ・ ${q.minutes}分 ・ ${statName(q.stat)}</div>${deadlineLine}</div><span class="tag">${q.difficulty==='hard'?'HARD':q.difficulty==='easy'?'EASY':'NORMAL'}</span></div><div class="quest-bottom"><span class="reward">${xpDisp}</span><div class="quest-actions">${deadlineButton}<button class="small-button" data-start="${q.id}" ${done?'disabled':''}>${done?'達成済み':'クリア'}</button></div></div></article>`
}
function renderCapNotices(){
 const cap=getLevelCap();
 const locked=isAtLevelCap();
 const mains=getMainQuests();
 const cleared=mains.filter(isMainQuestCleared).length;
 const total=mains.length;
 const nextPreview=total>0?Math.min(100,Math.floor(100*(Math.min(total+1,cleared+2)/(total+1)))):100;
 const statusLine=total>0
  ?`メインクエスト進捗: ${cleared}/${total} クリア（現在上限: Lv.${cap} / 次クリア時: Lv.${nextPreview}）`
  :`メインクエスト未登録（0件 / 現在上限: Lv.${cap}・最大Lv.100）`;
 const bannerHtml=locked
  ?`<div class="cap-banner"><strong>🔒 レベル上限到達（現在 Lv.${state.level} / 上限 Lv.${cap}）</strong>${statusLine}。メインクエストを達成すると上限が解放されます！</div>`
  :(total>0?`<div class="cap-banner" style="border-color:#587863;background:linear-gradient(90deg,#1d2c24,#16211b);color:#cfe0d4"><strong style="color:var(--gold)">⚔ メインクエスト上限（上限 Lv.${cap} / 最大 Lv.100）</strong>${statusLine}</div>`:'');
 const homeEl=$('#homeCapNotice');
 const questEl=$('#questCapBanner');
 if(homeEl)homeEl.innerHTML=bannerHtml;
 if(questEl)questEl.innerHTML=bannerHtml;
}
function setQuestFilter(filter){
 currentFilter=filter||'all';
 $$('#questFilters .filter').forEach(x=>x.classList.toggle('active',x.dataset.filter===currentFilter));
}
function renderQuestLists(){
 renderCapNotices();
 const mainVisible=visibleQuests('main');
 const dailyVisible=visibleQuests('daily');
 const homeMainEl=$('#homeMainQuestList');
 if(homeMainEl){
  homeMainEl.innerHTML=mainVisible.slice(0,2).map(questCard).join('')||'<div class="empty-state">未クリアのメインクエストはありません（＋メインクエスト追加で登録できます）</div>';
 }
 $('#homeQuestList').innerHTML=dailyVisible.slice(0,3).map(questCard).join('')||'<div class="empty-state">今日のデイリークエストは達成済み！</div>';

 if(currentFilter==='all'){
  const subVisible=state.quests.filter(q=>{
   if(!q||q.type==='main'||q.type==='daily')return false;
   return q.doneKey!==(q.type==='weekly'?weekKey():today());
  });
  let html='';
  if(mainVisible.length>0){
   html+=`<div class="quest-group-label">⚔ メインクエスト（${mainVisible.length}件）</div>`+mainVisible.map(questCard).join('');
  }
  if(dailyVisible.length>0){
   html+=`<div class="quest-group-label" style="margin-top:${mainVisible.length?'14px':'0'}">☀ デイリークエスト（${dailyVisible.length}件）</div>`+dailyVisible.map(questCard).join('');
  }
  if(subVisible.length>0){
   html+=`<div class="quest-group-label" style="margin-top:${(mainVisible.length||dailyVisible.length)?'14px':'0'}">✦ ウィークリー・サイド・チャレンジ（${subVisible.length}件）</div>`+subVisible.map(questCard).join('');
  }
  $('#questList').innerHTML=html||'<div class="empty-state">現在のクエストはありません。</div>';
 }else{
  $('#questList').innerHTML=visibleQuests(currentFilter).map(questCard).join('')||'<div class="empty-state">この種類のクエストはありません。</div>';
 }
}
function renderStats(){
 const cap=getLevelCap();
 $('#statsLevel').textContent=state.level;$('#statsRank').textContent='RANK '+roman(state.rank);$('#statsXp').textContent=state.exp+' / '+xpNeed()+' EXP';$('#statsStage').textContent='STAGE '+state.stage;
 const capInfo=$('#statsCapInfo');
 if(capInfo)capInfo.textContent=isAtLevelCap()?`上限 Lv.${cap}（メインクエスト達成で解放）`:`現在のレベル上限: Lv.${cap}`;
 const defs=[['academic','ACADEMIC','学び・大学・英語'],['physical','PHYSICAL','運動・筋力・体力'],['appearance','APPEARANCE','身だしなみ・ケア'],['music','MUSIC','歌・楽器・音楽'],['social','SOCIAL','人間関係・経験'],['creation','CREATION','Python・AI・制作']];
 $('#statusGrid').innerHTML=defs.map(([k,en,desc])=>`<div class="stat-card"><div class="stat-name">${en} / ${statName(k)}</div><b>${state.stats[k]}</b><small>${desc}</small><div class="stat-bar"><i style="width:${Math.min(100,state.stats[k])}%"></i></div></div>`).join('');
 $('#statHistory').innerHTML=state.history.filter(h=>h.stat).slice(0,8).map(h=>`<div class="history-item"><span>${esc(h.title)}</span><span>+${h.stat} ${esc(h.statName||'')}</span></div>`).join('')||'<p class="muted">クエストを達成すると、ここに成長が記録される。</p>';
}
const achievements=[
 ['🌱','最初の一歩','初めてクエストを達成する',s=>s.history.length>=1],
 ['📘','学びの旅人','クエストを5回達成する',s=>s.history.length>=5],
 ['🔥','継続する者','クエストを10回達成する',s=>s.history.length>=10],
 ['⚔️','冒険者','レベル5に到達する',s=>s.level>=5],
 ['🏅','熟練者','レベル10に到達する',s=>s.level>=10],
 ['🧭','探索者','探索を1回完了する',s=>s.explores>=1],
 ['💎','素材コレクター','素材を5個集める',s=>s.materials>=5],
 ['🌟','人生の攻略者','レベル20に到達する',s=>s.level>=20]
];
function renderAchievements(){const earned=achievements.filter(a=>a[3](state)).length;$('#achievementCount').textContent=earned+' / '+achievements.length;$('#achievementList').innerHTML=achievements.map(a=>`<div class="achievement-card ${a[3](state)?'':'locked'}"><div class="px-medal">${a[0]}</div><b>${a[1]}</b><small>${a[2]}</small></div>`).join('')}
function renderRecords(){
 $('#recordCompleted').textContent=state.history.length;$('#recordXp').textContent=state.history.reduce((n,h)=>n+(h.reward||0),0);$('#recordMinutes').textContent=state.history.reduce((n,h)=>n+(h.minutes||0),0);$('#recordExplores').textContent=state.explores;
 $('#recordList').innerHTML=state.history.slice(0,10).map(h=>`<div class="history-item"><span>${esc(h.title)}<br><small style="color:#8fa195">${new Date(h.date).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})} ・ ${esc(h.detail||'')}</small></span><span>+${h.reward||0} EXP</span></div>`).join('')||'<p class="muted">まだ記録はありません。</p>';
}
function renderHome(){
 $('#playerName').textContent=state.playerName;$('#levelLabel').textContent=state.level;$('#rankLabel').textContent='RANK '+roman(state.rank);$('#xpLabel').textContent=`${state.exp} / ${xpNeed()} EXP`;$('#xpBar').style.width=Math.min(100,(state.exp/xpNeed()*100))+'%';
 const capTag=$('#levelCapTag');if(capTag)capTag.textContent=`(上限Lv.${getLevelCap()})`;
 const target=new Date(state.targetDate+'T23:59:00+09:00');const days=Math.max(0,Math.ceil((target-new Date())/86400000));$('#daysLeft').textContent=days;
 const remaining=Math.max(0,100-state.level);const per=days?remaining/days:0;$('#paceText').textContent=state.level>=100?'目標達成！':`1日 約${per.toFixed(2)} Lv`;$('#paceSub').textContent=`Lv.100まで残り ${remaining} レベル`;
 const hour=jstParts().hour;
 const period=hour>=5&&hour<8?'dawn':hour>=8&&hour<16?'day':hour>=16&&hour<19?'dusk':'night';
 const world=$('#world');world.classList.remove('dawn','day','dusk','night');world.classList.add(period);
 const timeMeta={dawn:['☀','CAMP / MORNING','朝日が森に差し込む'],day:['☀','CAMP / DAY','森に光が差し込む'],dusk:['☼','CAMP / SUNSET','夕焼けの森でひと休み'],night:['☾','CAMP / NIGHT','焚き火のそばで休憩中']}[period];
 $('#timeIcon').textContent=timeMeta[0];$('#timeLabel').textContent=timeMeta[1];$('#timeCaption').textContent=timeMeta[2];
 const sprite=$('#heroSprite');
 const spriteSrc=period==='night'?'assets/hero-sit.png':'assets/hero-three-quarter.png';
 if(sprite && !sprite.getAttribute('src').endsWith(spriteSrc.split('/').pop()))sprite.src=spriteSrc;
 if(sprite)sprite.alt=period==='night'?'焚き火のそばに座る冒険者':'森を眺める冒険者';
 $('#worldMessage').textContent=state.level>=100?'君は自由に生きられる。':'今日も一歩、前へ。';
}
function renderAreas(){
 const areas=[['🌲','始まりの森','いつでも探索できる穏やかな森',1,10],['💧','水辺の小道','川沿いに素材が眠る',10,15],['🪨','古い洞窟','鉱石や珍しい素材が見つかる',20,20],['🏛️','忘れられた遺跡','古代の遺物が眠る場所',35,30],['🌌','森の深層','未知の発見が待つ最奥',50,45]];
 $('#areaList').innerHTML=areas.map((a,i)=>`<div class="area-card ${state.level<a[3]?'locked':''}"><div class="area-icon">${a[0]}</div><div style="flex:1"><h3>${a[1]}</h3><p>${a[2]} ・ ${a[3]>1?'Lv.'+a[3]+'で解放':'解放済み'}</p></div><button data-area="${i}" ${state.level<a[3]?'disabled':''}>探索する</button></div>`).join('');
}

// ==========================================================================
// Notification System (Today's Schedule Summary + Per-Event Advance Alerts)
// ==========================================================================
function notifSupported(){
 return typeof window!=='undefined'&&'Notification' in window;
}
function notifPermission(){
 return notifSupported()?Notification.permission:'unsupported';
}
async function requestNotifPermission(){
 if(!notifSupported()){
  toast('このブラウザはシステム通知に対応していません');
  return 'unsupported';
 }
 if(Notification.permission==='granted')return 'granted';
 if(Notification.permission==='denied'){
  toast('ブラウザ設定で通知がブロックされています。設定から許可してください');
  return 'denied';
 }
 try{
  const res=await Notification.requestPermission();
  if(res==='granted')toast('通知が許可されました');
  else toast('通知が許可されませんでした');
  return res;
 }catch{
  return 'denied';
 }
}

function sendSystemNotification(title,body,tag){
 // Always surface in-app toast if page is visible, plus OS/Browser Notification when granted
 if(notifSupported()&&Notification.permission==='granted'){
  if('serviceWorker' in navigator&&navigator.serviceWorker.controller){
   navigator.serviceWorker.ready.then(reg=>{
    reg.showNotification(title,{
     body,
     tag,
     icon:'assets/chest-half-open.png',
     silent:true
    });
   }).catch(()=>{
    try{new Notification(title,{body,tag,silent:true})}catch{}
   });
  }else{
   try{new Notification(title,{body,tag,silent:true})}catch{}
  }
 }
 if(document.visibilityState==='visible'){
  toast(`🔔 ${title}`);
 }
}

function cleanupStaleNotifLogs(){
 const validEventIds=new Set(state.calendar.events.map(e=>String(e.id)));
 const todayStr=today();
 const log=state.calendar.notifications.sentLog;
 Object.keys(log).forEach(k=>{
  if(k.startsWith('summary:')){
   const d=k.slice('summary:'.length);
   if(d<addDaysStr(todayStr,-2))delete log[k];
  }else if(k.startsWith('event:')){
   const rest=k.slice('event:'.length);
   const evId=rest.split(':')[0];
   if(!validEventIds.has(evId))delete log[k];
  }
 });
}

function removeEventNotifLogs(eventId){
 const prefix=`event:${eventId}:`;
 const log=state.calendar.notifications.sentLog;
 Object.keys(log).forEach(k=>{
  if(k.startsWith(prefix))delete log[k];
 });
}

function checkAndTriggerNotifications(){
 const cfg=state.calendar.notifications;
 if(!cfg)return;
 const nowJst=jstParts();
 const todayStr=nowJst.dateStr;
 const nowMin=nowJst.hour*60+nowJst.minute;
 const log=cfg.sentLog;

 // 1. Today's schedule summary notification
 if(cfg.dailySummaryEnabled&&cfg.dailySummaryTime){
  const targetMin=timeToMinutes(cfg.dailySummaryTime);
  const summaryKey=`summary:${todayStr}`;
  if(targetMin!==null&&nowMin>=targetMin&&!log[summaryKey]){
   const todaysEvents=getEventsForDate(todayStr); // already sorted by startTime ascending
   log[summaryKey]=new Date().toISOString();
   save();
   if(todaysEvents.length>0){
    const lines=todaysEvents.map(e=>`${e.startTime||'--:--'} ${e.title}`).join(' / ');
    sendSystemNotification(
     `本日の予定（${todaysEvents.length}件）`,
     lines,
     `lls-summary-${todayStr}`
    );
   }else{
    sendSystemNotification(
     '本日の予定（0件）',
     '今日の予定はありません。クエストを進めよう！',
     `lls-summary-${todayStr}`
    );
   }
  }
 }

 // 2. Per-event advance notifications (for today's events, and tomorrow's early-morning events if advance time crosses midnight)
 const candidateDates=[todayStr,addDaysStr(todayStr,1)];
 const nowMs=Date.now();
 candidateDates.forEach(dStr=>{
  const evs=getEventsForDate(dStr);
  evs.forEach(ev=>{
   if(!ev.notifyEnabled||!ev.startTime)return;
   const beforeMin=Math.max(0,Number(ev.notifyBeforeMin)||0);
   const startMs=new Date(`${ev.date}T${ev.startTime}:00+09:00`).getTime();
   if(isNaN(startMs))return;
   const triggerMs=startMs-beforeMin*60000;
   // Fire if current time has reached triggerMs and event has not already passed by >60 minutes
   if(nowMs>=triggerMs&&nowMs<=startMs+60*60000){
    const signature=`event:${ev.id}:${ev.date}:${ev.startTime}:${beforeMin}`;
    if(!log[signature]){
     log[signature]=new Date().toISOString();
     save();
     const leadText=beforeMin===0?'まもなく開始':`${beforeMin}分前`;
     sendSystemNotification(
      `予定通知（${leadText}）：${ev.title}`,
      `${ev.startTime}〜${ev.endTime||''}（${(CAL_CATEGORIES[ev.category]||CAL_CATEGORIES.other).label}）`,
      `lls-event-${ev.id}`
     );
    }
   }
  });
 });
}

function openNotifSettingsModal(){
 const cfg=state.calendar.notifications;
 const perm=notifPermission();
 const permText={
  granted:'許可済み（画面通知が有効）',
  default:'未許可（下のボタンで通知を許可してください）',
  denied:'ブロック中（ブラウザ/端末の設定から通知を許可してください）',
  unsupported:'この環境ではシステム通知APIが非対応です'
 }[perm];

 openModal(`
  <h2>🔔 今日の予定通知設定</h2>
  <p style="margin-top:-6px">設定した時刻に、その日の予定を開始時刻順でまとめて通知します（通知音なし）。</p>
  <div class="warn-box" style="margin-bottom:10px">
   通知権限ステータス: <b>${permText}</b><br>
   <small>※Webアプリ仕様上、画面を閉じていてもバックグラウンドでタブ/PWAが生きている間は通知されますが、ブラウザ/アプリを完全終了（タスクキル）した状態ではOS側の制限により通知が届かない場合があります。</small>
  </div>
  ${perm!=='granted'&&perm!=='unsupported'?'<button class="secondary-button full" style="margin-top:0;margin-bottom:10px" id="reqPermBtn">ブラウザの通知を許可する</button>':''}
  <label class="toggle-row">
   <span>今日の予定まとめ通知</span>
   <input type="checkbox" id="notifSummaryEnabled" ${cfg.dailySummaryEnabled?'checked':''}>
  </label>
  <div class="form-field">
   <label>まとめ通知の時刻（日本時間）</label>
   <input type="time" id="notifSummaryTime" value="${cfg.dailySummaryTime||'08:00'}">
  </div>
  <div class="modal-actions">
   <button class="secondary-button" id="cancelModal">閉じる</button>
   <button class="primary-button" id="saveNotifSettingsBtn">設定を保存</button>
  </div>
 `);

 const reqBtn=$('#reqPermBtn');
 if(reqBtn){
  reqBtn.onclick=async()=>{
   await requestNotifPermission();
   openNotifSettingsModal();
  };
 }
 $('#cancelModal').onclick=closeModal;
 $('#saveNotifSettingsBtn').onclick=async()=>{
  const enabled=$('#notifSummaryEnabled').checked;
  const timeVal=$('#notifSummaryTime').value||'08:00';
  if(enabled&&notifPermission()==='default'){
   await requestNotifPermission();
  }
  const timeChanged=cfg.dailySummaryTime!==timeVal;
  cfg.dailySummaryEnabled=enabled;
  cfg.dailySummaryTime=timeVal;
  if(timeChanged){
   delete cfg.sentLog[`summary:${today()}`];
  }
  save();
  closeModal();
  renderCalendar();
  checkAndTriggerNotifications();
  toast(enabled?`今日の予定通知を ${timeVal} に設定しました`:'今日の予定まとめ通知をOFFにしました');
 };
}

// --- Calendar, Multiplier & Monthly Review ---
function isWorkoutHistoryItem(h){
 if(h.statName==='フィジカル')return true;
 const t=(h.title||'')+(h.detail||'');
 return /筋トレ|スクワット|ベンチ|デッドリフト|腕立て|腹筋|ランニング|運動/.test(t);
}
function getDailyActivityMap(){
 const questDays=new Set();
 const workoutDays=new Set();
 state.history.forEach(h=>{
  if(!h.date)return;
  const d=toJstDateStr(h.date);
  if((h.reward||0)>0)questDays.add(d);
  if(isWorkoutHistoryItem(h))workoutDays.add(d);
 });
 state.calendar.events.forEach(e=>{
  if(e.category==='workout'&&e.status==='done')workoutDays.add(e.date);
 });
 if(state.training&&Array.isArray(state.training.sessions)){
  state.training.sessions.forEach(sess=>{
   if(sess&&sess.date)workoutDays.add(sess.date);
  });
 }
 return {questDays,workoutDays};
}

function renderNotifBar(){
 const cfg=state.calendar.notifications;
 const isOn=cfg.dailySummaryEnabled;
 const perm=notifPermission();
 const warnSuffix=(isOn&&perm==='denied')?' (権限ブロック中)':'';
 $('#calNotifBar').innerHTML=`
  <div class="notif-bar-row">
   <div>
    <div style="font-size:11px;font-weight:700">🔔 今日の予定まとめ通知</div>
    <div style="font-size:9px;color:var(--muted);margin-top:2px">${isOn?`毎日 ${cfg.dailySummaryTime} に開始順で通知`:'現在OFF（予定ごとの事前通知は個別設定可）'}</div>
   </div>
   <div style="display:flex;align-items:center;gap:6px">
    <span class="notif-status-pill ${isOn?'on':''}">${isOn?`ON ${cfg.dailySummaryTime}${warnSuffix}`:'OFF'}</span>
    <button class="cal-nav-btn" id="openNotifSettingsBtn">通知設定</button>
   </div>
  </div>
 `;
 $('#openNotifSettingsBtn').onclick=openNotifSettingsModal;
}

function renderCalendar(){
 settleExpiredMultipliers();
 renderNotifBar();
 $('#calMonthTitle').textContent=`${calViewYear}年 ${calViewMonth}月`;
 const todayStr=today();
 const firstDow=new Date(Date.UTC(calViewYear,calViewMonth-1,1)).getUTCDay();
 const daysInMonth=new Date(Date.UTC(calViewYear,calViewMonth,0)).getUTCDate();
 const {questDays,workoutDays}=getDailyActivityMap();

 const cells=[];
 for(let i=0;i<firstDow;i++)cells.push('<div class="cal-cell empty"></div>');
 for(let d=1;d<=daysInMonth;d++){
  const dateStr=`${calViewYear}-${String(calViewMonth).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  const dow=(firstDow+d-1)%7;
  const dayEvents=getEventsForDate(dateStr);
  const hasQuest=questDays.has(dateStr);
  const hasWorkout=workoutDays.has(dateStr);
  const cls=['cal-cell'];
  if(dow===0)cls.push('sun');
  if(dow===6)cls.push('sat');
  if(dateStr===todayStr)cls.push('today');
  if(dateStr===calSelectedDate)cls.push('selected');

  const marks=[];
  if(hasQuest)marks.push('<span class="mark-quest" title="クエスト達成">★</span>');
  if(hasWorkout)marks.push('<span class="mark-workout" title="筋トレ実施">💪</span>');

  const dots=dayEvents.slice(0,5).map(e=>{
   const cat=CAL_CATEGORIES[e.category]||CAL_CATEGORIES.other;
   return `<i class="dot ${cat.cls}"></i>`;
  }).join('');

  cells.push(`<button type="button" class="${cls.join(' ')}" data-cal-date="${dateStr}">
   <span class="cal-day-num">${d}</span>
   <div class="cal-marks">${marks.join('')}</div>
   <div class="cal-dots">${dots}</div>
  </button>`);
 }
 $('#calGrid').innerHTML=cells.join('');
 renderCalendarDayDetail();
 renderMonthlyReview();
}

function renderCalendarDayDetail(){
 const dateStr=calSelectedDate;
 const [y,m,d]=dateStr.split('-').map(Number);
 const dowNames=['日','月','火','水','木','金','土'];
 const dow=dowNames[new Date(Date.UTC(y,m-1,d)).getUTCDay()];
 const dayEvents=getEventsForDate(dateStr);
 const countableCount=getCountableEventCount(dateStr);
 const proposed=getProposedMultiplier(dateStr);
 const rec=state.calendar.multipliers[dateStr];
 const canApprove=isBeforeMultiplierDeadline(dateStr);
 const nextDay=addDaysStr(dateStr,1);
 const [,nm,nd]=nextDay.split('-').map(Number);

 const dayHistory=state.history.filter(h=>h.date&&toJstDateStr(h.date)===dateStr);
 const dayQuestCount=dayHistory.filter(h=>(h.reward||0)>0).length;
 const dayEarnedXp=dayHistory.reduce((s,h)=>s+(h.reward||0),0);
 const hasWorkout=dayHistory.some(isWorkoutHistoryItem)||dayEvents.some(e=>e.category==='workout'&&e.status==='done')||(state.training&&Array.isArray(state.training.sessions)&&state.training.sessions.some(s=>s&&s.date===dateStr));

 let badgeHtml='';
 let statusText='';
 let actionHtml='';
 if(canApprove){
  if(rec&&rec.approved){
   if(rec.multiplier!==proposed){
    badgeHtml='<span class="mult-badge">再提案あり</span>';
    statusText=`現在適用中: <b>${formatMult(rec.multiplier)}</b> → 予定変更後の提案: <b>${formatMult(proposed)}</b>（対象予定 ${countableCount}件 / 期限: ${nm}/${nd} 02:00）`;
    actionHtml=`<button class="primary-button" style="padding:8px 12px;font-size:11px;width:100%" id="approveMultBtn">変更後の ${formatMult(proposed)} で再承認する</button>`;
   }else{
    badgeHtml='<span class="mult-badge approved">承認済み</span>';
    statusText=`適用中倍率: <b>${formatMult(rec.multiplier)}</b>（対象予定 ${countableCount}件 / 再承認期限: ${nm}/${nd} 02:00）`;
    actionHtml=`<button class="secondary-button" style="padding:7px 10px;font-size:10px;width:100%" disabled>承認済み（${formatMult(rec.multiplier)} 適用中）</button>`;
   }
  }else{
   badgeHtml='<span class="mult-badge">未承認</span>';
   statusText=`対象予定（バイト・遊び・外出・その他）: <b>${countableCount}件</b> → 提案倍率: <b>${formatMult(proposed)}</b>（期限: ${nm}/${nd} 02:00まで）`;
   actionHtml=`<button class="primary-button" style="padding:8px 12px;font-size:11px;width:100%" id="approveMultBtn">${formatMult(proposed)} を承認して適用する</button>`;
  }
 }else{
  if(rec&&rec.approved){
   badgeHtml='<span class="mult-badge approved">確定済み</span>';
   statusText=`承認期限終了・確定倍率: <b>${formatMult(rec.multiplier)}</b>（対象予定 ${countableCount}件）`;
  }else{
   badgeHtml='<span class="mult-badge expired">期限切れ確定</span>';
   statusText=`承認期限（${nm}/${nd} 02:00）を過ぎたため <b>1.00倍</b> で確定しました。`;
  }
 }

 const effectiveMult=getEffectiveMultiplier(dateStr);

 const eventsHtml=dayEvents.length?dayEvents.map(ev=>{
  const cat=CAL_CATEGORIES[ev.category]||CAL_CATEGORIES.other;
  const timeStr=(ev.startTime||ev.endTime)?`${ev.startTime||'--:--'} 〜 ${ev.endTime||'--:--'}`:'時間指定なし';
  const countNote=cat.countable?'':' ・ 倍率対象外';
  const notifTag=ev.notifyEnabled
   ?`<span class="event-notif-tag">🔔 ${ev.notifyBeforeMin}分前通知</span>`
   :`<span class="event-notif-tag off">🔕 通知OFF</span>`;
  return `<div class="event-card">
   <div class="event-card-top">
    <div>
     <span class="event-cat-badge ${cat.cls}">${cat.label}</span>${notifTag}
     <div class="event-title">${esc(ev.title)}</div>
     <div class="event-time">${timeStr}${countNote}</div>
    </div>
    <div class="event-edit-btns">
     <button class="mini-icon-btn" data-edit-event="${ev.id}">編集</button>
     <button class="mini-icon-btn del" data-del-event="${ev.id}">削除</button>
    </div>
   </div>
   <div class="event-controls">
    <span style="font-size:9px;color:var(--muted)">実施記録:</span>
    <div class="status-pills">
     <button class="pill-btn done ${ev.status==='done'?'active':''}" data-status-event="${ev.id}" data-status-val="done">✓ 実施した</button>
     <button class="pill-btn missed ${ev.status==='missed'?'active':''}" data-status-event="${ev.id}" data-status-val="missed">✕ 実施しなかった</button>
    </div>
   </div>
  </div>`;
 }).join(''):'<p class="muted" style="margin:6px 0">この日の予定はまだ登録されていません。</p>';

 $('#calDayDetail').innerHTML=`
  <div class="cal-day-header">
   <h3>${y}年${m}月${d}日（${dow}）</h3>
   <button class="primary-button" style="padding:7px 11px;font-size:11px" id="openAddEventBtn">＋ 予定追加</button>
  </div>
  <div class="mult-box">
   <div class="mult-top">
    <div><span style="font-size:9px;color:var(--muted);display:block">EXP倍率システム</span><span class="mult-value">適用倍率: ${formatMult(effectiveMult)}</span></div>
    ${badgeHtml}
   </div>
   <div class="mult-sub">${statusText}</div>
   ${actionHtml?`<div class="mult-actions">${actionHtml}</div>`:''}
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:10px;color:#cfd9ce;background:#131f1a;border:1px solid #2b3d33;border-radius:4px;padding:7px 10px;margin-bottom:10px">
   <span>★ クエスト達成: <b style="color:var(--gold)">${dayQuestCount}件</b></span>
   <span>✦ 獲得EXP: <b style="color:var(--gold)">${dayEarnedXp}</b></span>
   <span>💪 筋トレ: <b style="color:${hasWorkout?'#8cd48e':'#8fa195'}">${hasWorkout?'実施':'なし'}</b></span>
  </div>
  <div class="panel-title"><h3>予定一覧</h3><span>${dayEvents.length}件</span></div>
  <div class="event-list">${eventsHtml}</div>
 `;

 $('#openAddEventBtn').onclick=()=>openEventModal(null,dateStr);
 const appBtn=$('#approveMultBtn');
 if(appBtn)appBtn.onclick=()=>approveMultiplier(dateStr);
}

function calcMonthStats(year,month){
 const prefix=`${year}-${String(month).padStart(2,'0')}-`;
 const monthEvents=state.calendar.events.filter(e=>e.date&&e.date.startsWith(prefix));
 const recordedEvents=monthEvents.filter(e=>e.status==='done'||e.status==='missed');
 const doneEvents=monthEvents.filter(e=>e.status==='done');
 const completionRate=recordedEvents.length?Math.round((doneEvents.length/recordedEvents.length)*100):null;
 const countableEventsCount=monthEvents.filter(e=>COUNTABLE_CATS.has(e.category)).length;

 const monthHistory=state.history.filter(h=>h.date&&toJstDateStr(h.date).startsWith(prefix));
 const questDaysSet=new Set();
 const workoutDaysSet=new Set();
 let totalXp=0;
 monthHistory.forEach(h=>{
  const d=toJstDateStr(h.date);
  if((h.reward||0)>0){
   questDaysSet.add(d);
   totalXp+=(h.reward||0);
  }
  if(isWorkoutHistoryItem(h))workoutDaysSet.add(d);
 });
 monthEvents.forEach(e=>{
  if(e.category==='workout'&&e.status==='done')workoutDaysSet.add(e.date);
 });

 return {
  totalEvents:monthEvents.length,
  recordedCount:recordedEvents.length,
  doneCount:doneEvents.length,
  completionRate,
  countableEventsCount,
  questDays:questDaysSet.size,
  workoutDays:workoutDaysSet.size,
  totalXp
 };
}

function formatDiff(curr,prev,unit=''){
 if(curr===null||prev===null)return '<small>前月データなし</small>';
 const diff=curr-prev;
 if(diff>0)return `<small class="diff-up">前月比 +${diff}${unit}</small>`;
 if(diff<0)return `<small class="diff-down">前月比 ${diff}${unit}</small>`;
 return `<small>前月比 ±0${unit}</small>`;
}

function renderMonthlyReview(){
 const cur=calcMonthStats(calViewYear,calViewMonth);
 const prevYear=calViewMonth===1?calViewYear-1:calViewYear;
 const prevMonth=calViewMonth===1?12:calViewMonth-1;
 const prev=calcMonthStats(prevYear,prevMonth);

 const rateText=cur.completionRate!==null?`${cur.completionRate}%`:'--%';
 const rateSub=cur.recordedCount>0
  ?`${cur.doneCount}/${cur.recordedCount}件達成 ・ ${formatDiff(cur.completionRate,prev.completionRate,'%').replace(/<\/?small[^>]*>/g,'')}`
  :'実施記録なし';

 $('#calMonthSummary').innerHTML=`
  <div class="panel-title"><h3>今月の冒険記録（${calViewYear}年${calViewMonth}月）</h3><span>前月（${prevMonth}月）比較</span></div>
  <div class="summary-grid">
   <div class="summary-item">
    <span>予定の実施率</span>
    <b>${rateText}</b>
    <small>${rateSub}</small>
   </div>
   <div class="summary-item">
    <span>バイト・遊び・外出等の予定数</span>
    <b>${cur.countableEventsCount}件</b>
    ${formatDiff(cur.countableEventsCount,prev.countableEventsCount,'件')}
   </div>
   <div class="summary-item">
    <span>クエスト達成日数</span>
    <b>${cur.questDays}日</b>
    ${formatDiff(cur.questDays,prev.questDays,'日')}
   </div>
   <div class="summary-item">
    <span>筋トレ日数</span>
    <b>${cur.workoutDays}日</b>
    ${formatDiff(cur.workoutDays,prev.workoutDays,'日')}
   </div>
   <div class="summary-item" style="grid-column:1 / -1">
    <span>その月に獲得したEXP</span>
    <b>${cur.totalXp} EXP</b>
    ${formatDiff(cur.totalXp,prev.totalXp,' EXP')}
   </div>
  </div>
 `;
}

function timeToMinutes(t){
 if(!t||!/^\d{2}:\d{2}$/.test(t))return null;
 const [h,m]=t.split(':').map(Number);
 return h*60+m;
}
function checkTimeOverlap(dateStr,startTime,endTime,excludeId=null){
 const s1=timeToMinutes(startTime);
 const e1=timeToMinutes(endTime);
 if(s1===null||e1===null)return [];
 return getEventsForDate(dateStr).filter(ev=>{
  if(excludeId!==null&&ev.id===excludeId)return false;
  const s2=timeToMinutes(ev.startTime);
  const e2=timeToMinutes(ev.endTime);
  if(s2===null||e2===null)return false;
  return s1<e2&&s2<e1;
 });
}

function openEventModal(editId=null,defaultDate=calSelectedDate){
 const existing=editId!==null?state.calendar.events.find(e=>e.id===editId):null;
 const dateVal=existing?existing.date:defaultDate;
 const catVal=existing?existing.category:'parttime';
 const titleVal=existing?existing.title:'';
 const startVal=existing?existing.startTime:'10:00';
 const endVal=existing?existing.endTime:'12:00';
 const notifOn=existing?Boolean(existing.notifyEnabled):false;
 const notifMin=existing&&typeof existing.notifyBeforeMin==='number'?existing.notifyBeforeMin:30;

 const catOptions=Object.entries(CAL_CATEGORIES).map(([k,v])=>`<option value="${k}" ${catVal===k?'selected':''}>${v.label}${v.countable?'':'（クエスト中心・倍率対象外）'}</option>`).join('');

 openModal(`
  <h2>${existing?'予定を編集':'予定を追加'}</h2>
  <p style="margin-top:-6px">※大学・筋トレ・勉強は基本的にクエスト側で管理します（登録も可能ですがEXP倍率にはカウントされません）。</p>
  <div class="form-field"><label>日付</label><input id="evDate" type="date" value="${dateVal}"></div>
  <div class="form-field"><label>カテゴリー</label><select id="evCat">${catOptions}</select></div>
  <div class="form-field"><label>予定タイトル</label><input id="evTitle" placeholder="例：バイト、友達とランチ、映画" value="${esc(titleVal)}"></div>
  <div class="form-row-2">
   <div class="form-field"><label>開始時間</label><input id="evStart" type="time" value="${startVal}"></div>
   <div class="form-field"><label>終了時間</label><input id="evEnd" type="time" value="${endVal}"></div>
  </div>
  <label class="toggle-row">
   <span>🔔 この予定の事前通知</span>
   <input type="checkbox" id="evNotifEnabled" ${notifOn?'checked':''}>
  </label>
  <div class="form-field" id="evNotifMinRow" style="display:${notifOn?'grid':'none'}">
   <label>何分前に通知するか（分）</label>
   <input id="evNotifMin" type="number" min="0" max="1440" value="${notifMin}" placeholder="例：30">
  </div>
  <div id="evWarnArea"></div>
  <div class="modal-actions">
   <button class="secondary-button" id="cancelModal">キャンセル</button>
   <button class="primary-button" id="saveEventBtn">${existing?'更新する':'登録する'}</button>
  </div>
 `);

 $('#evNotifEnabled').onchange=()=>{
  $('#evNotifMinRow').style.display=$('#evNotifEnabled').checked?'grid':'none';
 };

 function updateLiveWarning(){
  const d=$('#evDate').value;
  const st=$('#evStart').value;
  const en=$('#evEnd').value;
  const warnEl=$('#evWarnArea');
  if(!d||!st||!en){warnEl.innerHTML='';return}
  if(timeToMinutes(en)<=timeToMinutes(st)){
   warnEl.innerHTML='<div class="warn-box">⚠ 終了時間が開始時間以前になっています。</div>';
   return;
  }
  const overlaps=checkTimeOverlap(d,st,en,existing?existing.id:null);
  if(overlaps.length>0){
   const names=overlaps.map(o=>`「${esc(o.title)}」(${o.startTime}〜${o.endTime})`).join('、');
   warnEl.innerHTML=`<div class="warn-box">⚠ 時間帯が重複しています（登録は可能です）：${names}</div>`;
  }else{
   warnEl.innerHTML='';
  }
 }
 $('#evDate').onchange=updateLiveWarning;
 $('#evStart').onchange=updateLiveWarning;
 $('#evEnd').onchange=updateLiveWarning;
 updateLiveWarning();

 $('#cancelModal').onclick=closeModal;
 $('#saveEventBtn').onclick=async()=>{
  const date=$('#evDate').value;
  const category=$('#evCat').value;
  const title=$('#evTitle').value.trim();
  const startTime=$('#evStart').value;
  const endTime=$('#evEnd').value;
  const notifyEnabled=$('#evNotifEnabled').checked;
  const notifyBeforeMin=Math.max(0,Math.min(1440,Number($('#evNotifMin').value)||0));

  if(!date){toast('日付を入力してください');return}
  if(!title){toast('予定タイトルを入力してください');return}
  if(!startTime||!endTime){toast('開始時間と終了時間を入力してください');return}
  if(timeToMinutes(endTime)<=timeToMinutes(startTime)){
   toast('終了時間は開始時間より後に設定してください');
   return;
  }

  const dup=state.calendar.events.find(e=>e.date===date&&e.title===title&&(existing?e.id!==existing.id:true));
  if(dup){
   $('#evWarnArea').innerHTML='<div class="warn-box" style="border-color:#db8275;background:#492d2a;color:#ffd3c9">⛔ 同じ日付に同じタイトルの予定がすでに登録されています（重複登録不可）。</div>';
   toast('同じ日付・同じタイトルの予定は重複登録できません');
   return;
  }

  if(notifyEnabled&&notifPermission()==='default'){
   await requestNotifPermission();
  }

  const overlaps=checkTimeOverlap(date,startTime,endTime,existing?existing.id:null);

  if(existing){
   existing.date=date;
   existing.category=category;
   existing.title=title;
   existing.startTime=startTime;
   existing.endTime=endTime;
   existing.notifyEnabled=notifyEnabled;
   existing.notifyBeforeMin=notifyBeforeMin;
   removeEventNotifLogs(existing.id);
  }else{
   state.calendar.events.push({
    id:Date.now()+Math.floor(Math.random()*1000),
    date,category,title,startTime,endTime,
    notifyEnabled,notifyBeforeMin,
    status:'pending'
   });
  }

  calSelectedDate=date;
  const [yy,mm]=date.split('-').map(Number);
  calViewYear=yy;calViewMonth=mm;

  closeModal();
  render();
  checkAndTriggerNotifications();
  if(overlaps.length>0){
   toast('⚠ 時間帯の重複がありますが、予定を登録しました');
  }else{
   toast(existing?'予定を更新しました':'予定を登録しました');
  }
 };
}

function toggleEventStatus(id,val){
 const ev=state.calendar.events.find(e=>e.id===id);
 if(!ev)return;
 ev.status=(ev.status===val)?'pending':val;
 save();
 renderCalendar();
 toast(ev.status==='done'?'「実施した」を記録しました':ev.status==='missed'?'「実施しなかった」を記録しました':'実施状況を未記録に戻しました');
}

function deleteEvent(id){
 const ev=state.calendar.events.find(e=>e.id===id);
 if(!ev)return;
 openModal(`<h2>予定を削除しますか？</h2><p>${esc(ev.date)}「${esc(ev.title)}」を削除します。</p><div class="modal-actions"><button class="secondary-button" id="cancelModal">キャンセル</button><button class="danger-button" id="confirmDelEv">削除する</button></div>`);
 $('#cancelModal').onclick=closeModal;
 $('#confirmDelEv').onclick=()=>{
  state.calendar.events=state.calendar.events.filter(e=>e.id!==id);
  removeEventNotifLogs(id);
  closeModal();
  render();
  toast('予定を削除しました');
 };
}


// --- Training (鍛錬) System: Workout Sessions, PRs, Charts & Statistics ---
let currentTrainingSubTab='home';
let currentGraphExercise='';
let currentGraphMode='maxWeight';

const TRAINING_PRESETS={
 PUSH:['ベンチプレス','インクラインベンチプレス','ダンベルプレス','ディップス','ショルダープレス','サイドレイズ','トライセプスプレスダウン'],
 PULL:['デッドリフト','懸垂','ラットプルダウン','ベントオーバーロウ','シーテッドロウ','フェイスプル','バーベルカール'],
 LEG:['スクワット','レッグプレス','ルーマニアンデッドリフト','レッグエクステンション','レッグカール','ブルガリアンスクワット','カーフレイズ']
};


/* --- HISTORICAL TRAINING IMPORT & UNSAFE-ZERO GUARD --- */
const HISTORICAL_TRAINING_IMPORT = [{"id": "hist_tr_01", "month": "5月", "label": "5月 1日目", "date": "", "split": "PUSH", "splitNote": "種別不明（PUSH中心）", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 60, "reps": 2, "note": "MAX"}, {"weight": 60, "reps": 2, "note": "MAX"}, {"weight": 55, "reps": 3, "note": "MAX"}, {"weight": 55, "reps": 3, "note": "MAX"}, {"weight": 55, "reps": 3, "note": "MAX"}, {"weight": 50, "reps": 4, "note": "MAX"}, {"weight": 50, "reps": 4, "note": "MAX"}, {"weight": 50, "reps": 4, "note": "MAX"}]}, {"name": "ペックフライ", "note": "", "sets": [{"weight": 40, "reps": null, "note": "1セット（回数不明）"}, {"weight": 35, "reps": null, "note": "1/2セット（回数不明）"}, {"weight": 35, "reps": null, "note": "2/2セット（回数不明）"}]}, {"name": "ラットプルダウン", "note": "", "sets": [{"weight": 40, "reps": null, "note": "1セット（回数不明）"}, {"weight": 35, "reps": null, "note": "1/2セット（回数不明）"}, {"weight": 35, "reps": null, "note": "2/2セット（回数不明）"}]}, {"name": "プッシュダウン", "note": "", "sets": [{"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}]}, {"name": "腹筋", "note": "", "sets": [{"weight": 40, "reps": 15, "note": "セット数不明"}]}]}, {"id": "hist_tr_02", "month": "5月", "label": "5月 2日目", "date": "", "split": "PULL", "splitNote": "種別不明", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 60, "reps": 3, "note": ""}, {"weight": 60, "reps": 2, "note": ""}, {"weight": 55, "reps": 4, "note": ""}, {"weight": 55, "reps": 3, "note": ""}, {"weight": 55, "reps": 2, "note": ""}, {"weight": 50, "reps": 5, "note": ""}, {"weight": 50, "reps": 4, "note": ""}, {"weight": 50, "reps": 3, "note": ""}]}, {"name": "ラットプルダウン①", "note": "", "sets": [{"weight": 45, "reps": 7, "note": ""}, {"weight": 40, "reps": 10, "note": ""}, {"weight": 35, "reps": 8, "note": ""}]}, {"name": "ラットプルダウン②", "note": "", "sets": [{"weight": 40, "reps": 9, "note": ""}, {"weight": 35, "reps": 6, "note": ""}, {"weight": 35, "reps": 6, "note": ""}]}, {"name": "腹筋", "note": "", "sets": [{"weight": 40, "reps": 15, "note": ""}, {"weight": 40, "reps": 10, "note": ""}, {"weight": 40, "reps": 10, "note": ""}]}]}, {"id": "hist_tr_03", "month": "5月", "label": "5月 3日目", "date": "", "split": "PUSH", "splitNote": "種別不明（PUSH中心）", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 65, "reps": 1, "note": "自己記録更新"}, {"weight": 55, "reps": 6, "note": ""}, {"weight": 55, "reps": 5, "note": ""}, {"weight": 55, "reps": 4, "note": ""}, {"weight": 50, "reps": 6, "note": ""}, {"weight": 50, "reps": 6, "note": ""}, {"weight": 45, "reps": 5, "note": ""}]}, {"name": "ペックフライ", "note": "", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 9, "note": ""}, {"weight": 30, "reps": 8, "note": ""}]}, {"name": "ケーブル系種目（正式名称不明）", "note": "正式名称不明", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 35, "reps": 10, "note": ""}, {"weight": 35, "reps": 10, "note": ""}]}, {"name": "プッシュダウン", "note": "", "sets": [{"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 9, "note": "重量不明"}]}, {"name": "腹筋", "note": "", "sets": [{"weight": 45, "reps": 12, "note": ""}, {"weight": 45, "reps": 12, "note": ""}, {"weight": 45, "reps": 12, "note": ""}]}]}, {"id": "hist_tr_04", "month": "5月", "label": "5月 4日目", "date": "", "split": "PUSH", "splitNote": "種別不明（PUSH・腕中心）", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 55, "reps": 8, "note": ""}, {"weight": 55, "reps": 7, "note": ""}, {"weight": 55, "reps": 6, "note": ""}]}, {"name": "プッシュダウン", "note": "", "sets": [{"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}]}, {"name": "ダンベルカール", "note": "右7kg余裕あり／右8kg少しきついが実施可能・次回9kg予定", "sets": [{"weight": 7, "reps": 10, "note": ""}, {"weight": 8, "reps": 10, "note": ""}, {"weight": 8, "reps": 10, "note": ""}, {"weight": 8, "reps": 10, "note": ""}]}, {"name": "ハンマーカール", "note": "両手8kg", "sets": [{"weight": 8, "reps": null, "note": "1/3セット（回数不明）"}, {"weight": 8, "reps": null, "note": "2/3セット（回数不明）"}, {"weight": 8, "reps": null, "note": "3/3セット（回数不明）"}]}]}, {"id": "hist_tr_05", "month": "5月", "label": "5月 5日目", "date": "", "split": "PULL", "splitNote": "種別不明", "exercises": [{"name": "ダンベル種目（種目名不明）", "note": "種目名未確定", "sets": [{"weight": 55, "reps": 8, "note": ""}, {"weight": 55, "reps": 8, "note": ""}, {"weight": 55, "reps": 5, "note": ""}]}, {"name": "プッシュダウン", "note": "", "sets": [{"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}]}, {"name": "ダンベルカール", "note": "", "sets": [{"weight": 9, "reps": 10, "note": ""}, {"weight": 9, "reps": 10, "note": ""}, {"weight": 9, "reps": 9, "note": ""}]}, {"name": "ハンマーカール（右）", "note": "左右別記録", "sets": [{"weight": 9, "reps": 10, "note": "右"}, {"weight": 8, "reps": 10, "note": "右"}]}, {"name": "ハンマーカール（左）", "note": "左右別記録", "sets": [{"weight": 8, "reps": 10, "note": "左"}, {"weight": 7, "reps": 10, "note": "左"}]}]}, {"id": "hist_tr_06", "month": "5月", "label": "5月 6日目", "date": "", "split": "PUSH", "splitNote": "種別不明（PUSH・腕中心）", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 5, "note": "最後の1回は補助あり"}]}, {"name": "ペックフライ", "note": "", "sets": [{"weight": 40, "reps": 10, "note": ""}, {"weight": 40, "reps": 10, "note": ""}]}, {"name": "プッシュダウン", "note": "", "sets": [{"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}]}, {"name": "スパイダーマン（種目名要確認）", "note": "種目名要確認", "sets": [{"weight": 10, "reps": 10, "note": ""}, {"weight": 15, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}]}, {"name": "ダンベルカール（右）", "note": "左右別記録", "sets": [{"weight": 9, "reps": 10, "note": "右"}, {"weight": 9, "reps": 10, "note": "右"}, {"weight": 9, "reps": 10, "note": "右"}]}, {"name": "ダンベルカール（左）", "note": "左右別記録", "sets": [{"weight": 8, "reps": 10, "note": "左"}, {"weight": 8, "reps": 10, "note": "左"}, {"weight": 8, "reps": 10, "note": "左"}]}, {"name": "ハンマーカール（右）", "note": "左右別記録", "sets": [{"weight": 9, "reps": 10, "note": "右"}, {"weight": 9, "reps": 10, "note": "右"}, {"weight": 9, "reps": 10, "note": "右"}]}, {"name": "ハンマーカール（左）", "note": "左右別記録", "sets": [{"weight": 8, "reps": 10, "note": "左"}, {"weight": 8, "reps": 10, "note": "左"}, {"weight": 8, "reps": 10, "note": "左"}]}, {"name": "腹筋", "note": "", "sets": [{"weight": 50, "reps": null, "note": "1セット（回数不明）"}]}]}, {"id": "hist_tr_07", "month": "6月", "label": "6月 7日目", "date": "", "split": "PUSH", "splitNote": "種別不明（PUSH中心）", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 55, "reps": 8, "note": ""}, {"weight": 55, "reps": 8, "note": ""}, {"weight": 55, "reps": 5, "note": ""}, {"weight": 50, "reps": 7, "note": ""}, {"weight": 50, "reps": 6, "note": ""}, {"weight": 50, "reps": 5, "note": ""}]}, {"name": "ペックフライ", "note": "", "sets": [{"weight": 35, "reps": null, "note": "1/3セット（回数不明）"}, {"weight": 35, "reps": null, "note": "2/3セット（回数不明）"}, {"weight": 35, "reps": null, "note": "3/3セット（回数不明）"}]}, {"name": "スパイダーマン（種目名要確認）", "note": "種目名要確認", "sets": [{"weight": 20, "reps": null, "note": "1/2セット（回数不明）"}, {"weight": 20, "reps": null, "note": "2/2セット（回数不明）"}, {"weight": 15, "reps": null, "note": "1セット（回数不明）"}]}, {"name": "三頭筋種目（正式名称不明）", "note": "正式名称不明・回数・セット数不明", "sets": [{"weight": 35, "reps": null, "note": "回数・セット数不明"}]}]}, {"id": "hist_tr_08", "month": "6月", "label": "6月 8日目", "date": "", "split": "PUSH", "splitNote": "種別不明（PUSH中心）", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 60, "reps": 4, "note": ""}, {"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 6, "note": ""}, {"weight": 55, "reps": 4, "note": ""}, {"weight": 52.5, "reps": 5, "note": ""}, {"weight": 52.5, "reps": 5, "note": ""}, {"weight": 47.5, "reps": 5, "note": ""}, {"weight": 47.5, "reps": 8, "note": ""}]}, {"name": "ディップス", "note": "自重", "sets": [{"weight": 0, "reps": 10, "note": "自重"}, {"weight": 0, "reps": 9.5, "note": "自重・0.5回記録"}, {"weight": 0, "reps": 8.5, "note": "自重・0.5回記録"}]}, {"name": "ダンベルショルダープレス", "note": "8kgフォームに課題あり", "sets": [{"weight": 8, "reps": 10, "note": "フォームに課題あり"}, {"weight": 6, "reps": 10, "note": ""}, {"weight": 6, "reps": 10, "note": ""}]}, {"name": "トライセプスプッシュダウン", "note": "", "sets": [{"weight": 35, "reps": 8, "note": ""}, {"weight": 30, "reps": 7, "note": ""}, {"weight": 25, "reps": 10, "note": ""}]}]}, {"id": "hist_tr_09", "month": "7月", "label": "7月 9日目（7月2日）", "date": "2026-07-02", "split": "PUSH", "splitNote": "7月2日", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 70, "reps": 1, "note": "初成功"}, {"weight": 60, "reps": 6, "note": ""}, {"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 3, "note": ""}, {"weight": 55, "reps": 6, "note": ""}, {"weight": 55, "reps": 5, "note": ""}, {"weight": 55, "reps": 3, "note": ""}]}, {"name": "ダンベルショルダープレス", "note": "", "sets": [{"weight": 7, "reps": 12, "note": ""}, {"weight": 7, "reps": 12, "note": ""}, {"weight": 7, "reps": 12, "note": ""}]}, {"name": "ディップス", "note": "自重", "sets": [{"weight": 0, "reps": 10, "note": "自重"}, {"weight": 0, "reps": 10, "note": "自重"}, {"weight": 0, "reps": 10, "note": "自重"}]}]}, {"id": "hist_tr_10", "month": "7月", "label": "7月 10日目（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 65, "reps": 4, "note": ""}, {"weight": 65, "reps": 3, "note": ""}, {"weight": 65, "reps": 2, "note": ""}, {"weight": 60, "reps": 6, "note": ""}, {"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 4, "note": ""}, {"weight": 55, "reps": 6, "note": ""}, {"weight": 55, "reps": 3, "note": ""}, {"weight": 55, "reps": 3, "note": ""}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 8, "reps": 12, "note": ""}, {"weight": 8, "reps": 12, "note": ""}]}, {"name": "トライセプスプッシュダウン", "note": "", "sets": [{"weight": 35, "reps": 12, "note": ""}, {"weight": 35, "reps": 12, "note": ""}, {"weight": 35, "reps": 10, "note": ""}]}, {"name": "プッシュダウン", "note": "", "sets": [{"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}, {"weight": null, "reps": 10, "note": "重量不明"}]}]}, {"id": "hist_tr_11", "month": "7月", "label": "7月 12日目（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明・種別不明（PUSH）", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 65, "reps": 6, "note": ""}, {"weight": 65, "reps": 4, "note": ""}, {"weight": 65, "reps": 3, "note": ""}, {"weight": 60, "reps": 6, "note": ""}, {"weight": 60, "reps": 6, "note": ""}, {"weight": 60, "reps": 4, "note": ""}, {"weight": 55, "reps": 6, "note": ""}, {"weight": 55, "reps": 6, "note": ""}, {"weight": 55, "reps": 4, "note": ""}]}]}, {"id": "hist_tr_12", "month": "7月", "label": "7月 PULL①（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "", "sets": [{"weight": 0, "reps": 6, "note": ""}, {"weight": 0, "reps": 4, "note": ""}, {"weight": 0, "reps": 4, "note": ""}, {"weight": 0, "reps": 6, "note": ""}]}, {"name": "ベントオーバーロー", "note": "セット数不明", "sets": [{"weight": 35, "reps": 12, "note": "セット数不明"}]}, {"name": "ワンハンドダンベルローイング", "note": "左右10kg", "sets": [{"weight": 10, "reps": 12, "note": "左右10kg"}, {"weight": 10, "reps": 12, "note": "左右10kg"}, {"weight": 10, "reps": 12, "note": "左右10kg"}]}]}, {"id": "hist_tr_13", "month": "7月", "label": "7月 PUSH②（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 70, "reps": 3, "note": ""}, {"weight": 70, "reps": 2, "note": ""}, {"weight": 70, "reps": 2, "note": ""}, {"weight": 65, "reps": 5, "note": ""}, {"weight": 65, "reps": 5, "note": ""}, {"weight": 65, "reps": 3, "note": ""}, {"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 4, "note": ""}, {"weight": 60, "reps": 3, "note": ""}]}, {"name": "インクラインダンベルプレス", "note": "", "sets": [{"weight": 9, "reps": 10, "note": ""}, {"weight": 10, "reps": 20, "note": ""}, {"weight": 10, "reps": 20, "note": ""}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 12.5, "reps": 12, "note": ""}, {"weight": 12.5, "reps": 12, "note": ""}, {"weight": 12.5, "reps": 9, "note": ""}]}, {"name": "サイドレイズ", "note": "", "sets": [{"weight": 5, "reps": 12, "note": ""}, {"weight": 5, "reps": 12, "note": ""}, {"weight": 5, "reps": 12, "note": ""}]}, {"name": "スカルクラッシャー", "note": "重量・回数・セット数不明", "sets": [{"weight": null, "reps": null, "note": "重量・回数・セット数不明"}]}]}, {"id": "hist_tr_14", "month": "7月", "label": "7月 PULL②（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "", "sets": [{"weight": 0, "reps": 7, "note": ""}, {"weight": 0, "reps": 6, "note": ""}, {"weight": 0, "reps": 5, "note": ""}, {"weight": 0, "reps": 5, "note": ""}]}, {"name": "ベントオーバーロー", "note": "", "sets": [{"weight": 40, "reps": 12, "note": ""}, {"weight": 40, "reps": 12, "note": ""}]}, {"name": "ワンハンドダンベルローイング", "note": "左右10kg", "sets": [{"weight": 10, "reps": 12, "note": "左右10kg"}, {"weight": 10, "reps": 12, "note": "左右10kg"}]}, {"name": "ハンマーカール", "note": "両手7kg", "sets": [{"weight": 7, "reps": 12, "note": "両手7kg"}, {"weight": 7, "reps": 12, "note": "両手7kg"}, {"weight": 7, "reps": 12, "note": "両手7kg"}]}]}, {"id": "hist_tr_15", "month": "7月", "label": "7月 LEG①（日付不明）", "date": "", "split": "LEG", "splitNote": "日付不明", "exercises": [{"name": "バーベルスクワット", "note": "", "sets": [{"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 10, "note": ""}, {"weight": 55, "reps": 10, "note": ""}, {"weight": 55, "reps": 10, "note": ""}]}, {"name": "ルーマニアンデッドリフト", "note": "", "sets": [{"weight": 60, "reps": 12, "note": ""}, {"weight": 60, "reps": 12, "note": ""}, {"weight": 60, "reps": 12, "note": ""}]}, {"name": "カーフレイズ", "note": "", "sets": [{"weight": 55, "reps": 20, "note": ""}, {"weight": 55, "reps": 20, "note": ""}, {"weight": 55, "reps": 20, "note": ""}]}, {"name": "シングルレッグ・レッグプレス", "note": "左右40kg", "sets": [{"weight": 40, "reps": 10, "note": "左右40kg"}, {"weight": 40, "reps": 10, "note": "左右40kg"}, {"weight": 40, "reps": 10, "note": "左右40kg"}]}, {"name": "ハンギングレッグレイズ", "note": "", "sets": [{"weight": 0, "reps": 15, "note": ""}, {"weight": 0, "reps": 15, "note": ""}, {"weight": 0, "reps": 15, "note": ""}]}]}, {"id": "hist_tr_16", "month": "7月", "label": "7月 PUSH③（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明・ベンチプレス休憩3分", "exercises": [{"name": "ベンチプレス", "note": "休憩3分", "sets": [{"weight": 70, "reps": 4, "note": "休憩3分"}, {"weight": 70, "reps": 3, "note": "休憩3分"}, {"weight": 70, "reps": 3, "note": "休憩3分"}, {"weight": 65, "reps": 6, "note": "休憩3分"}, {"weight": 65, "reps": 5, "note": "休憩3分"}, {"weight": 65, "reps": 3, "note": "休憩3分"}, {"weight": 60, "reps": 6, "note": "休憩3分"}, {"weight": 60, "reps": 5, "note": "休憩3分"}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 50, "reps": 10, "note": ""}, {"weight": 50, "reps": 9, "note": ""}, {"weight": 50, "reps": 8, "note": ""}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 15, "reps": 9, "note": ""}, {"weight": 13.25, "reps": 9, "note": ""}, {"weight": 12.5, "reps": 9, "note": ""}]}, {"name": "サイドレイズ", "note": "左右6kg", "sets": [{"weight": 6, "reps": 12, "note": "左右6kg"}, {"weight": 6, "reps": 12, "note": "左右6kg"}]}, {"name": "スカルクラッシャー", "note": "", "sets": [{"weight": 30, "reps": 9, "note": ""}, {"weight": 30, "reps": 9, "note": ""}]}]}, {"id": "hist_tr_17", "month": "9月", "label": "9月 PULL①（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "6回×3セット＋追加3回", "sets": [{"weight": 0, "reps": 6, "note": ""}, {"weight": 0, "reps": 6, "note": ""}, {"weight": 0, "reps": 6, "note": ""}, {"weight": 0, "reps": 3, "note": "追加で3回"}]}, {"name": "ベントオーバーロー", "note": "", "sets": [{"weight": 50, "reps": 12, "note": ""}, {"weight": 50, "reps": 12, "note": ""}, {"weight": 50, "reps": 12, "note": ""}]}, {"name": "ワンハンドダンベルローイング", "note": "左右記録方法・セット数不明", "sets": [{"weight": 10, "reps": 15, "note": "左右記録方法・セット数不明"}]}, {"name": "ハンマーカール", "note": "左右8kg", "sets": [{"weight": 8, "reps": 12, "note": "左右8kg"}, {"weight": 8, "reps": 12, "note": "左右8kg"}, {"weight": 8, "reps": 12, "note": "左右8kg"}]}]}, {"id": "hist_tr_18", "month": "9月", "label": "9月 LEG①（日付不明）", "date": "", "split": "LEG", "splitNote": "日付不明", "exercises": [{"name": "バーベルスクワット", "note": "", "sets": [{"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 10, "note": ""}]}, {"name": "ルーマニアンデッドリフト", "note": "", "sets": [{"weight": 60, "reps": 12, "note": ""}, {"weight": 60, "reps": 12, "note": ""}, {"weight": 60, "reps": 12, "note": ""}, {"weight": 60, "reps": 12, "note": ""}]}, {"name": "カーフレイズ", "note": "左右15kg・回数不明", "sets": [{"weight": 15, "reps": null, "note": "1/3セット・左右15kg（回数不明）"}, {"weight": 15, "reps": null, "note": "2/3セット・左右15kg（回数不明）"}, {"weight": 15, "reps": null, "note": "3/3セット・左右15kg（回数不明）"}]}, {"name": "シングルレッグ・レッグプレス", "note": "回数・セット数不明", "sets": [{"weight": 45, "reps": null, "note": "回数・セット数不明"}]}, {"name": "ハンギングレッグレイズ", "note": "", "sets": [{"weight": 0, "reps": 15, "note": ""}, {"weight": 0, "reps": 15, "note": ""}, {"weight": 0, "reps": 15, "note": ""}]}, {"name": "インクラインダンベルカール", "note": "左右8kg・セット数不明", "sets": [{"weight": 8, "reps": 12, "note": "左右8kg・セット数不明"}]}]}, {"id": "hist_tr_19", "month": "9月", "label": "9月 PUSH①（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 70, "reps": 6, "note": ""}, {"weight": 70, "reps": 5, "note": ""}, {"weight": 70, "reps": 4, "note": ""}, {"weight": 65, "reps": 6, "note": ""}, {"weight": 65, "reps": 5, "note": ""}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 50, "reps": 10, "note": ""}, {"weight": 50, "reps": 10, "note": ""}, {"weight": 50, "reps": 10, "note": ""}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 12.5, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 10, "note": ""}]}, {"name": "サイドレイズ", "note": "セット数不明", "sets": [{"weight": 6, "reps": 15, "note": "セット数不明"}]}, {"name": "スカルクラッシャー", "note": "", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}]}]}, {"id": "hist_tr_20", "month": "9月", "label": "9月 PULL②（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "", "sets": [{"weight": 0, "reps": 6, "note": ""}, {"weight": 0, "reps": 6, "note": ""}, {"weight": 0, "reps": 6, "note": ""}, {"weight": 0, "reps": 6, "note": ""}]}, {"name": "ベントオーバーロー", "note": "", "sets": [{"weight": 50, "reps": 10, "note": ""}, {"weight": 45, "reps": 10, "note": ""}, {"weight": 45, "reps": 10, "note": ""}]}, {"name": "ワンハンドダンベルローイング", "note": "左右10kg", "sets": [{"weight": 10, "reps": 12, "note": "左右10kg"}, {"weight": 10, "reps": 12, "note": "左右10kg"}, {"weight": 10, "reps": 12, "note": "左右10kg"}]}, {"name": "リバースペックフライ", "note": "", "sets": [{"weight": 20, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}]}, {"name": "ハンマーカール", "note": "記録不明", "sets": [{"weight": null, "reps": null, "note": "記録不明"}]}]}, {"id": "hist_tr_21", "month": "9月", "label": "9月 LEG②（日付不明）", "date": "", "split": "LEG", "splitNote": "日付不明", "exercises": [{"name": "機械スクワット", "note": "", "sets": [{"weight": 60, "reps": 12, "note": ""}, {"weight": 70, "reps": 12, "note": ""}, {"weight": 80, "reps": 12, "note": ""}, {"weight": 90, "reps": 12, "note": ""}]}, {"name": "シングルレッグ・レッグプレス", "note": "左右", "sets": [{"weight": 50, "reps": 10, "note": "左右50kg"}, {"weight": 40, "reps": 12, "note": "左右40kg"}, {"weight": 40, "reps": 12, "note": "左右40kg"}]}, {"name": "ルーマニアンデッドリフト", "note": "", "sets": [{"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 10, "note": ""}]}, {"name": "カーフレイズ", "note": "両手に20kg", "sets": [{"weight": 20, "reps": 20, "note": "両手に20kg"}, {"weight": 20, "reps": 20, "note": "両手に20kg"}]}, {"name": "ハンギングレッグレイズ", "note": "自宅で腹筋をする予定（実施回数不明）", "sets": [{"weight": 0, "reps": null, "note": "自宅で腹筋をする予定（実施回数不明）"}]}, {"name": "インクラインダンベルカール", "note": "", "sets": [{"weight": 10, "reps": 10, "note": ""}, {"weight": 10, "reps": 10, "note": ""}, {"weight": 10, "reps": 10, "note": ""}]}]}, {"id": "hist_tr_22", "month": "9月", "label": "9月 PUSH②（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明・70kgが3回しか上がらなかった日", "exercises": [{"name": "ベンチプレス", "note": "70kgが3回しか上がらなかった日", "sets": [{"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 7, "note": ""}, {"weight": 60, "reps": 5, "note": ""}]}, {"name": "足上げベンチプレス", "note": "足上げ", "sets": [{"weight": 60, "reps": 6, "note": "足上げ"}, {"weight": 60, "reps": 4, "note": "足上げ"}]}, {"name": "胸を縮める種目（正式名称不明）", "note": "正式名称不明", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 35, "reps": 10, "note": ""}, {"weight": 40, "reps": 10, "note": ""}]}, {"name": "スカルクラッシャー", "note": "", "sets": [{"weight": 32.5, "reps": 10, "note": ""}, {"weight": 32.5, "reps": 10, "note": ""}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 45, "reps": 10, "note": ""}, {"weight": 45, "reps": 10, "note": ""}, {"weight": 45, "reps": 10, "note": ""}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 10, "reps": 10, "note": ""}, {"weight": 10, "reps": 9, "note": ""}]}]}, {"id": "hist_tr_23", "month": "9月", "label": "9月 PULL③（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "", "sets": [{"weight": 0, "reps": 10, "note": ""}, {"weight": 0, "reps": 10, "note": ""}, {"weight": 0, "reps": 8, "note": ""}]}, {"name": "ベントオーバーロー", "note": "", "sets": [{"weight": 50, "reps": 12, "note": ""}, {"weight": 50, "reps": 12, "note": ""}, {"weight": 50, "reps": 12, "note": ""}]}, {"name": "ワンハンドダンベルローイング", "note": "左右10kg", "sets": [{"weight": 10, "reps": 15, "note": "左右10kg"}, {"weight": 10, "reps": 15, "note": "左右10kg"}, {"weight": 10, "reps": 15, "note": "左右10kg"}]}, {"name": "リバースペックフライ", "note": "", "sets": [{"weight": 25, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}]}, {"name": "ハンマーカール", "note": "左右9kg・3セット目セット数不明", "sets": [{"weight": 9, "reps": 12, "note": "左右9kg"}, {"weight": 9, "reps": 12, "note": "左右9kg"}, {"weight": 9, "reps": 10, "note": "左右9kg・セット数不明"}]}]}, {"id": "hist_tr_24", "month": "9月", "label": "9月 LEG③（日付不明）", "date": "", "split": "LEG", "splitNote": "日付不明", "exercises": [{"name": "機械スクワット", "note": "", "sets": [{"weight": 90, "reps": 12, "note": ""}, {"weight": 90, "reps": 12, "note": ""}, {"weight": 90, "reps": 12, "note": ""}, {"weight": 90, "reps": 12, "note": ""}]}, {"name": "シングルレッグ・レッグプレス", "note": "左右", "sets": [{"weight": 50, "reps": 10, "note": "左右50kg"}, {"weight": 40, "reps": 12, "note": "左右40kg"}, {"weight": 40, "reps": 12, "note": "左右40kg"}]}, {"name": "カーフレイズ", "note": "60kgちょうどよい重量とのメモ", "sets": [{"weight": 40, "reps": 20, "note": ""}, {"weight": 50, "reps": 20, "note": ""}, {"weight": 60, "reps": 20, "note": "ちょうどよい重量とのメモ"}]}, {"name": "ハンギングレッグレイズ", "note": "", "sets": [{"weight": 0, "reps": 15, "note": ""}]}, {"name": "ハンマーカール", "note": "左右10kg", "sets": [{"weight": 10, "reps": 10, "note": "左右10kg"}]}]}, {"id": "hist_tr_25", "month": "9月", "label": "9月 PUSH③（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明・80kg自己ベスト", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 80, "reps": 1, "note": "自己ベスト"}, {"weight": 75, "reps": 4, "note": ""}, {"weight": 75, "reps": 3, "note": ""}, {"weight": 70, "reps": 5, "note": ""}, {"weight": 65, "reps": 7, "note": ""}, {"weight": 65, "reps": 6, "note": ""}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 55, "reps": 10, "note": ""}, {"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 5, "note": ""}]}, {"name": "ディップス", "note": "自重", "sets": [{"weight": 0, "reps": 10, "note": "自重"}, {"weight": 0, "reps": 10, "note": "自重"}, {"weight": 0, "reps": 10, "note": "自重"}]}, {"name": "胸を縮める種目（正式名称不明）", "note": "正式名称不明", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 10, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 10, "note": ""}]}, {"name": "スカルクラッシャー", "note": "", "sets": [{"weight": 32.5, "reps": 10, "note": ""}, {"weight": 32.5, "reps": 10, "note": ""}]}]}, {"id": "hist_tr_26", "month": "9月", "label": "9月 PULL④（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "", "sets": [{"weight": 0, "reps": 10, "note": ""}, {"weight": 0, "reps": 10, "note": ""}, {"weight": 0, "reps": 8, "note": ""}]}, {"name": "ベントオーバーロー", "note": "", "sets": [{"weight": 50, "reps": 10, "note": ""}, {"weight": 45, "reps": 10, "note": ""}, {"weight": 45, "reps": 10, "note": ""}]}, {"name": "ワンハンドダンベルローイング", "note": "左右10kg・ゆっくり", "sets": [{"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}, {"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}, {"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}]}, {"name": "リバースペックフライ", "note": "", "sets": [{"weight": 20, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}]}, {"name": "ハンマーカール（左）", "note": "左右別記録・2セット実施", "sets": [{"weight": 9, "reps": 12, "note": "左9kg・1/2セット"}, {"weight": 9, "reps": 12, "note": "左9kg・2/2セット"}]}, {"name": "ハンマーカール（右）", "note": "左右別記録・2セット実施", "sets": [{"weight": 10, "reps": 10, "note": "右10kg・1/2セット"}, {"weight": 10, "reps": 10, "note": "右10kg・2/2セット"}]}]}, {"id": "hist_tr_27", "month": "9月", "label": "9月 LEG④（日付不明）", "date": "", "split": "LEG", "splitNote": "日付不明・次回デッドリフト予定メモ", "exercises": [{"name": "機械スクワット", "note": "次回デッドリフト追加予定メモ", "sets": [{"weight": 90, "reps": 10, "note": ""}, {"weight": 100, "reps": 10, "note": ""}, {"weight": 100, "reps": 10, "note": ""}, {"weight": 100, "reps": 10, "note": ""}]}, {"name": "シングルレッグ・レッグプレス", "note": "左右・30kg×10回×2セット要確認", "sets": [{"weight": 40, "reps": 10, "note": "左右40kg"}, {"weight": 30, "reps": 10, "note": "左右30kg・原文30kg 10kg×2仮整理"}, {"weight": 30, "reps": 10, "note": "左右30kg・原文30kg 10kg×2仮整理"}]}, {"name": "カーフレイズ", "note": "", "sets": [{"weight": 60, "reps": 20, "note": ""}, {"weight": 60, "reps": 20, "note": ""}, {"weight": 60, "reps": 20, "note": ""}]}, {"name": "ハンギングレッグレイズ", "note": "セット数不明", "sets": [{"weight": 0, "reps": 15, "note": "セット数不明"}]}, {"name": "ハンマーカール", "note": "左右10kg", "sets": [{"weight": 10, "reps": 10, "note": "左右10kg"}, {"weight": 10, "reps": 10, "note": "左右10kg"}, {"weight": 10, "reps": 10, "note": "左右10kg"}]}]}, {"id": "hist_tr_28", "month": "9月", "label": "9月 PUSH④（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 75, "reps": 5, "note": ""}, {"weight": 75, "reps": 2, "note": ""}, {"weight": 75, "reps": 2, "note": ""}, {"weight": 70, "reps": 5, "note": ""}, {"weight": 70, "reps": 4, "note": ""}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 6, "note": ""}, {"weight": 60, "reps": 5, "note": ""}]}, {"name": "ディップス", "note": "自重", "sets": [{"weight": 0, "reps": 10, "note": "自重"}, {"weight": 0, "reps": 10, "note": "自重"}]}, {"name": "胸を縮める種目（正式名称不明）", "note": "正式名称不明", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 12.5, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 9, "note": ""}]}, {"name": "ケーブル・トライセプス・プレスダウン", "note": "", "sets": [{"weight": 30, "reps": 10, "note": ""}]}]}, {"id": "hist_tr_29", "month": "9月", "label": "9月 PULL⑤（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "", "sets": [{"weight": 0, "reps": 10, "note": ""}, {"weight": 0, "reps": 10, "note": ""}, {"weight": 0, "reps": 8, "note": ""}]}, {"name": "ベントオーバーロー", "note": "", "sets": [{"weight": 45, "reps": 10, "note": ""}, {"weight": 45, "reps": 10, "note": ""}, {"weight": 45, "reps": 10, "note": ""}]}, {"name": "ワンハンドダンベルローイング", "note": "左右10kg・ゆっくり", "sets": [{"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}, {"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}, {"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}]}, {"name": "リバースペックフライ", "note": "", "sets": [{"weight": 20, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}, {"weight": 20, "reps": 10, "note": ""}]}, {"name": "ハンマーカール", "note": "左右10kg", "sets": [{"weight": 10, "reps": 10, "note": "左右10kg"}, {"weight": 10, "reps": 10, "note": "左右10kg"}, {"weight": 10, "reps": 10, "note": "左右10kg"}]}, {"name": "リストカール", "note": "", "sets": [{"weight": 6, "reps": 12, "note": ""}, {"weight": 6, "reps": 12, "note": ""}, {"weight": 6, "reps": 12, "note": ""}]}]}, {"id": "hist_tr_30", "month": "9月", "label": "9月 LEG⑤（日付不明）", "date": "", "split": "LEG", "splitNote": "日付不明", "exercises": [{"name": "バーベルスクワット", "note": "", "sets": [{"weight": 65, "reps": 10, "note": ""}, {"weight": 65, "reps": 10, "note": ""}, {"weight": 65, "reps": 10, "note": ""}, {"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 10, "note": ""}]}, {"name": "ルーマニアンデッドリフト", "note": "", "sets": [{"weight": 80, "reps": 10, "note": ""}, {"weight": 80, "reps": 10, "note": ""}, {"weight": 80, "reps": 10, "note": ""}, {"weight": 80, "reps": 10, "note": ""}]}, {"name": "カーフレイズ", "note": "", "sets": [{"weight": 65, "reps": 20, "note": ""}, {"weight": 65, "reps": 20, "note": ""}, {"weight": 65, "reps": 20, "note": ""}]}, {"name": "ハンギングレッグレイズ", "note": "", "sets": [{"weight": 0, "reps": 15, "note": ""}, {"weight": 0, "reps": 15, "note": ""}, {"weight": 0, "reps": 15, "note": ""}]}]}, {"id": "hist_tr_31", "month": "9月", "label": "9月 PUSH⑤（日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明", "exercises": [{"name": "ベンチプレス", "note": "", "sets": [{"weight": 70, "reps": 6, "note": ""}, {"weight": 70, "reps": 5, "note": ""}, {"weight": 70, "reps": 4, "note": ""}, {"weight": 65, "reps": 3, "note": ""}, {"weight": 65, "reps": 3, "note": ""}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 60, "reps": 10, "note": ""}, {"weight": 60, "reps": 8, "note": ""}, {"weight": 60, "reps": 4, "note": ""}]}, {"name": "ディップス", "note": "自重", "sets": [{"weight": 0, "reps": 10, "note": "自重"}, {"weight": 0, "reps": 10, "note": "自重"}, {"weight": 0, "reps": 10, "note": "自重"}]}, {"name": "胸を縮める種目（正式名称不明）", "note": "正式名称不明", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 12.5, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 8, "note": ""}, {"weight": 12.5, "reps": 8, "note": ""}]}, {"name": "ケーブル・トライセプス・プレスダウン", "note": "回数・セット数不明", "sets": [{"weight": 30, "reps": null, "note": "回数・セット数不明"}]}]}, {"id": "hist_tr_32", "month": "9月", "label": "9月 PULL⑥（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "", "sets": [{"weight": 0, "reps": 10, "note": ""}, {"weight": 0, "reps": 10, "note": ""}, {"weight": 0, "reps": 10, "note": ""}]}, {"name": "ベントオーバーロー", "note": "", "sets": [{"weight": 45, "reps": 10, "note": ""}, {"weight": 47, "reps": 10, "note": ""}, {"weight": 47, "reps": 10, "note": ""}]}, {"name": "ワンハンドダンベルローイング", "note": "左右10kg・ゆっくり", "sets": [{"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}, {"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}, {"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}]}, {"name": "リバースペックフライ", "note": "", "sets": [{"weight": 25, "reps": 10, "note": ""}, {"weight": 25, "reps": 10, "note": ""}, {"weight": 25, "reps": 10, "note": ""}]}, {"name": "ハンマーカール", "note": "左右10kg", "sets": [{"weight": 10, "reps": 10, "note": "左右10kg"}, {"weight": 10, "reps": 10, "note": "左右10kg"}, {"weight": 10, "reps": 10, "note": "左右10kg"}]}, {"name": "リストカール", "note": "", "sets": [{"weight": 6, "reps": 12, "note": ""}]}]}, {"id": "hist_tr_33", "month": "9月", "label": "9月 LEG⑥（日付不明）", "date": "", "split": "LEG", "splitNote": "日付不明", "exercises": [{"name": "機械スクワット", "note": "", "sets": [{"weight": 100, "reps": 10, "note": ""}, {"weight": 100, "reps": 10, "note": ""}, {"weight": 100, "reps": 10, "note": ""}, {"weight": 90, "reps": 10, "note": ""}]}, {"name": "ルーマニアンデッドリフト", "note": "", "sets": [{"weight": 80, "reps": 10, "note": ""}, {"weight": 80, "reps": 10, "note": ""}, {"weight": 80, "reps": 10, "note": ""}, {"weight": 80, "reps": 10, "note": ""}]}, {"name": "カーフレイズ", "note": "", "sets": [{"weight": 65, "reps": 20, "note": ""}, {"weight": 65, "reps": 20, "note": ""}, {"weight": 65, "reps": 20, "note": ""}]}, {"name": "ハンギングレッグレイズ", "note": "", "sets": [{"weight": 0, "reps": 15, "note": ""}, {"weight": 0, "reps": 15, "note": ""}, {"weight": 0, "reps": 15, "note": ""}]}]}, {"id": "hist_tr_34", "month": "11月", "label": "11月 PUSH（1回目・日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明・1回目", "exercises": [{"name": "ベンチプレス・ウォームアップ", "note": "ウォームアップ", "sets": [{"weight": 20, "reps": 40, "note": "ウォームアップ"}, {"weight": 50, "reps": 5, "note": "ウォームアップ"}]}, {"name": "ベンチプレス", "note": "休憩3分", "sets": [{"weight": 70, "reps": 6, "note": "休憩3分"}, {"weight": 70, "reps": 5, "note": "休憩3分"}, {"weight": 70, "reps": 4, "note": "休憩3分"}, {"weight": 65, "reps": 5, "note": "休憩3分"}, {"weight": 65, "reps": 3, "note": "休憩3分"}]}, {"name": "ディップス", "note": "自重・休憩2分30秒", "sets": [{"weight": 0, "reps": 10, "note": "自重・休憩2分30秒"}, {"weight": 0, "reps": 10, "note": "自重・休憩2分30秒"}, {"weight": 0, "reps": 10, "note": "自重・休憩2分30秒"}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 12.5, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 10, "note": ""}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 60, "reps": 5, "note": ""}, {"weight": 60, "reps": 3, "note": ""}, {"weight": 50, "reps": 8, "note": ""}]}, {"name": "ケーブル・トライセプス・プレスダウン", "note": "", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}]}, {"name": "胸を縮める種目（正式名称不明）", "note": "正式名称不明", "sets": [{"weight": 30, "reps": 8, "note": ""}, {"weight": 30, "reps": 7, "note": ""}, {"weight": 30, "reps": 7, "note": ""}]}]}, {"id": "hist_tr_35", "month": "11月", "label": "11月 PUSH（2回目・2週間以上の休み後・日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明・2回目（2週間以上の休み後）", "exercises": [{"name": "ベンチプレス・ウォームアップ", "note": "ウォームアップ", "sets": [{"weight": 50, "reps": 5, "note": "ウォームアップ"}, {"weight": 60, "reps": 3, "note": "ウォームアップ"}]}, {"name": "ベンチプレス", "note": "休憩3分・65kgが思ったより上がったため70kgに挑戦メモ", "sets": [{"weight": 65, "reps": 8, "note": "休憩3分"}, {"weight": 70, "reps": 6, "note": "休憩3分"}, {"weight": 70, "reps": 5, "note": "休憩3分"}, {"weight": 70, "reps": 3, "note": "休憩3分"}, {"weight": 65, "reps": 5, "note": "休憩3分"}]}, {"name": "ディップス", "note": "自重・休憩2分30秒", "sets": [{"weight": 0, "reps": 10, "note": "自重・休憩2分30秒"}, {"weight": 0, "reps": 10, "note": "自重・休憩2分30秒"}, {"weight": 0, "reps": 10, "note": "自重・休憩2分30秒"}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 50, "reps": 10, "note": ""}, {"weight": 60, "reps": 5, "note": ""}, {"weight": 50, "reps": 10, "note": ""}]}, {"name": "胸を縮める種目（正式名称不明）", "note": "正式名称不明・回数・セット数不明", "sets": [{"weight": 30, "reps": null, "note": "回数・セット数不明"}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 12.5, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 10, "note": ""}, {"weight": 12.5, "reps": 10, "note": ""}]}, {"name": "ケーブル・トライセプス・プレスダウン", "note": "セット数不明", "sets": [{"weight": 30, "reps": 10, "note": "セット数不明"}]}]}, {"id": "hist_tr_36", "month": "11月", "label": "11月 PULL（日付不明）", "date": "", "split": "PULL", "splitNote": "日付不明", "exercises": [{"name": "懸垂", "note": "", "sets": [{"weight": 0, "reps": 8, "note": ""}, {"weight": 0, "reps": 7, "note": ""}, {"weight": 0, "reps": 6, "note": ""}]}, {"name": "リバースペックフライ", "note": "", "sets": [{"weight": 25, "reps": 10, "note": ""}, {"weight": 25, "reps": 10, "note": ""}, {"weight": 25, "reps": 8, "note": ""}]}, {"name": "ベントオーバーロー", "note": "", "sets": [{"weight": 45, "reps": 10, "note": ""}, {"weight": 47, "reps": 10, "note": ""}, {"weight": 47, "reps": 10, "note": ""}]}, {"name": "ワンハンドダンベルローイング", "note": "左右10kg・ゆっくり", "sets": [{"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}, {"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}, {"weight": 10, "reps": 12, "note": "左右10kg・ゆっくり"}]}, {"name": "ハンマーカール（左）", "note": "左右別記録", "sets": [{"weight": 8, "reps": 10, "note": "左8kg"}, {"weight": 8, "reps": 10, "note": "左8kg"}]}, {"name": "ハンマーカール（右）", "note": "左右別記録", "sets": [{"weight": 9, "reps": 10, "note": "右9kg"}, {"weight": 9, "reps": 10, "note": "右9kg"}]}, {"name": "リストカール", "note": "セット数不明", "sets": [{"weight": 6, "reps": 12, "note": "セット数不明"}]}]}, {"id": "hist_tr_37", "month": "11月", "label": "11月 PUSH（3回目・日付不明）", "date": "", "split": "PUSH", "splitNote": "日付不明・3回目", "exercises": [{"name": "ベンチプレス・ウォームアップ", "note": "ウォームアップ・休憩3分", "sets": [{"weight": 50, "reps": 5, "note": "ウォームアップ・休憩3分"}, {"weight": 60, "reps": 3, "note": "ウォームアップ・休憩3分"}]}, {"name": "ベンチプレス", "note": "", "sets": [{"weight": 70, "reps": 6, "note": ""}, {"weight": 70, "reps": 4, "note": ""}, {"weight": 65, "reps": 5, "note": ""}, {"weight": 65, "reps": 5, "note": ""}, {"weight": 65, "reps": 4, "note": ""}]}, {"name": "インクラインベンチプレス", "note": "", "sets": [{"weight": 60, "reps": 8, "note": ""}, {"weight": 60, "reps": 8, "note": ""}, {"weight": 60, "reps": 7, "note": ""}]}, {"name": "ディップス", "note": "自重・休憩2分30秒・ゆっくり下げて早く上げる", "sets": [{"weight": 0, "reps": 10, "note": "自重・休憩2分30秒・ゆっくり下げて早く上げる"}, {"weight": 0, "reps": 10, "note": "自重・休憩2分30秒・ゆっくり下げて早く上げる"}, {"weight": 0, "reps": 10, "note": "自重・休憩2分30秒・ゆっくり下げて早く上げる"}]}, {"name": "ショルダープレス", "note": "", "sets": [{"weight": 15, "reps": 7, "note": ""}, {"weight": 15, "reps": 6, "note": ""}, {"weight": 15, "reps": 5, "note": ""}]}, {"name": "ケーブル・トライセプス・プレスダウン", "note": "", "sets": [{"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}, {"weight": 30, "reps": 10, "note": ""}]}, {"name": "胸を縮める種目（正式名称不明）", "note": "正式名称不明・セット数不明", "sets": [{"weight": 30, "reps": 10, "note": "セット数不明"}]}]}];

function isKnownNumber(val){
 return typeof val === 'number' && Number.isFinite(val);
}

function formatSetWeightReps(st){
 const wText = isKnownNumber(st.weight) ? `${st.weight}kg` : '重量不明';
 const rText = isKnownNumber(st.reps) ? `${st.reps}回` : '回数不明';
 const noteText = st.note ? ` [${st.note}]` : '';
 return `${wText} × ${rText}${noteText}`;
}

function formatSessionDateDisplay(sess){
 if(sess && sess.date) return sess.date;
 if(sess && sess.label) return `日付不明（${sess.label}）`;
 return '日付不明';
}

function backupAndMergeHistoricalTraining(){
 try{
  try{
   const rawExisting = localStorage.getItem(KEY);
   const backupKey = 'lls_v3_backup_pre_tr_import';
   if(rawExisting && !localStorage.getItem(backupKey)){
    localStorage.setItem(backupKey, rawExisting);
   }
  }catch(_storageErr){}

  if(!state || typeof state !== 'object') state = defaults();
  if(!state.training || typeof state.training !== 'object') state.training = { sessions: [], prHistory: [] };
  if(!Array.isArray(state.training.sessions)) state.training.sessions = [];

  const existingIds = new Set(state.training.sessions.map(s => s && s.id));
  const existingSignatures = new Set(state.training.sessions.map(s => JSON.stringify({
   date: (s && s.date) || '',
   label: (s && s.label) || '',
   split: (s && s.split) || '',
   exercises: (s && s.exercises) || []
  })));

  let added = 0;
  if(Array.isArray(HISTORICAL_TRAINING_IMPORT)){
   HISTORICAL_TRAINING_IMPORT.forEach(item => {
    const sig = JSON.stringify({
     date: item.date || '',
     label: item.label || '',
     split: item.split || '',
     exercises: item.exercises || []
    });
    if(!existingIds.has(item.id) && !existingSignatures.has(sig)){
     state.training.sessions.push(JSON.parse(JSON.stringify(item)));
     existingIds.add(item.id);
     existingSignatures.add(sig);
     added++;
    }
   });
  }

  if(added > 0 || !Array.isArray(state.training.prHistory) || state.training.prHistory.length === 0){
   if(typeof rebuildPrHistoryFromSessions === 'function'){
    rebuildPrHistoryFromSessions();
   }
   try{
    localStorage.setItem(KEY, JSON.stringify(state));
   }catch(_saveErr){}
  }
 }catch(e){
  console.warn('Historical training import error:', e);
 }
}

function calcEpley1RM(weight,reps){
 if(!isKnownNumber(weight) || !isKnownNumber(reps)) return 0;
 const w=Math.max(0,Number(weight));
 const r=Math.max(0,Math.round(Number(reps)));
 if(w<=0||r<=0)return 0;
 if(r===1)return Math.round(w*10)/10;
 return Math.round(w*(1+r/30)*10)/10;
}

function calcSessionVolume(sess){
 if(!sess||!Array.isArray(sess.exercises))return 0;
 let vol=0;
 sess.exercises.forEach(ex=>{
  (ex.sets||[]).forEach(st=>{
   if(!isKnownNumber(st.weight) || !isKnownNumber(st.reps)) return;
   vol+=Math.max(0,Number(st.weight))*Math.max(0,Number(st.reps));
  });
 });
 return Math.round(vol*10)/10;
}

function getSortedTrainingSessions(){
 const list=(state.training&&Array.isArray(state.training.sessions))?[...state.training.sessions]:[];
 return list.sort((a,b)=>{
  const da = a.date || '';
  const db = b.date || '';
  if(da && db && da !== db) return db.localeCompare(da);
  if(da && !db) return -1;
  if(!da && db) return 1;
  return String(a.id).localeCompare(String(b.id));
 });
}

function computeAllExercisePRs(){
 const sessions=[...(state.training&&state.training.sessions?state.training.sessions:[])].sort((a,b)=>(a.date||'').localeCompare(b.date||''));
 const prMap={};
 sessions.forEach(sess=>{
  (sess.exercises||[]).forEach(ex=>{
   const name=String(ex.name||'').trim();
   if(!name)return;
   if(!prMap[name]){
    prMap[name]={
     name,
     maxWeight:0,maxWeightDate:'',maxWeightReps:0,
     maxReps:0,maxRepsDate:'',maxRepsWeight:0,
     est1rm:0,est1rmDate:'',est1rmDetail:''
    };
   }
   const rec=prMap[name];
   const dateDisp = formatSessionDateDisplay(sess);
   (ex.sets||[]).forEach(st=>{
    if(!isKnownNumber(st.weight) || !isKnownNumber(st.reps)) return;
    const w=Math.max(0,Number(st.weight));
    const r=Math.max(0,Math.round(Number(st.reps)));
    if(r<=0)return;
    if(w>rec.maxWeight||(w===rec.maxWeight&&r>rec.maxWeightReps)){
     rec.maxWeight=w;
     rec.maxWeightReps=r;
     rec.maxWeightDate=dateDisp;
    }
    if(r>rec.maxReps||(r===rec.maxReps&&w>rec.maxRepsWeight)){
     rec.maxReps=r;
     rec.maxRepsWeight=w;
     rec.maxRepsDate=dateDisp;
    }
    const e1=calcEpley1RM(w,r);
    if(e1>rec.est1rm){
     rec.est1rm=e1;
     rec.est1rmDate=dateDisp;
     rec.est1rmDetail=`${w}kg×${r}回`;
    }
   });
  });
 });
 return prMap;
}

function rebuildPrHistoryFromSessions(){
 const chrono=[...(state.training&&Array.isArray(state.training.sessions)?state.training.sessions:[])].sort((a,b)=>{
  const da=a.date||''; const db=b.date||'';
  if(da!==db)return da.localeCompare(db);
  return String(a.id).localeCompare(String(b.id));
 });
 const runningBest={};
 const logs=[];
 chrono.forEach(sess=>{
  const dateDisp = formatSessionDateDisplay(sess);
  (sess.exercises||[]).forEach(ex=>{
   const name=String(ex.name||'').trim();
   if(!name)return;
   if(!runningBest[name]){
    runningBest[name]={maxWeight:0,maxReps:0,est1rm:0};
   }
   const cur=runningBest[name];
   let bestW=0,bestR=0,bestE1=0,bestE1Src='';
   (ex.sets||[]).forEach(st=>{
    if(!isKnownNumber(st.weight) || !isKnownNumber(st.reps)) return;
    const w=Math.max(0,Number(st.weight));
    const r=Math.max(0,Math.round(Number(st.reps)));
    if(r<=0)return;
    if(w>bestW)bestW=w;
    if(r>bestR)bestR=r;
    const e1=calcEpley1RM(w,r);
    if(e1>bestE1){bestE1=e1;bestE1Src=`${w}kg×${r}回`;}
   });
   if(bestW>0&&bestW>cur.maxWeight){
    logs.push({
     id:`${sess.id}_${name}_w`,
     date:dateDisp,
     exercise:name,
     metric:'最高重量',
     value:`${bestW}kg`,
     prevValue:cur.maxWeight>0?`${cur.maxWeight}kg`:'初記録'
    });
    cur.maxWeight=bestW;
   }
   if(bestE1>0&&bestE1>cur.est1rm&&cur.est1rm>0){
    logs.push({
     id:`${sess.id}_${name}_1rm`,
     date:dateDisp,
     exercise:name,
     metric:'推定1RM',
     value:`${bestE1}kg (${bestE1Src})`,
     prevValue:`${cur.est1rm}kg`
    });
    cur.est1rm=bestE1;
   }else if(bestE1>cur.est1rm){
    cur.est1rm=bestE1;
   }
   if(bestR>0&&bestR>cur.maxReps&&cur.maxReps>0){
    logs.push({
     id:`${sess.id}_${name}_r`,
     date:dateDisp,
     exercise:name,
     metric:'最高回数',
     value:`${bestR}回`,
     prevValue:`${cur.maxReps}回`
    });
    cur.maxReps=bestR;
   }else if(bestR>cur.maxReps){
    cur.maxReps=bestR;
   }
  });
 });
 state.training.prHistory=logs.reverse().slice(0,50);
 return logs;
}

function recordPrUpdatesForSession(sess,prevPrMap){
 const prevIds=new Set((state.training.prHistory||[]).map(x=>x.id));
 rebuildPrHistoryFromSessions();
 const prefix=`${sess.id}_`;
 return (state.training.prHistory||[]).filter(x=>String(x.id).startsWith(prefix)&&!prevIds.has(x.id));
}

function setTrainingSubTab(tab){
 currentTrainingSubTab=tab||'home';
 $$('#trainingSubTabs .filter').forEach(b=>b.classList.toggle('active',b.dataset.trTab===currentTrainingSubTab));
 const map={home:'trViewHome',graph:'trViewGraph',pr:'trViewPr',stats:'trViewStats',logs:'trViewLogs'};
 Object.entries(map).forEach(([k,id])=>{
  const el=$('#'+id);
  if(el)el.classList.toggle('active',k===currentTrainingSubTab);
 });
 renderTraining();
}

function renderTrainingSessionCard(sess){
 const vol=calcSessionVolume(sess);
 const totalSets=(sess.exercises||[]).reduce((sum,ex)=>sum+(ex.sets?ex.sets.length:0),0);
 const dateText=formatSessionDateDisplay(sess);
 const extraNote=sess.splitNote?` <small style="color:var(--muted)">(${esc(sess.splitNote)})</small>`:'';
 const exRows=(sess.exercises||[]).map(ex=>{
  const setsHtml=(ex.sets||[]).map((st,i)=>`<span class="tr-set-pill">${i+1}set: ${esc(formatSetWeightReps(st))}</span>`).join('');
  const exNote=ex.note?` <small style="color:var(--muted)">※${esc(ex.note)}</small>`:'';
  return `<div class="tr-ex-row"><div class="tr-ex-name">${esc(ex.name)}${exNote}</div><div class="tr-sets-pills">${setsHtml}</div></div>`;
 }).join('');
 return `
  <article class="tr-session-card split-${esc(sess.split)}">
   <div class="tr-session-head">
    <span class="tr-session-date">📅 ${esc(dateText)}${extraNote}</span>
    <span class="tr-split-badge ${esc(sess.split)}">${esc(sess.split)}</span>
   </div>
   <div class="tr-session-meta">
    <span>種目数: <b>${sess.exercises.length}</b></span>
    <span>合計セット: <b>${totalSets}</b></span>
    <span>確定総ボリューム: <b>${vol.toLocaleString()} kg</b></span>
   </div>
   <div class="tr-ex-list">${exRows}</div>
   <div class="tr-session-actions">
    <button class="mini-icon-btn" data-tr-edit="${sess.id}">編集</button>
    <button class="mini-icon-btn del" data-tr-del="${sess.id}">削除</button>
   </div>
  </article>
 `;
}

function renderTrainingHome(){
 if((!state.training||!Array.isArray(state.training.sessions)||state.training.sessions.length===0)&&typeof backupAndMergeHistoricalTraining==='function'){backupAndMergeHistoricalTraining();}
 const sessions=getSortedTrainingSessions();
 const curMonth=today().slice(0,7);
 const monthSessions=sessions.filter(s=>s.date&&s.date.startsWith(curMonth));
 const monthCount=monthSessions.length;
 const monthVol=Math.round(monthSessions.reduce((sum,s)=>sum+calcSessionVolume(s),0));

 const countEl=$('#trMonthCount');
 const volEl=$('#trMonthVolume');
 if(countEl)countEl.textContent=monthCount;
 if(volEl)volEl.textContent=monthVol.toLocaleString();

 const prHistEl=$('#trPrHistoryList');
 if(prHistEl){
  const prLogs=(state.training&&Array.isArray(state.training.prHistory))?state.training.prHistory:[];
  prHistEl.innerHTML=prLogs.length>0
   ?prLogs.slice(0,6).map(p=>`<div class="history-item"><div><strong>🏆 ${esc(p.exercise)}</strong><br><small style="color:var(--muted)">${esc(p.date)} ・ ${esc(p.metric)}更新（前: ${esc(p.prevValue)}）</small></div><span>${esc(p.value)}</span></div>`).join('')
   :'<p class="muted">トレーニングを記録すると、自己ベスト更新履歴がここに刻まれます。</p>';
 }

 const recentEl=$('#trRecentList');
 if(recentEl){
  recentEl.innerHTML=sessions.length>0
   ?sessions.slice(0,3).map(renderTrainingSessionCard).join('')
   :'<p class="muted">まだトレーニング記録がありません。「トレーニングを記録する」から最初の記録を登録しよう。</p>';
 }
}

function renderTrainingGraph(){
 const selectEl=$('#trGraphExerciseSelect');
 const containerEl=$('#trGraphContainer');
 if(!selectEl||!containerEl)return;

 const prMap=computeAllExercisePRs();
 const exerciseNames=Object.keys(prMap);
 if(exerciseNames.length===0){
  selectEl.innerHTML='<option value="">記録された種目がありません</option>';
  containerEl.innerHTML='<div class="empty-state">まだトレーニング記録がないためグラフを表示できません。<br>「鍛錬ホーム」から種目とセットを記録すると推移グラフが自動生成されます。</div>';
  return;
 }

 if(!currentGraphExercise||!exerciseNames.includes(currentGraphExercise)){
  currentGraphExercise=exerciseNames[0];
 }
 selectEl.innerHTML=exerciseNames.map(name=>`<option value="${esc(name)}" ${name===currentGraphExercise?'selected':''}>${esc(name)}</option>`).join('');

 // Collect chronological points for currentGraphExercise
 const sessions=[...(state.training.sessions||[])].sort((a,b)=>a.date.localeCompare(b.date));
 const points=[];
 sessions.forEach(sess=>{
  const matched=(sess.exercises||[]).filter(ex=>String(ex.name||'').trim()===currentGraphExercise);
  if(matched.length===0)return;
  let maxW=0,maxE1=0,vol=0;
  matched.forEach(ex=>{
   (ex.sets||[]).forEach(st=>{
    if(!isKnownNumber(st.weight) || !isKnownNumber(st.reps)) return;
    const w=Math.max(0,Number(st.weight));
    const r=Math.max(0,Math.round(Number(st.reps)));
    if(w>maxW)maxW=w;
    const e1=calcEpley1RM(w,r);
    if(e1>maxE1)maxE1=e1;
    vol+=w*r;
   });
  });
  const val=currentGraphMode==='est1rm'?maxE1:(currentGraphMode==='volume'?Math.round(vol):maxW);
  points.push({date:sess.date,val,maxW,maxE1,vol:Math.round(vol)});
 });

 if(points.length===0){
  containerEl.innerHTML='<div class="empty-state">選択した種目のデータがありません。</div>';
  return;
 }

 const W=420,H=210,padL=44,padR=18,padT=22,padB=34;
 const plotW=W-padL-padR,plotH=H-padT-padB;
 const vals=points.map(p=>p.val);
 let minV=Math.min(...vals),maxV=Math.max(...vals);
 if(minV===maxV){minV=Math.max(0,minV-5);maxV=maxV+5;}
 else{const margin=(maxV-minV)*0.15;minV=Math.max(0,minV-margin);maxV=maxV+margin;}

 const coords=points.map((p,idx)=>{
  const x=points.length===1?(padL+plotW/2):(padL+(idx/(points.length-1))*plotW);
  const y=padT+plotH-((p.val-minV)/(maxV-minV||1))*plotH;
  return {...p,x,y};
 });

 const polyline=coords.map(c=>`${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
 const areaPath=coords.length>1
  ?`M ${coords[0].x.toFixed(1)},${(padT+plotH).toFixed(1)} ` + coords.map(c=>`L ${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ') + ` L ${coords[coords.length-1].x.toFixed(1)},${(padT+plotH).toFixed(1)} Z`
  :'';

 // Grid lines (3 levels)
 const gridLevels=[0,0.5,1].map(t=>{
  const v=minV+(maxV-minV)*t;
  const y=padT+plotH-t*plotH;
  return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W-padR}" y2="${y.toFixed(1)}" stroke="#293b31" stroke-dasharray="3,3" stroke-width="1"/>
          <text x="${padL-6}" y="${(y+3).toFixed(1)}" fill="#9bb09f" font-size="9" text-anchor="end" font-family="DotGothic16,monospace">${Math.round(v*10)/10}</text>`;
 }).join('');

 const labelStep=Math.max(1,Math.ceil(coords.length/5));
 const dotsAndLabels=coords.map((c,idx)=>{
  const showDate=(idx===0||idx===coords.length-1||idx%labelStep===0);
  const shortDate=c.date.slice(5).replace('-','/');
  return `
   <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" fill="#e9c477" stroke="#101915" stroke-width="1.5"/>
   <text x="${c.x.toFixed(1)}" y="${(c.y-8).toFixed(1)}" fill="#ffe7a8" font-size="9" text-anchor="middle" font-family="DotGothic16,monospace">${c.val}kg</text>
   ${showDate?`<text x="${c.x.toFixed(1)}" y="${H-10}" fill="#a5b5a8" font-size="9" text-anchor="middle" font-family="DotGothic16,monospace">${shortDate}</text>`:''}
  `;
 }).join('');

 const latest=points[points.length-1];
 const first=points[0];
 const diff=Math.round((latest.val-first.val)*10)/10;
 const diffStr=diff>0?`+${diff}kg`:`${diff}kg`;

 containerEl.innerHTML=`
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:10px;color:var(--muted)">
   <span>記録回数: <b style="color:var(--text)">${points.length}回</b></span>
   <span>最新: <b style="color:var(--gold)">${latest.val}kg</b>（初回比 ${diffStr}）</span>
  </div>
  <svg class="tr-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(currentGraphExercise)}の推移グラフ">
   <defs>
    <linearGradient id="trLineFill" x1="0" y1="0" x2="0" y2="1">
     <stop offset="0%" stop-color="#e9c477" stop-opacity="0.28"/>
     <stop offset="100%" stop-color="#e9c477" stop-opacity="0.0"/>
    </linearGradient>
   </defs>
   ${gridLevels}
   ${areaPath?`<path d="${areaPath}" fill="url(#trLineFill)"/>`:''}
   ${coords.length>1?`<polyline fill="none" stroke="#e9c477" stroke-width="2.5" points="${polyline}"/>`:''}
   ${dotsAndLabels}
  </svg>
 `;
}

function renderTrainingPrBoard(){
 const el=$('#trPrBoardList');
 if(!el)return;
 const prMap=computeAllExercisePRs();
 const items=Object.values(prMap).sort((a,b)=>b.est1rm-a.est1rm);
 if(items.length===0){
  el.innerHTML='<div class="empty-state">まだ記録された種目がありません。トレーニングを記録すると自己ベストが自動集計されます。</div>';
  return;
 }
 el.innerHTML=items.map(pr=>`
  <div class="tr-pr-card">
   <div class="tr-pr-title">
    <span>⚔ ${esc(pr.name)}</span>
    <small>最終更新: ${esc(pr.est1rmDate||pr.maxWeightDate)}</small>
   </div>
   <div class="tr-pr-metrics">
    <div class="tr-pr-metric">
     <span>最高重量</span>
     <b>${pr.maxWeight}kg</b>
     <small>${pr.maxWeightReps}回 (${pr.maxWeightDate.slice(5)})</small>
    </div>
    <div class="tr-pr-metric">
     <span>最高回数</span>
     <b>${pr.maxReps}回</b>
     <small>${pr.maxRepsWeight}kg (${pr.maxRepsDate.slice(5)})</small>
    </div>
    <div class="tr-pr-metric">
     <span>推定1RM*</span>
     <b>${pr.est1rm}kg</b>
     <small>${esc(pr.est1rmDetail)}</small>
    </div>
   </div>
  </div>
 `).join('');
}

function renderTrainingStats(){
 const sessions=getSortedTrainingSessions();
 const splitBox=$('#trSplitChartBox');
 const countBox=$('#trMonthlyCountChartBox');
 const volBox=$('#trMonthlyVolChartBox');
 if(!splitBox||!countBox||!volBox)return;

 // 1. PUSH / PULL / LEG ratio
 const counts={PUSH:0,PULL:0,LEG:0};
 sessions.forEach(s=>{if(counts[s.split]!==undefined)counts[s.split]++;});
 const totalSess=sessions.length;
 if(totalSess===0){
  splitBox.innerHTML='<div class="empty-state" style="padding:12px">記録がまだありません。</div>';
 }else{
  const pPush=Math.round((counts.PUSH/totalSess)*100);
  const pPull=Math.round((counts.PULL/totalSess)*100);
  const pLeg=Math.max(0,100-pPush-pPull);
  splitBox.innerHTML=`
   <div class="tr-split-bar-track">
    <div class="tr-split-seg-PUSH" style="width:${(counts.PUSH/totalSess)*100}%"></div>
    <div class="tr-split-seg-PULL" style="width:${(counts.PULL/totalSess)*100}%"></div>
    <div class="tr-split-seg-LEG" style="width:${(counts.LEG/totalSess)*100}%"></div>
   </div>
   <div class="tr-split-legend">
    <div class="tr-split-legend-item"><strong style="color:#e88b7d">PUSH</strong><b>${pPush}%</b><small>${counts.PUSH}回</small></div>
    <div class="tr-split-legend-item"><strong style="color:#7db4e6">PULL</strong><b>${pPull}%</b><small>${counts.PULL}回</small></div>
    <div class="tr-split-legend-item"><strong style="color:#89cf8d">LEG</strong><b>${pLeg}%</b><small>${counts.LEG}回</small></div>
   </div>
  `;
 }

 // 2. Monthly aggregation (last 6 months up to current month)
 const cur=jstParts();
 const months=[];
 for(let i=5;i>=0;i--){
  const d=new Date(Date.UTC(cur.year,cur.month-1-i,1));
  const ym=`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;
  months.push({ym,label:`${d.getUTCMonth()+1}月`,count:0,volume:0});
 }
 sessions.forEach(s=>{
  const ym=s.date.slice(0,7);
  const m=months.find(x=>x.ym===ym);
  if(m){
   m.count++;
   m.volume+=Math.round(calcSessionVolume(s));
  }
 });

 function buildBarSvg(dataArr,valueKey,unitLabel,barColor){
  const maxVal=Math.max(1,...dataArr.map(d=>d[valueKey]));
  const W=420,H=175,padL=16,padR=16,padT=24,padB=28;
  const plotW=W-padL-padR,plotH=H-padT-padB;
  const colW=plotW/dataArr.length;
  const bars=dataArr.map((d,idx)=>{
   const val=d[valueKey];
   const barH=(val/maxVal)*plotH;
   const x=padL+idx*colW+colW*0.2;
   const bw=colW*0.6;
   const y=padT+plotH-barH;
   const dispVal=val>=10000?`${(val/1000).toFixed(1)}k`:val.toLocaleString();
   return `
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2,barH).toFixed(1)}" fill="${val>0?barColor:'#27382f'}" stroke="#101915" stroke-width="1" rx="2"/>
    <text x="${(x+bw/2).toFixed(1)}" y="${(y-6).toFixed(1)}" fill="${val>0?'#ffe7a8':'#7e9184'}" font-size="9" text-anchor="middle" font-family="DotGothic16,monospace">${dispVal}${val>0?unitLabel:''}</text>
    <text x="${(x+bw/2).toFixed(1)}" y="${H-9}" fill="#b7c6b9" font-size="10" text-anchor="middle" font-family="DotGothic16,monospace">${d.label}</text>
   `;
  }).join('');
  return `<svg class="tr-chart-svg" viewBox="0 0 ${W} ${H}"><line x1="${padL}" y1="${padT+plotH}" x2="${W-padR}" y2="${padT+plotH}" stroke="#3c5245" stroke-width="1"/>${bars}</svg>`;
 }

 countBox.innerHTML=buildBarSvg(months,'count','回','#d8b56b');
 volBox.innerHTML=buildBarSvg(months,'volume','','#7bc47f');
}

function renderTrainingLogs(){
 const listEl=$('#trAllLogsList');
 const badgeEl=$('#trTotalLogsBadge');
 if(!listEl)return;
 const sessions=getSortedTrainingSessions();
 if(badgeEl)badgeEl.textContent=`${sessions.length}件`;
 listEl.innerHTML=sessions.length>0
  ?sessions.map(renderTrainingSessionCard).join('')
  :'<div class="empty-state">まだトレーニング記録がありません。</div>';
}

function renderTraining(){
 renderTrainingHome();
 renderTrainingGraph();
 renderTrainingPrBoard();
 renderTrainingStats();
 renderTrainingLogs();
}

// Workout Session Create / Edit Modal
let draftWorkout=null;

function openTrainingSessionModal(editId=null){
 const existing=editId?(state.training.sessions||[]).find(s=>s.id===editId):null;
 if(existing){
  draftWorkout={
   id:existing.id,
   date:existing.date,
   split:existing.split,
   exercises:existing.exercises.map(ex=>({
    name:ex.name,
    sets:ex.sets.map(st=>({weight:st.weight,reps:st.reps}))
   }))
  };
 }else{
  draftWorkout={
   id:null,
   date:today(),
   split:'PUSH',
   exercises:[
    {name:'ベンチプレス',sets:[{weight:60,reps:10},{weight:60,reps:10},{weight:60,reps:10}]}
   ]
  };
 }
 renderTrainingModalBody();
}

function syncDraftFromInputs(){
 if(!draftWorkout)return;
 const dateEl=$('#trFormDate');
 const splitEl=$('#trFormSplit');
 if(dateEl&&dateEl.value)draftWorkout.date=dateEl.value;
 if(splitEl&&splitEl.value)draftWorkout.split=splitEl.value;
 draftWorkout.exercises.forEach((ex,exIdx)=>{
  const nameEl=$(`#trExName_${exIdx}`);
  if(nameEl)ex.name=nameEl.value;
  ex.sets.forEach((st,stIdx)=>{
   const wEl=$(`#trSetW_${exIdx}_${stIdx}`);
   const rEl=$(`#trSetR_${exIdx}_${stIdx}`);
   if(wEl)st.weight=wEl.value===''?'':Math.max(0,Number(wEl.value)||0);
   if(rEl)st.reps=rEl.value===''?'':Math.max(0,Math.round(Number(rEl.value)||0));
  });
 });
}

function renderTrainingModalBody(){
 if(!draftWorkout)return;
 const presets=TRAINING_PRESETS[draftWorkout.split]||[];
 const presetHtml=presets.map(p=>`<button type="button" class="tr-preset-chip" data-tr-preset="${esc(p)}">＋${esc(p)}</button>`).join('');

 const exCardsHtml=draftWorkout.exercises.map((ex,exIdx)=>{
  const setsHtml=ex.sets.map((st,stIdx)=>`
   <div class="tr-set-edit-row">
    <span class="tr-set-num">#${stIdx+1}</span>
    <input type="number" step="0.5" min="0" id="trSetW_${exIdx}_${stIdx}" value="${st.weight}" placeholder="kg">
    <input type="number" step="1" min="1" id="trSetR_${exIdx}_${stIdx}" value="${st.reps}" placeholder="回">
    <button type="button" class="tr-icon-del" data-tr-del-set="${exIdx}:${stIdx}" aria-label="セット削除">✕</button>
   </div>
  `).join('');

  return `
   <div class="tr-form-ex-card">
    <div class="tr-form-ex-top">
     <input type="text" id="trExName_${exIdx}" value="${esc(ex.name)}" placeholder="種目名（例：ベンチプレス）">
     <button type="button" class="tr-icon-del" style="width:36px" data-tr-del-ex="${exIdx}" aria-label="種目削除">🗑</button>
    </div>
    <div class="tr-set-grid-head"><span>SET</span><span>重量 (kg)</span><span>回数 (回)</span><span>削除</span></div>
    ${setsHtml}
    <button type="button" class="tr-add-set-btn" data-tr-add-set="${exIdx}">＋ セットを追加</button>
   </div>
  `;
 }).join('');

 openModal(`
  <h2>${draftWorkout.id?'トレーニング記録を編集':'トレーニングを記録'}</h2>
  <div class="form-row-2">
   <div class="form-field" style="margin:6px 0">
    <label>日付</label>
    <input type="date" id="trFormDate" value="${esc(draftWorkout.date)}">
   </div>
   <div class="form-field" style="margin:6px 0">
    <label>種別（部位分割）</label>
    <select id="trFormSplit">
     <option value="PUSH" ${draftWorkout.split==='PUSH'?'selected':''}>PUSH（押す・胸/肩/三頭）</option>
     <option value="PULL" ${draftWorkout.split==='PULL'?'selected':''}>PULL（引く・背中/二頭）</option>
     <option value="LEG" ${draftWorkout.split==='LEG'?'selected':''}>LEG（脚・下半身）</option>
    </select>
   </div>
  </div>

  <div class="form-field" style="margin:8px 0">
   <label>${esc(draftWorkout.split)} おすすめ種目から追加</label>
   <div class="tr-preset-chips">${presetHtml}</div>
  </div>

  <div id="trFormExercisesWrap">${exCardsHtml}</div>

  <button type="button" class="secondary-button full" id="trAddExerciseBtn" style="margin-top:4px">＋ 種目を追加する</button>

  <div class="modal-actions">
   <button type="button" class="secondary-button" id="cancelModal">キャンセル</button>
   <button type="button" class="primary-button" id="saveTrainingSessionBtn">記録を保存する</button>
  </div>
 `);

 $('#cancelModal').onclick=()=>{draftWorkout=null;closeModal()};
 $('#trFormSplit').onchange=()=>{
  syncDraftFromInputs();
  renderTrainingModalBody();
 };
 $('#trAddExerciseBtn').onclick=()=>{
  syncDraftFromInputs();
  draftWorkout.exercises.push({name:'',sets:[{weight:20,reps:10}]});
  renderTrainingModalBody();
 };
 $('#saveTrainingSessionBtn').onclick=()=>saveTrainingSession();
}

function saveTrainingSession(){
 syncDraftFromInputs();
 if(!draftWorkout)return;
 const dateStr=String(draftWorkout.date||'').trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)){
  toast('日付を正しく選択してください');
  return;
 }
 const split=['PUSH','PULL','LEG'].includes(draftWorkout.split)?draftWorkout.split:'PUSH';

 const cleanedExercises=[];
 for(let i=0;i<draftWorkout.exercises.length;i++){
  const ex=draftWorkout.exercises[i];
  const exName=String(ex.name||'').trim();
  if(!exName){
   toast(`${i+1}番目の種目名を入力してください`);
   return;
  }
  const validSets=(ex.sets||[]).map(st=>({
   weight:Math.max(0,Number(st.weight)||0),
   reps:Math.max(0,Math.round(Number(st.reps)||0))
  })).filter(st=>st.reps>0);

  if(validSets.length===0){
   toast(`「${exName}」に1回以上のセットを1つ以上入力してください`);
   return;
  }
  cleanedExercises.push({name:exName,sets:validSets});
 }

 if(cleanedExercises.length===0){
  toast('少なくとも1種目追加してください');
  return;
 }

 const prevPrMap=computeAllExercisePRs();
 const isEdit=Boolean(draftWorkout.id);
 const sessionObj={
  id:draftWorkout.id||Date.now()+Math.floor(Math.random()*10000),
  date:dateStr,
  split,
  exercises:cleanedExercises,
  updatedAt:new Date().toISOString()
 };

 if(isEdit){
  const idx=state.training.sessions.findIndex(s=>s.id===draftWorkout.id);
  if(idx>=0)state.training.sessions[idx]=sessionObj;
  else state.training.sessions.unshift(sessionObj);
 }else{
  state.training.sessions.unshift(sessionObj);
 }

 const prUpdates=recordPrUpdatesForSession(sessionObj,prevPrMap);
 if(!currentGraphExercise&&cleanedExercises[0]){
  currentGraphExercise=cleanedExercises[0].name;
 }

 draftWorkout=null;
 closeModal();
 render();
 if(prUpdates.length>0){
  toast(`🏆 記録保存＆自己ベスト更新！（${prUpdates[0].exercise}: ${prUpdates[0].value}）`);
 }else{
  toast(isEdit?'トレーニング記録を更新しました':'トレーニングを記録しました！');
 }
}

function deleteTrainingSession(id){
 const sess=(state.training.sessions||[]).find(s=>s.id===id);
 if(!sess)return;
 openModal(`
  <h2>トレーニング記録を削除しますか？</h2>
  <p>${esc(sess.date)}（${esc(sess.split)} / ${sess.exercises.length}種目）の記録を削除します。</p>
  <div class="modal-actions">
   <button class="secondary-button" id="cancelModal">キャンセル</button>
   <button class="danger-button" id="confirmDelTrBtn">削除する</button>
  </div>
 `);
 $('#cancelModal').onclick=closeModal;
 $('#confirmDelTrBtn').onclick=()=>{
  state.training.sessions=state.training.sessions.filter(s=>s.id!==id);
  rebuildPrHistoryFromSessions();
  closeModal();
  render();
  toast('トレーニング記録を削除しました');
 };
}

function render(){renderHome();renderQuestLists();renderTraining();renderCalendar();renderStats();renderAchievements();renderRecords();renderAreas();save()}
function roman(n){return ['I','II','III','IV','V','VI','VII','VIII','IX','X'][Math.min(9,n-1)]||String(n)}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function openModal(html){$('#modalContent').innerHTML=html;$('#modalBackdrop').classList.add('show')}
function closeModal(){$('#modalBackdrop').classList.remove('show')}
function fmt(ms){const s=Math.ceil(ms/1000);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')}
function startQuest(id){
 const q=state.quests.find(x=>x.id===id);if(!q)return;
 const done=(q.type==='main')?isMainQuestCleared(q):(q.doneKey===(q.type==='weekly'?weekKey():today()));
 if(done)return;
 const mult=getEffectiveMultiplier(today());
 const boostedXp=Math.round(q.xp*mult);
 const xpNote=mult>1?`${boostedXp} EXP（基本${q.xp} × ${formatMult(mult)}）`:`${q.xp} EXP`;
 const capWarn=(isAtLevelCap()&&q.type!=='main')?`<br><small style="color:#ffd36e">※現在レベル上限(Lv.${getLevelCap()})に達しています。レベルアップにはメインクエスト達成が必要です。</small>`:'';
 openModal(`<h2>クエストをクリアしますか？</h2><p>${esc(q.name)}<br>${q.minutes}分 ・ 報酬 ${xpNote}${capWarn}</p><div class="modal-actions"><button class="secondary-button" id="cancelModal">キャンセル</button><button class="primary-button" id="confirmClear">クリア！</button></div>`);
 $('#cancelModal').onclick=closeModal;
 $('#confirmClear').onclick=()=>completeQuest(q);
}
function completeQuest(q){
 const todayStr=today();
 const wasMain=(q.type==='main');
 const key=q.type==='weekly'?weekKey():todayStr;
 if(q.type==='daily'||q.type==='weekly'){
  q.doneKey=key;
 }else if(wasMain){
  q.cleared=true;
  q.doneKey=todayStr;
 }else{
  state.quests=state.quests.filter(x=>x.id!==q.id);
 }

 const capSync=syncLevelCap();
 const unlockedCap=wasMain?capSync.nextCap:null;

 const mult=getEffectiveMultiplier(todayStr);
 const earnedXp=Math.round(q.xp*mult);
 const wasCappedBefore=isAtLevelCap();
 const up=gainXP(earnedXp);
 state.stats[q.stat]=(state.stats[q.stat]||0)+Math.max(1,Math.round(q.minutes/15));
 const detailStr=mult>1?`${typeName(q.type)} (×${formatMult(mult).replace('倍','')})`:typeName(q.type);
 state.history.unshift({date:new Date().toISOString(),title:q.name,detail:detailStr,reward:earnedXp,baseReward:q.xp,appliedMultiplier:mult,minutes:q.minutes,stat:Math.max(1,Math.round(q.minutes/15)),statName:statName(q.stat)});
 state.activeTimer=null;closeModal();render();

 if(wasMain&&unlockedCap!==null){
  toast(`🔓 メインクエスト達成！レベル上限が Lv.${unlockedCap} に更新！`);
 }else if(up){
  toast(`LEVEL UP! Lv.${state.level}`);
 }else if(wasCappedBefore||isAtLevelCap()){
  toast(`+${earnedXp} EXP（現在上限Lv.${getLevelCap()}のためメインクエスト達成で解放）`);
 }else{
  toast(`+${earnedXp} EXP 獲得！`);
 }
}
function addQuestModal(){
 const initialType=(currentFilter!=='all'?currentFilter:'daily');
 openModal(`<h2>クエストを追加</h2>
  <div class="form-field"><label>クエスト名</label><input id="qName" placeholder="例：筋トレを30分する"></div>
  <div class="form-field"><label>種類（登録先カテゴリー）</label><select id="qType">
   <option value="daily" ${initialType==='daily'?'selected':''}>デイリー（毎日リセット）</option>
   <option value="weekly" ${initialType==='weekly'?'selected':''}>ウィークリー（毎週リセット）</option>
   <option value="main" ${initialType==='main'?'selected':''}>メイン（クリア数に応じてLv上限解放）</option>
   <option value="side" ${initialType==='side'?'selected':''}>サイド（単発サブ目標）</option>
   <option value="challenge" ${initialType==='challenge'?'selected':''}>チャレンジ（高難度単発）</option>
  </select></div>
  <div class="form-field"><label>目安時間（分）</label><input id="qMinutes" type="number" min="1" value="15"></div>
  <div class="form-field"><label>能力</label><select id="qStat"><option value="academic">アカデミック</option><option value="physical">フィジカル</option><option value="appearance">アピアランス</option><option value="music">ミュージック</option><option value="social">ソーシャル</option><option value="creation">クリエーション</option></select></div>
  <div class="form-field"><label>難易度</label><select id="qDifficulty"><option value="easy">EASY</option><option value="normal" ${initialType!=='main'?'selected':''}>NORMAL</option><option value="hard" ${initialType==='main'?'selected':''}>HARD</option></select></div>
  <div class="form-field" id="qDeadlineField" style="${initialType==='main'?'':'display:none'}"><label>達成期限（任意）</label><input id="qDeadline" type="date" min="${today()}"><small class="muted">メインクエストの達成目標日を設定できます。期限を過ぎてもクエストは消えません。</small></div>
  <div class="modal-actions"><button class="secondary-button" id="cancelModal">キャンセル</button><button class="primary-button" id="saveQuest">追加する</button></div>`);
 $('#cancelModal').onclick=closeModal;
 $('#qType').onchange=()=>{$('#qDeadlineField').style.display=$('#qType').value==='main'?'grid':'none'};
 $('#saveQuest').onclick=()=>{
  const name=$('#qName').value.trim();
  if(!name){toast('クエスト名を入力してね');return}
  const min=Math.max(1,Number($('#qMinutes').value)||15);
  const dif=$('#qDifficulty').value;
  const typeSelect=$('#qType');
  const qType=(typeSelect&&typeSelect.value)?typeSelect.value:'daily';
  const newQuest={
   id:Date.now()+Math.floor(Math.random()*1000),
   name,
   type:qType,
   minutes:min,
   stat:$('#qStat').value,
   difficulty:dif,
   ...(qType==='main'&&$('#qDeadline').value?{deadline:$('#qDeadline').value}:{}),
   xp:Math.round(min*(dif==='hard'?2.2:dif==='easy'?1:1.5)),
   doneKey:'',
   cleared:false
  };
  state.quests.push(newQuest);
  if(qType==='main')syncLevelCap();
  setQuestFilter(qType);
  closeModal();
  render();
  toast(`「${typeName(qType)}」に追加しました`);
 };
}
function editMainQuestDeadline(id){
 const q=state.quests.find(x=>x&&x.id===id&&x.type==='main');
 if(!q)return;
 openModal(`<h2>メインクエストの期限設定</h2>
  <p>${esc(q.name)}</p>
  <div class="form-field"><label>達成期限</label><input id="editQuestDeadline" type="date" min="${today()}" value="${esc(q.deadline||'')}"></div>
  <p class="muted">期限を過ぎてもクエストやレベル上限への影響はありません。期限は進捗を確認するための目安です。空欄にすると期限を解除できます。</p>
  <div class="modal-actions"><button class="secondary-button" id="cancelModal">キャンセル</button><button class="primary-button" id="saveQuestDeadline">保存する</button></div>`);
 $('#cancelModal').onclick=closeModal;
 $('#saveQuestDeadline').onclick=()=>{
  const value=$('#editQuestDeadline').value;
  if(value)q.deadline=value;else delete q.deadline;
  closeModal();render();toast(value?'目標期限を設定しました':'目標期限を解除しました');
 };
}

function startExplore(index){
 const areas=[['始まりの森',10],['水辺の小道',15],['古い洞窟',20],['忘れられた遺跡',30],['森の深層',45]];
 const [name,base]=areas[index];openModal(`<h2>${name}へ探索に出発</h2><p>探索時間を選んでください。終了すると素材を獲得できます。</p><div class="form-field"><label>探索時間</label><select id="exploreMinutes"><option value="${base}">${base}分</option><option value="${base*2}">${base*2}分</option><option value="${base*3}">${base*3}分</option></select></div><div class="modal-actions"><button class="secondary-button" id="cancelModal">戻る</button><button class="primary-button" id="goExplore">出発する</button></div>`);
 $('#cancelModal').onclick=closeModal;$('#goExplore').onclick=()=>{const mins=Number($('#exploreMinutes').value);state.exploration={name,endsAt:Date.now()+mins*60000,minutes:mins};closeModal();showExploreTimer();};
}
let exploreInterval=null;
function showExploreTimer(){
 const e=state.exploration;if(!e)return;
 openModal(`<h2>探索中：${e.name}</h2><div class="timer-box"><div class="timer-number" id="exploreTimer">--:--</div><div class="timer-caption">探索が終わるまで、もう少し。</div></div><button class="secondary-button full" id="closeExploreView">閉じる（探索は継続）</button>`);
 $('#closeExploreView').onclick=()=>closeModal();updateExplore();clearInterval(exploreInterval);exploreInterval=setInterval(updateExplore,1000);
}
function updateExplore(){if(!state.exploration)return;const ms=Math.max(0,state.exploration.endsAt-Date.now());const el=$('#exploreTimer');if(el)el.textContent=fmt(ms);if(ms<=0){clearInterval(exploreInterval);finishExplore()}}
function finishExplore(){const e=state.exploration;if(!e)return;const amount=Math.max(1,Math.floor(e.minutes/15));state.materials+=amount;state.explores++;state.exploration=null;addHistory(e.name+'の探索','素材を'+amount+'個発見',0);save();openModal(`<h2>探索完了！</h2><p>${e.name}から素材を持ち帰った。</p><div class="timer-box"><div class="timer-number">✦ ${amount}</div><div class="timer-caption">素材を獲得</div></div><button class="primary-button full" id="collectExplore">受け取る</button>`);$('#collectExplore').onclick=()=>{closeModal();render();toast('素材を獲得しました！')}}
function resetAllData(){
 openModal(`<h2>データをリセットしますか？</h2>
  <p>レベル・EXP・能力値・クエスト・履歴・カレンダー予定・探索記録など、すべてのデータを初期状態（Lv.1・クエスト0件）に戻します。<br><small style="color:#ff9b9b">※この操作は取り消せません（必要なら先にJSONバックアップを保存してください）。</small></p>
  <div class="modal-actions">
   <button class="secondary-button" id="cancelResetBtn">キャンセル</button>
   <button class="danger-button" id="confirmResetBtn">すべて初期化する</button>
  </div>`);
 $('#cancelResetBtn').onclick=()=>settingsModal();
 $('#confirmResetBtn').onclick=()=>{
  localStorage.removeItem(KEY);
  state=ensureStateShape(defaults());
  syncLevelCap();
  save();
  closeModal();
  render();
  toast('すべてのデータを初期状態にリセットしました');
 };
}
function settingsModal(){
 openModal(`<h2>設定</h2>
  <div class="form-field"><label>プレイヤー名</label><input id="nameSetting" value="${esc(state.playerName)}"></div>
  <div class="form-field"><label>Lv.100の目標日</label><input id="dateSetting" type="date" value="${state.targetDate}"></div>
  <p>データはこの端末のブラウザ内に保存されます。</p>
  <div class="modal-actions"><button class="secondary-button" id="cancelModal">閉じる</button><button class="primary-button" id="saveSettings">保存</button></div>
  <hr style="border:none;border-top:1px solid #33473b;margin:16px 0 12px">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
   <span style="font-size:12px;color:#b7c5bc">テストデータや進行状況を消去して最初から始める</span>
   <button class="danger-button" id="openResetModalBtn" style="white-space:nowrap">データ初期化</button>
  </div>`);
 $('#cancelModal').onclick=closeModal;
 $('#saveSettings').onclick=()=>{state.playerName=$('#nameSetting').value.trim()||'冒険者';state.targetDate=$('#dateSetting').value||state.targetDate;closeModal();render();toast('設定を保存しました')};
 $('#openResetModalBtn').onclick=()=>resetAllData();
}
function exportData(){const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='life-leveling-backup.json';a.click();URL.revokeObjectURL(a.href)}
function importData(file){const r=new FileReader();r.onload=()=>{try{const d=JSON.parse(r.result);if(!d.quests||!d.stats)throw 0;state=ensureStateShape(d);refreshPeriods();cleanupStaleNotifLogs();render();toast('バックアップを復元しました')}catch{toast('ファイルを読み込めませんでした')}};r.readAsText(file)}
function bind(){
 document.addEventListener('click',e=>{
  const nav=e.target.closest('[data-screen]');if(nav){showScreen(nav.dataset.screen);return}
  const go=e.target.closest('[data-go]');if(go){showScreen(go.dataset.go);return}
  const goFilter=e.target.closest('[data-go-filter]');if(goFilter){setQuestFilter(goFilter.dataset.goFilter);showScreen('quests');return}
  if(e.target.closest('#addQuestBtn')){addQuestModal();return}
  const editDeadline=e.target.closest('[data-edit-deadline]');if(editDeadline){editMainQuestDeadline(Number(editDeadline.dataset.editDeadline));return}
  const start=e.target.closest('[data-start]');if(start){startQuest(Number(start.dataset.start));return}
  const area=e.target.closest('[data-area]');if(area){startExplore(Number(area.dataset.area));return}
  const calDate=e.target.closest('[data-cal-date]');if(calDate){calSelectedDate=calDate.dataset.calDate;renderCalendar();return}
  const editEv=e.target.closest('[data-edit-event]');if(editEv){openEventModal(Number(editEv.dataset.editEvent));return}
  const delEv=e.target.closest('[data-del-event]');if(delEv){deleteEvent(Number(delEv.dataset.delEvent));return}
  const stEv=e.target.closest('[data-status-event]');if(stEv){toggleEventStatus(Number(stEv.dataset.statusEvent),stEv.dataset.statusVal);return}
  const trTab=e.target.closest('[data-tr-tab]');if(trTab){setTrainingSubTab(trTab.dataset.trTab);return}
  const trJump=e.target.closest('[data-tr-jump]');if(trJump){setTrainingSubTab(trJump.dataset.trJump);return}
  const trGMode=e.target.closest('[data-tr-gmode]');if(trGMode){currentGraphMode=trGMode.dataset.trGmode;$$('#trGraphModeRow .filter').forEach(x=>x.classList.toggle('active',x===trGMode));renderTrainingGraph();return}
  const trEdit=e.target.closest('[data-tr-edit]');if(trEdit){openTrainingSessionModal(Number(trEdit.dataset.trEdit));return}
  const trDel=e.target.closest('[data-tr-del]');if(trDel){deleteTrainingSession(Number(trDel.dataset.trDel));return}
  const trPreset=e.target.closest('[data-tr-preset]');if(trPreset&&draftWorkout){syncDraftFromInputs();const pName=trPreset.dataset.trPreset;const emptyIdx=draftWorkout.exercises.findIndex(x=>!String(x.name||'').trim());if(emptyIdx>=0){draftWorkout.exercises[emptyIdx].name=pName;}else{draftWorkout.exercises.push({name:pName,sets:[{weight:20,reps:10}]});}renderTrainingModalBody();return}
  const trAddSet=e.target.closest('[data-tr-add-set]');if(trAddSet&&draftWorkout){syncDraftFromInputs();const idx=Number(trAddSet.dataset.trAddSet);const ex=draftWorkout.exercises[idx];if(ex){const last=ex.sets[ex.sets.length-1]||{weight:20,reps:10};ex.sets.push({weight:last.weight,reps:last.reps});renderTrainingModalBody();}return}
  const trDelSet=e.target.closest('[data-tr-del-set]');if(trDelSet&&draftWorkout){syncDraftFromInputs();const [ei,si]=trDelSet.dataset.trDelSet.split(':').map(Number);const ex=draftWorkout.exercises[ei];if(ex){if(ex.sets.length<=1){toast('最低1セット必要です');return}ex.sets.splice(si,1);renderTrainingModalBody();}return}
  const trDelEx=e.target.closest('[data-tr-del-ex]');if(trDelEx&&draftWorkout){syncDraftFromInputs();const ei=Number(trDelEx.dataset.trDelEx);if(draftWorkout.exercises.length<=1){toast('最低1種目必要です');return}draftWorkout.exercises.splice(ei,1);renderTrainingModalBody();return}
 });
 $('#calPrevMonth').onclick=()=>{
  if(calViewMonth===1){calViewYear--;calViewMonth=12}else{calViewMonth--}
  calSelectedDate=`${calViewYear}-${String(calViewMonth).padStart(2,'0')}-01`;
  renderCalendar();
 };
 $('#calNextMonth').onclick=()=>{
  if(calViewMonth===12){calViewYear++;calViewMonth=1}else{calViewMonth++}
  calSelectedDate=`${calViewYear}-${String(calViewMonth).padStart(2,'0')}-01`;
  renderCalendar();
 };
 $('#questFilters').addEventListener('click',e=>{const b=e.target.closest('[data-filter]');if(!b)return;currentFilter=b.dataset.filter;$$('.filter').forEach(x=>x.classList.toggle('active',x===b));renderQuestLists()});
 $('#addQuestBtn').onclick=()=>addQuestModal();
 $('#openTrainingFormBtn').onclick=()=>openTrainingSessionModal();
 $('#trGraphExerciseSelect').onchange=e=>{currentGraphExercise=e.target.value;renderTrainingGraph();};
 $('#settingsBtn').onclick=settingsModal;
 $('#openExplore').onclick=()=>showScreen('explore');
 $('#exportBtn').onclick=exportData;$('#importBtn').onclick=()=>$('#importFile').click();$('#importFile').onchange=e=>e.target.files[0]&&importData(e.target.files[0]);
 $('#modalBackdrop').addEventListener('click',e=>{if(e.target.id==='modalBackdrop')closeModal()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkAndTriggerNotifications()});
}

refreshPeriods();
cleanupStaleNotifLogs();
bind();
render();
checkAndTriggerNotifications();

setInterval(()=>{
 refreshPeriods();
 checkAndTriggerNotifications();
 renderHome();
 if($('#calendarScreen').classList.contains('active'))renderCalendar();
},15000);

state.activeTimer=null;
if(state.exploration){const ms=state.exploration.endsAt-Date.now();if(ms<=0)setTimeout(finishExplore,300);else setTimeout(showExploreTimer,700)}
if('serviceWorker'in navigator){
 window.addEventListener('load',()=>{
  navigator.serviceWorker.register('./sw.js').then(reg=>{
   if('periodicSync' in reg){
    reg.periodicSync.register('lls-schedule-check',{minInterval:15*60*1000}).catch(()=>{});
   }
  }).catch(()=>{});
  navigator.serviceWorker.addEventListener('message',e=>{
   if(e.data&&e.data.type==='RUN_SCHEDULE_CHECK')checkAndTriggerNotifications();
  });
 });
}
