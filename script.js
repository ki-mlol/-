const $=id=>document.getElementById(id);
const say=t=>$('msg').textContent=t;
const esc=s=>s.replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const SB=10,BB=20,START=1000,PRE='friendpoker-';
let peer,hostConn,isHost=false,room='',myId=0,view=null;
// ข้อมูลเกม (มีเฉพาะที่เครื่องโฮสต์)
let G={players:[],board:[],deck:[],dealer:-1,turn:-1,cur:0,minR:BB,street:0,live:false,log:'รอผู้เล่น'};
let nextId=1;
$('code').value=new URLSearchParams(location.search).get('room')||'';

function myName(){const n=$('name').value.trim();if(!n)say('ใส่ชื่อก่อน');return n}
function enter(){$('lobby').hidden=true;$('game').hidden=false;say('')}

function create(){
  const n=myName();if(!n)return;
  room=Array.from(crypto.getRandomValues(new Uint8Array(5)),x=>'abcdefghjkmnpqrstuvwxyz23456789'[x%31]).join('');
  say('กำลังสร้างห้อง...');
  peer=new Peer(PRE+room);
  peer.on('open',()=>{isHost=true;addPlayer(n,null);enter();sync()});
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
  const p={id:nextId++,name,conn,chips:START,cards:[],bet:0,total:0,folded:true,allin:false,acted:false,off:false};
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
  for(const p of G.players)Object.assign(p,{cards:[],bet:0,total:0,folded:!ok(p),allin:false,acted:false});
  let d=G.players.findIndex(p=>p.id===dealerId&&ok(p));
  if(d<0)return say('เลือกเจ้ามือที่ยังมีชิป');
  G.dealer=d;
  G.deck=[];for(let s=0;s<4;s++)for(let r=2;r<=14;r++)G.deck.push({r,s});
  for(let i=51;i>0;i--){const j=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1);[G.deck[i],G.deck[j]]=[G.deck[j],G.deck[i]]}
  for(const p of G.players)if(!p.folded)p.cards=[G.deck.pop(),G.deck.pop()];
  const two=G.players.filter(ok).length===2;
  const sb=two?d:nextIdx(d,p=>!p.folded), bb=nextIdx(sb,p=>!p.folded);
  put(G.players[sb],SB);put(G.players[bb],BB);
  Object.assign(G,{board:[],cur:BB,minR:BB,street:0,live:true,log:'เริ่มตาใหม่ เจ้ามือ: '+G.players[d].name});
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
    alive[0].chips+=pot;G.log=alive[0].name+' ชนะ '+pot+' (คนอื่นหมอบหมด)';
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
  let top=0;
  for(let i=0;i<7;i++)for(let j=i+1;j<7;j++)top=Math.max(top,score5(cards.filter((_,k)=>k!==i&&k!==j)));
  return top;
}
const HANDS=['ไพ่สูง','หนึ่งคู่','สองคู่','ตอง','สเตรท','ฟลัช','ฟูลเฮาส์','โฟร์การ์ด','สเตรทฟลัช'];
function showdown(){
  const alive=G.players.filter(p=>!p.folded);
  alive.forEach(p=>p.score=best([...p.cards,...G.board]));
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
  end(true);
}
function end(show){G.live=false;G.turn=-1;G.show=show;sync()}
function refill(){G.players.forEach(p=>{if(!p.chips)p.chips=START});sync()}

function stateFor(me){
  return {t:'state',you:me.id,board:G.board,live:G.live,log:G.log,cur:G.cur,minR:G.minR,
    pot:G.players.reduce((s,p)=>s+p.total,0),
    dealer:G.players[G.dealer]?.id,turn:G.players[G.turn]?.id,
    players:G.players.map(p=>({id:p.id,name:p.name,chips:p.chips,bet:p.bet,folded:p.folded,allin:p.allin,acted:p.acted,off:p.off,
      cards:p===me||(!G.live&&G.show&&!p.folded)?p.cards:p.cards.map(()=>null)}))};
}
function sync(){
  for(const p of G.players)if(p.conn&&!p.off)p.conn.send(stateFor(p));
  view=stateFor(G.players.find(p=>!p.conn));myId=view.you;render();
}

/* ---------- หน้าจอ ---------- */
const card=c=>c?`<span class="card ${c.s===1||c.s===2?'red':''}">${({11:'J',12:'Q',13:'K',14:'A'})[c.r]||c.r}<br>${'♠♥♦♣'[c.s]}</span>`:'<span class="card back"></span>';
function send(a){
  const amt=$('amt')?.value;
  if(isHost)act(G.players.find(p=>!p.conn),a,amt);else hostConn.send({t:'act',a,amt});
}
function copy(){
  const url=location.origin+location.pathname+'?room='+room;
  navigator.clipboard.writeText(url).then(()=>say('คัดลอกลิงก์แล้ว'),()=>say(url));
}
function seat(p,v,mine){
  return `<div class="seat ${mine?'big':''} ${p.id===v.turn?'turn':''} ${p.folded&&v.live||p.off?'out':''}"><b>${esc(p.name)}</b>${p.id===v.dealer?' 👑':''}<br>🪙 ${p.chips}${p.bet?' · ลง '+p.bet:''}${p.allin?' 🔥ออลอิน':''}${p.off?' 📴':''}<br>${p.cards.map(card).join('')}</div>`;
}
function render(){
  const v=view,me=v.players.find(p=>p.id===myId);
  $('info').innerHTML=`ห้อง <b>${esc(room)}</b> <button onclick="copy()">📨 ชวนเพื่อน</button>`;
  $('seats').innerHTML=v.players.filter(p=>p.id!==myId).map(p=>seat(p,v)).join('');
  $('board').innerHTML=`<div class="pot">🪙 กองกลาง ${v.pot}</div><div class="big">${[0,1,2,3,4].map(i=>v.board[i]?card(v.board[i]):'<span class="card empty"></span>').join('')}</div><div>${esc(v.log)}</div>`;
  $('me').innerHTML=seat(me,v,true);
  let h='';
  if(v.live&&v.turn===myId){
    const need=Math.min(v.cur-me.bet,me.chips),max=me.bet+me.chips,min=Math.min(v.cur+v.minR,max);
    h=`<div>⭐ ตาคุณแล้ว!</div><button class="fold" onclick="send('fold')">หมอบ</button><button class="call" onclick="send('call')">${need?'คอล '+need:'เช็ก'}</button>`;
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
