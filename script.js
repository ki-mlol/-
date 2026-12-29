const $=id=>document.getElementById(id);
const say=t=>$('msg').textContent=t;
const esc=s=>s.replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const SB=10,BB=20,START=1000,PRE='friendpoker-';
let peer,hostConn,isHost=false,room='',myId=0,view=null,adminUnlocked=false;
/* ---------- แต้ม + โจ๊กเกอร์ ---------- */
const MAXJ=3;
// [ชิป,ตัวคูณ] ตามลำดับ HANDS
const BASE=[[5,1],[10,2],[20,2],[30,3],[30,4],[35,4],[40,4],[60,7],[100,8]];
const count=(five,f)=>five.filter(f).length;
const JOKERS={
  clown:{name:'ตัวตลก',desc:'ตัวคูณ +4',price:60,f:s=>s.mult+=4},
  red:{name:'แดงเดือด',desc:'ไพ่ ♥♦ ใบละ ตัวคูณ +3',price:80,f:(s,h)=>s.mult+=3*count(h.five,c=>c.s===1||c.s===2)},
  black:{name:'ดำสนิท',desc:'ไพ่ ♠♣ ใบละ ชิป +30',price:70,f:(s,h)=>s.chips+=30*count(h.five,c=>c.s===0||c.s===3)},
  face:{name:'หน้าคน',desc:'J Q K ใบละ ชิป +40',price:70,f:(s,h)=>s.chips+=40*count(h.five,c=>c.r>10&&c.r<14)},
  pair:{name:'คู่หู',desc:'มีคู่ขึ้นไป ตัวคูณ +8',price:90,f:(s,h)=>{if(h.cat>=1)s.mult+=8}},
  trash:{name:'ไพ่ขยะ',desc:'ได้แค่ไพ่สูง ตัวคูณ +20',price:50,f:(s,h)=>{if(h.cat===0)s.mult+=20}},
  run:{name:'เซียนเรียง',desc:'สเตรท/ฟลัช ตัวคูณ x3',price:120,f:(s,h)=>{if([4,5,8].includes(h.cat))s.mult*=3}},
  champ:{name:'แชมป์',desc:'ชนะกองกลาง ตัวคูณ x2',price:150,f:(s,h)=>{if(h.won)s.mult*=2}},
  bluff:{name:'นักบลัฟ',desc:'ชนะเพราะคนอื่นหมอบ แต้ม +300',price:80}
};
const rnd=n=>crypto.getRandomValues(new Uint32Array(1))[0]%n;
function rollShop(p){
  const pool=Object.keys(JOKERS).filter(k=>!p.jokers.includes(k));
  p.shop=[];while(p.shop.length<2&&pool.length)p.shop.push(pool.splice(rnd(pool.length),1)[0]);
}
function scoreHand(p,five,cat,won){
  const s={chips:BASE[cat][0]+five.reduce((t,c)=>t+(c.r===14?11:Math.min(c.r,10)),0),mult:BASE[cat][1]};
  // โจ๊กเกอร์ทำงานจากซ้ายไปขวา ลำดับที่ซื้อจึงมีผล
  for(const k of p.jokers)JOKERS[k].f?.(s,{five,cat,won});
  const pts=s.chips*s.mult;p.pts+=pts;p.last={cat,chips:s.chips,mult:s.mult,pts};
  return `${p.name}: ${HANDS[cat]} ${s.chips} × ${s.mult} = ${pts} แต้ม`;
}
function buy(p,k){
  const j=JOKERS[k];
  if(G.live||!p.shop.includes(k)||p.jokers.length>=MAXJ||p.chips<j.price)return;
  p.chips-=j.price;p.jokers.push(k);p.shop=p.shop.filter(x=>x!==k);
  G.log=p.name+' ซื้อ '+j.name;sync();
}
function sell(p,k){
  if(G.live||!p.jokers.includes(k))return;
  p.jokers=p.jokers.filter(x=>x!==k);p.chips+=JOKERS[k].price/2;sync();
}

// ข้อมูลเกม (มีเฉพาะที่เครื่องโฮสต์)
let G={players:[],board:[],deck:[],dealer:-1,turn:-1,cur:0,minR:BB,street:0,live:false,log:'รอผู้เล่น',res:[],adminReveal:false};
let nextId=1;
$('code').value=new URLSearchParams(location.search).get('room')||'';

function myName(){const n=$('name').value.trim();if(!n)say('ใส่ชื่อก่อน');return n}
function enter(){$('lobby').hidden=true;$('game').hidden=false;say('')}

function create(){
  const n=myName();if(!n)return;
  room=Array.from(crypto.getRandomValues(new Uint8Array(5)),x=>'abcdefghjkmnpqrstuvwxyz23456789'[x%31]).join('');
  say('กำลังสร้างห้อง...');
  peer=new Peer(PRE+room);
  peer.on('open',()=>{isHost=true;addPlayer(n,null);enter();$('adminAccess').hidden=false;sync()});
  peer.on('connection',c=>{
    c.on('data',d=>onHost(c,d));
    c.on('close',()=>drop(c));
  });
  peer.on('error',e=>say('เชื่อมต่อไม่ได้: '+e.type));
}
function join(){
  const n=myName();if(!n)return;
  room=$('code').value.trim().toLowerCase();if(!room)return say('ใส่รหัสห้อง');
  say('กำลังเข้าห้อง...');
  if(peer)peer.destroy();
  peer=new Peer();
  peer.on('open',()=>{
    hostConn=peer.connect(PRE+room,{reliable:true});
    hostConn.on('open',()=>hostConn.send({t:'join',name:n}));
    hostConn.on('data',d=>{
      if(d.t==='state'){view=d;myId=d.you;enter();render()}
      else say(d.text);
    });
    hostConn.on('close',()=>say('หลุดจากห้อง รีเฟรชแล้วเข้าใหม่ด้วยชื่อเดิม'));
  });
  peer.on('error',e=>say('เข้าห้องไม่ได้: '+e.type));
}

/* ---------- ฝั่งโฮสต์ ---------- */
function addPlayer(name,conn){
  const p={id:nextId++,name,conn,chips:START,cards:[],bet:0,total:0,folded:true,allin:false,acted:false,off:false,pts:0,jokers:[],shop:[]};
  rollShop(p);
  G.players.push(p);return p;
}
function onHost(c,d){
  const me=G.players.find(p=>p.conn===c);
  if(d.t==='join'&&!me){
    const name=String(d.name).slice(0,12);
    const old=G.players.find(p=>p.name===name);
    if(old&&old.off){old.conn=c;old.off=false}
    else if(old)return c.send({t:'err',text:'ชื่อซ้ำ ใช้ชื่ออื่น'});
    else if(G.players.length>=9)return c.send({t:'err',text:'ห้องเต็ม'});
    else addPlayer(name,c);
    sync();
  }else if(d.t==='act'&&me)act(me,d.a,d.amt);
  else if(d.t==='buy'&&me)buy(me,d.k);
  else if(d.t==='sell'&&me)sell(me,d.k);
}
function drop(c){
  const p=G.players.find(p=>p.conn===c);if(!p)return;
  p.off=true;
  if(G.live&&!p.folded&&!p.allin){
    const i=G.players.indexOf(p);p.folded=true;
    advance(i===G.turn?i:null);
  }else sync();
}
const nextIdx=(i,ok)=>{const n=G.players.length;for(let k=1;k<=n;k++){const j=(i+k)%n;if(ok(G.players[j]))return j}return -1};
const inPlay=p=>!p.folded&&!p.allin;
function put(p,x){x=Math.min(x,p.chips);p.chips-=x;p.bet+=x;p.total+=x;if(!p.chips)p.allin=true}

function startHand(dealerId){
  if(G.live)return;
  G.players=G.players.filter(p=>!p.off);
  const ok=p=>p.chips>0;
  if(G.players.filter(ok).length<2)return say('ต้องมีคนที่มีชิปอย่างน้อย 2 คน');
  for(const p of G.players)Object.assign(p,{cards:[],last:null,bet:0,total:0,folded:!ok(p),allin:false,acted:false});
  let d=G.players.findIndex(p=>p.id===dealerId&&ok(p));
  if(d<0)return say('เลือกเจ้ามือที่ยังมีชิป');
  G.dealer=d;
  G.deck=[];for(let s=0;s<4;s++)for(let r=2;r<=14;r++)G.deck.push({r,s});
  for(let i=51;i>0;i--){const j=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1);[G.deck[i],G.deck[j]]=[G.deck[j],G.deck[i]]}
  for(const p of G.players)if(!p.folded)p.cards=[G.deck.pop(),G.deck.pop()];
  const two=G.players.filter(ok).length===2;
  const sb=two?d:nextIdx(d,p=>!p.folded), bb=nextIdx(sb,p=>!p.folded);
  put(G.players[sb],SB);put(G.players[bb],BB);
  Object.assign(G,{board:[],cur:BB,minR:BB,street:0,res:[],live:true,log:'เริ่มตาใหม่ เจ้ามือ: '+G.players[d].name});
  say('');
  advance(bb);
}
function act(p,a,amt){
  const i=G.players.indexOf(p);
  if(!G.live||i!==G.turn)return;
  const need=G.cur-p.bet;
  if(a==='fold'){p.folded=true;G.log=p.name+' หมอบ'}
  else if(a==='call'){put(p,need);G.log=p.name+(need?' คอล':' เช็ก')}
  else if(a==='raise'){
    const max=p.bet+p.chips;
    let to=Math.floor(Number(amt))||0;
    to=Math.min(Math.max(to,G.cur+G.minR),max);
    if(p.acted||to<=G.cur)return;
    const up=to-G.cur;
    if(up>=G.minR){G.minR=up;G.players.forEach(q=>q.acted=false)}
    G.cur=to;put(p,to-p.bet);G.log=p.name+' เรซเป็น '+to;
  }else return;
  p.acted=true;
  advance(i);
}
// from = ตำแหน่งคนที่เพิ่งเล่น, null = ยังเป็นตาคนเดิม
function advance(from){
  const alive=G.players.filter(p=>!p.folded);
  if(alive.length===1){
    const pot=G.players.reduce((s,p)=>s+p.total,0);
    alive[0].chips+=pot;
    G.res=[];
    if(alive[0].jokers.includes('bluff')){alive[0].pts+=300;G.res=[alive[0].name+': นักบลัฟ +300 แต้ม']}G.log=alive[0].name+' ชนะ '+pot+' (คนอื่นหมอบหมด)';
    return end(false);
  }
  const can=G.players.filter(inPlay);
  const done=can.every(p=>p.acted&&p.bet===G.cur)||(can.length<2&&can.every(p=>p.bet>=G.cur));
  if(!done){
    if(from!==null)G.turn=nextIdx(from,p=>inPlay(p)&&(!p.acted||p.bet<G.cur));
    return sync();
  }
  if(G.street===3)return showdown();
  G.street++;
  for(let k=G.street===1?3:1;k>0;k--)G.board.push(G.deck.pop());
  G.players.forEach(p=>{p.bet=0;p.acted=false});
  G.cur=0;G.minR=BB;
  G.turn=nextIdx(G.dealer,inPlay);
  if(G.players.filter(inPlay).length<2)return advance(null);
  sync();
}
function score5(c){
  const n={};c.forEach(x=>n[x.r]=(n[x.r]||0)+1);
  let r=Object.keys(n).map(Number).sort((a,b)=>n[b]-n[a]||b-a);
  const flush=c.every(x=>x.s===c[0].s);
  let straight=r.length===5&&r[0]-r[4]===4;
  if(r.join()==='14,5,4,3,2'){straight=true;r=[5,4,3,2,1]}
  const a=n[r[0]]||1,b=n[r[1]];
  const cat=straight&&flush?8:a===4?7:a===3&&b===2?6:flush?5:straight?4:a===3?3:a===2&&b===2?2:a===2?1:0;
  let v=cat;for(let i=0;i<5;i++)v=v*15+(r[i]||0);
  return v;
}
function best(cards){
  let top={v:-1};
  for(let i=0;i<7;i++)for(let j=i+1;j<7;j++){
    const five=cards.filter((_,k)=>k!==i&&k!==j),v=score5(five);
    if(v>top.v)top={v,five};
  }
  return top;
}
const HANDS=['ไพ่สูง','หนึ่งคู่','สองคู่','ตอง','สเตรท','ฟลัช','ฟูลเฮาส์','โฟร์การ์ด','สเตรทฟลัช'];
function showdown(){
  const alive=G.players.filter(p=>!p.folded);
  alive.forEach(p=>{const b=best([...p.cards,...G.board]);p.score=b.v;p.five=b.five});
  const levels=[...new Set(alive.map(p=>p.total))].sort((a,b)=>a-b);
  let prev=0;const won={};
  levels.forEach((L,n)=>{
    const top=n===levels.length-1?Infinity:L;
    const pot=G.players.reduce((s,p)=>s+Math.max(0,Math.min(p.total,top)-prev),0);
    const el=alive.filter(p=>p.total>=L);
    const max=Math.max(...el.map(p=>p.score));
    const w=el.filter(p=>p.score===max);
    w.forEach((p,k)=>{const g=Math.floor(pot/w.length)+(k<pot%w.length?1:0);p.chips+=g;won[p.id]=(won[p.id]||0)+g});
    prev=L;
  });
  G.log=alive.filter(p=>won[p.id]).map(p=>p.name+' ได้ '+won[p.id]+' ('+HANDS[Math.floor(p.score/15**5)]+')').join(', ');
  G.res=alive.map(p=>scoreHand(p,p.five,Math.floor(p.score/15**5),!!won[p.id]));
  end(true);
}
function end(show){G.live=false;G.turn=-1;G.show=show;G.players.forEach(rollShop);sync()}
function refill(){G.players.forEach(p=>{if(!p.chips)p.chips=START});sync()}

function stateFor(me){
  return {t:'state',you:me.id,board:G.board,live:G.live,log:G.log,cur:G.cur,minR:G.minR,adminReveal:G.adminReveal,
    res:G.res,shop:me.shop,
    pot:G.players.reduce((s,p)=>s+p.total,0),
    dealer:G.players[G.dealer]?.id,turn:G.players[G.turn]?.id,
    players:G.players.map(p=>({id:p.id,name:p.name,chips:p.chips,bet:p.bet,folded:p.folded,allin:p.allin,acted:p.acted,off:p.off,pts:p.pts,last:p.last,jokers:p.jokers,
      cards:p===me||(!G.live&&G.show&&!p.folded)||(me.conn===null&&G.adminReveal)?p.cards:p.cards.map(()=>null)}))};
}
function sync(){
  for(const p of G.players)if(p.conn&&!p.off)p.conn.send(stateFor(p));
  view=stateFor(G.players.find(p=>!p.conn));myId=view.you;render();
}

/* ---------- Admin tools: host-only, visible debug mode ---------- */
function toggleAdminLogin(){
  if(!isHost)return;
  $('adminLogin').hidden=!$('adminLogin').hidden;
}
function adminLogin(){
  if(!isHost)return;
  if($('adminCode').value!=='kim25512408'){
    $('adminStatus').textContent='รหัสไม่ถูกต้อง';
    return;
  }
  adminUnlocked=true;
  $('adminLogin').hidden=true;
  $('adminPanel').hidden=false;
  $('adminCode').value='';
  adminRefreshPlayers();
  $('adminStatus').textContent='เข้าสู่ระบบ Admin แล้ว';
}
function adminLogout(){
  adminUnlocked=false;
  $('adminPanel').hidden=true;
  $('adminLogin').hidden=true;
}
function adminRefreshPlayers(){
  if(!adminUnlocked)return;
  const sel=$('adminPlayer'),old=sel.value;
  sel.innerHTML=G.players.map(p=>`<option value="${p.id}">${esc(p.name)} (#${p.id})</option>`).join('');
  if(G.players.some(p=>String(p.id)===old))sel.value=old;
  $('adminReveal').checked=!!G.adminReveal;
}
function adminTarget(){
  return G.players.find(p=>p.id===Number($('adminPlayer').value));
}
function adminSetReveal(enabled){
  if(!isHost||!adminUnlocked)return;
  G.adminReveal=!!enabled;
  G.log=G.adminReveal?'เปิดโหมดตรวจสอบไพ่โดย Admin':'ปิดโหมดตรวจสอบไพ่โดย Admin';
  sync();
}
function adminRename(){
  if(!isHost||!adminUnlocked)return;
  const p=adminTarget(),name=$('adminName').value.trim().slice(0,12);
  if(!p||!name)return $('adminStatus').textContent='เลือกผู้เล่นและใส่ชื่อใหม่ก่อน';
  p.name=name;
  G.log='Admin เปลี่ยนชื่อผู้เล่นเป็น '+name;
  $('adminName').value='';
  $('adminStatus').textContent='เปลี่ยนชื่อแล้ว';
  sync();
}
function adminSetChips(){
  if(!isHost||!adminUnlocked)return;
  const p=adminTarget(),value=Number($('adminChips').value);
  if(!p||!Number.isSafeInteger(value)||value<0)return $('adminStatus').textContent='กรอกจำนวนชิปตั้งแต่ 0 ขึ้นไป';
  p.chips=value;
  p.allin=G.live&&value===0;
  G.log='Admin ปรับจำนวนชิปของ '+p.name;
  $('adminChips').value='';
  $('adminStatus').textContent='ปรับชิปแล้ว';
  sync();
}

/* ---------- หน้าจอ ---------- */
const card=c=>{
  if(!c)return '<span class="card back"></span>';
  const r=({11:'J',12:'Q',13:'K',14:'A'})[c.r]||c.r,u='♠♥♦♣'[c.s];
  return `<span class="card ${c.s===1||c.s===2?'red':''}"><i>${r}<br>${u}</i><em>${u}</em></span>`;
};
function send(a){
  const amt=$('amt')?.value;
  if(isHost)act(G.players.find(p=>!p.conn),a,amt);else hostConn.send({t:'act',a,amt});
}
function shopAct(t,k){
  const me=G.players.find(p=>!p.conn);
  if(isHost)(t==='buy'?buy:sell)(me,k);else hostConn.send({t,k});
}
const joker=(k,extra='')=>`<span class="joker"><b>${JOKERS[k].name}</b><small>${JOKERS[k].desc}</small>${extra}</span>`;
function renderShop(v,me){
  if(v.live){$('shop').innerHTML='';return}
  const full=me.jokers.length>=MAXJ;
  $('shop').innerHTML='<h3>ร้านโจ๊กเกอร์</h3>'+v.shop.map(k=>joker(k,`<button ${full||me.chips<JOKERS[k].price?'disabled':''} onclick="shopAct('buy','${k}')">ซื้อ $${JOKERS[k].price}</button>`)).join('');
}
function copy(){
  const url=location.origin+location.pathname+'?room='+room;
  navigator.clipboard.writeText(url).then(()=>say('คัดลอกลิงก์แล้ว'),()=>say(url));
}
function render(){
  const v=view,me=v.players.find(p=>p.id===myId);
  const l=me.last;
  $('info').innerHTML=`<div class="box title">ห้อง ${esc(room)}</div>
    <div class="box"><small>กองกลาง</small><div class="big gold">${v.pot}</div></div>
    <div class="box"><small>แต้มสะสม</small><div class="big">${me.pts}</div></div>
    <div class="box"><div>${l?HANDS[l.cat]+' +'+l.pts:'รอเปิดไพ่'}</div><div class="score"><b class="chips">${l?l.chips:0}</b><span>×</span><b class="mult">${l?l.mult:0}</b></div></div>
    <div class="box money">$${me.chips}</div>
    <button class="copy" onclick="copy()">คัดลอกลิงก์เชิญ</button>`;
  $('log').textContent=(v.adminReveal?'⚠ โหมดตรวจสอบไพ่เปิดอยู่ · ':'')+v.log;
  if(isHost&&adminUnlocked)adminRefreshPlayers();
  $('jokers').innerHTML=Array.from({length:MAXJ},(_,i)=>me.jokers[i]?joker(me.jokers[i],v.live?'':`<button onclick="shopAct('sell','${me.jokers[i]}')">ขาย $${JOKERS[me.jokers[i]].price/2}</button>`):'<span class="slot"></span>').join('');
  $('hand').innerHTML=me.cards.map(card).join('');
  $('res').innerHTML=v.res.map(t=>`<div>${esc(t)}</div>`).join('');
  renderShop(v,me);
  $('board').innerHTML=v.board.map(card).join('');
  $('seats').innerHTML=v.players.filter(p=>p.id!==myId).map(p=>`<div class="seat ${p.id===v.turn?'turn':''} ${p.folded&&v.live||p.off?'out':''}">
    <b>${esc(p.name)}</b>${p.id===myId?' (คุณ)':''}${p.id===v.dealer?' 🅓 เจ้ามือ':''} | ชิป ${p.chips} | แต้ม ${p.pts}${p.bet?' | ลง '+p.bet:''}${p.allin?' | ออลอิน':''}${p.off?' | หลุด':''}<br>${p.cards.map(card).join('')}<div>${p.jokers.map(k=>`<span class="tag" title="${JOKERS[k].desc}">${JOKERS[k].name}</span>`).join('')}</div></div>`).join('');
  let h='';
  if(v.live&&v.turn===myId){
    const need=Math.min(v.cur-me.bet,me.chips),max=me.bet+me.chips,min=Math.min(v.cur+v.minR,max);
    h=`<button onclick="send('fold')">หมอบ</button><button onclick="send('call')">${need?'คอล '+need:'เช็ก'}</button>`;
    if(!me.acted&&max>v.cur)h+=`<input id="amt" type="number" value="${min}" min="${min}" max="${max}"><button onclick="send('raise')">เรซเป็น</button><button onclick="$('amt').value=${max};send('raise')">ออลอิน</button>`;
  }else if(!v.live&&isHost){
    const ok=v.players.filter(p=>p.chips&&!p.off);
    const i=v.players.findIndex(p=>p.id===v.dealer);
    const nxt=ok.find(p=>v.players.indexOf(p)>i)||ok[0];
    h=`เจ้ามือ <select id="dl">${ok.map(p=>`<option value="${p.id}" ${p===nxt?'selected':''}>${esc(p.name)}</option>`).join('')}</select><button onclick="startHand(+$('dl').value)">แจกไพ่</button>`;
    if(v.players.some(p=>!p.chips))h+='<button onclick="refill()">เติมชิปคนที่หมด</button>';
  }else h=v.live?'รอเพื่อนเล่น...':'รอโฮสต์แจกไพ่...';
  $('ctrl').innerHTML=h;
}

/* ---------- เพลง (ได้ยินเฉพาะเครื่องตัวเอง) ---------- */
const ytId=u=>(u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/))([\w-]{11})/)||[])[1];
function playAudio(src){
  const a=$('audio');$('yt').innerHTML='';a.hidden=false;a.src=src;
  a.play().catch(()=>say('เล่นไม่ได้ ตรวจว่าเป็นลิงก์ไฟล์เพลงโดยตรง'));
}
function playSong(){
  const u=$('song').value.trim();if(!u)return say('ใส่ลิงก์เพลงก่อน');
  const sp=u.match(/open\.spotify\.com\/(?:intl-\w+\/)?(?:embed\/)?(track|album|playlist|episode)\/(\w+)/);
  if(sp){
    $('audio').pause();$('audio').hidden=true;
    $('yt').innerHTML=`<iframe class="sp" src="https://open.spotify.com/embed/${sp[1]}/${sp[2]}" allow="autoplay; encrypted-media" title="Spotify"></iframe>`;
    return;
  }
  const id=ytId(u);
  if(!id)return playAudio(u);
  $('audio').pause();$('audio').hidden=true;
  // ใช้ตัวเล่นทางการของ YouTube (อาจมีโฆษณา)
  $('yt').innerHTML=`<iframe src="https://www.youtube.com/embed/${id}?autoplay=1" allow="autoplay; encrypted-media" title="YouTube"></iframe>`;
}
function playFile(f){if(f)playAudio(URL.createObjectURL(f))}

// รวมลิงก์เพลงของวง: เพิ่มบรรทัดในรายการนี้ได้เลย
const tracks=[
  // {title:'ชื่อเพลง',url:'https://open.spotify.com/track/รหัสเพลง'},
];
for(const t of tracks){
  const b=document.createElement('button');b.textContent=t.title;
  b.onclick=()=>{$('song').value=t.url;playSong()};
  $('list').appendChild(b);
}
