// Servidor do Cumulim: presença dos jogadores no lobby, chat, aparência e emotes.
// Tudo fica na memória (nada é gravado). Rode com: npm start
const http=require('http');
const {WebSocketServer}=require('ws');
const {hasBad}=require('../filter');

const PORT=process.env.PORT||8080;
const MAX_ROOM=+process.env.MAX_ROOM||30;
const MAX_PER_IP=+process.env.MAX_PER_IP||6;
const ORIGINS=(process.env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean);

const EQ_KEYS=['skin','hair','hairStyle','face','shirt','pants','topStyle','outer','outerColor','bottom','hat','wings','pack','walkAnim','jumpAnim','flyAnim','blush','ghost','carModel','carColor'];
const cleanName=s=>{const n=String(s||'').replace(/[^\p{L}\p{N} _.-]/gu,'').trim().slice(0,14);return (!n||hasBad(n))?'Jogador':n;};
const cleanEq=o=>{const r={};if(o&&typeof o==='object')for(const k of EQ_KEYS){const v=o[k];if(typeof v==='string'&&v.length<=20&&/^[\w#-]*$/.test(v))r[k]=v;}return r;};
const num=(v,lim)=>{v=+v;return Number.isFinite(v)?Math.max(-lim,Math.min(lim,v)):0;};

const server=http.createServer((req,res)=>{
  res.writeHead(200,{'content-type':'text/plain; charset=utf-8','access-control-allow-origin':'*'});
  res.end('Cumulim server ok · '+online()+' online');
});
const wss=new WebSocketServer({server,maxPayload:16*1024});
let nextId=1;const rooms=[];const ipCount=new Map();
const online=()=>rooms.reduce((n,r)=>n+r.size,0);
function pickRoom(){let r=rooms.find(x=>x.size<MAX_ROOM);if(!r){r=new Map();rooms.push(r);}return r;}
function send(ws,o){if(ws.readyState===1)ws.send(JSON.stringify(o));}
function bcast(room,o,except){const m=JSON.stringify(o);for(const p of room.values())if(p.ws!==except&&p.ws.readyState===1)p.ws.send(m);}
const pub=p=>({id:p.id,name:p.name,eq:p.eq,x:p.x,y:p.y,z:p.z,r:p.r,f:p.f,a:p.a,c:p.c,sw:p.sw,mu:p.mu,rd:p.rd,rs:p.rs,car:p.car});
const GATE_MAX={paint:5,fight:2,cook:5,race:5};
const QUEUE_WAIT=8;
function finishGrp(room,gid){
  const g=room.grps&&room.grps[gid];if(!g)return;clearTimeout(g.tm);delete room.grps[gid];
  const arr=[...g.res.entries()].sort((a,b)=>b[1]-a[1]);
  arr.forEach(([id],i)=>{const p=room.get(id);if(p&&p.ws.readyState===1)send(p.ws,{t:'rank',pos:i+1,n:arr.length});});
  g.ids.forEach(id=>{const p=room.get(id);if(p&&p.gid===gid)p.gid='';});
}
const GATE_ANG={paint:-48,fight:-16,cook:16,race:48};
const GATE_POS={};for(const k in GATE_ANG){const a=GATE_ANG[k]*Math.PI/180;GATE_POS[k]={x:Math.sin(a)*14,z:2-Math.cos(a)*14+2};}
const inGate=(p,gate)=>p.a==='lobby'&&!p.c&&!p.f&&Math.abs(p.y)<2.2&&Math.hypot(p.x-GATE_POS[gate].x,p.z-GATE_POS[gate].z)<3;

wss.on('connection',(ws,req)=>{
  const origin=req.headers.origin||'';
  if(ORIGINS.length&&!ORIGINS.includes(origin)){ws.close(1008,'origem nao permitida');return;}
  const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();
  const n=(ipCount.get(ip)||0)+1;if(n>MAX_PER_IP){ws.close(1008,'muitas conexoes');return;}ipCount.set(ip,n);
  let me=null,room=null,lastPos=0,lastChat=0;ws.isAlive=true;
  ws.on('pong',()=>{ws.isAlive=true;});
  let cnt=0;const cntT=setInterval(()=>{cnt=0;},1000);
  ws.on('message',buf=>{
    if(++cnt>220)return;
    let m;try{m=JSON.parse(buf);}catch(e){return;}
    if(!m||typeof m.t!=='string')return;
    const now=Date.now();
    if(m.t==='hello'&&!me){
      room=pickRoom();
      me={id:nextId++,ws,name:cleanName(m.name),eq:cleanEq(m.eq),x:0,y:0,z:8,r:0,f:0,a:'lobby',c:0,sw:0,mu:'',rd:0,rs:0,car:null,g:'',lockT:0,reqs:new Set(),mid:'',gid:'',cv:num(m.cv,1000)|0};
      room.set(me.id,me);
      send(ws,{t:'welcome',v:8,id:me.id,online:online(),players:[...room.values()].filter(p=>p!==me).map(pub)});
      bcast(room,{t:'join',p:pub(me)},ws);
      bcast(room,{t:'sys',m:me.name+' entrou no Cumulim'},ws);
      return;
    }
    if(!me)return;
    if(m.t==='pos'){
      if(now-lastPos<40)return;lastPos=now;
      me.x=num(m.x,3000);me.y=num(m.y,3000);me.z=num(m.z,3000);me.r=num(m.r,10);me.f=m.f?1:0;me.c=m.c?1:0;
      me.a=(m.a==='lobby'||m.a==='house'||m.a==='creative')?m.a:'lobby';
      me.sw=m.sw?1:0;me.g=GATE_MAX[m.g]?m.g:'';me.u=m.u?1:0;
      me.mu=String(m.mu||'').replace(/[^\p{L}\p{N} ._♪()-]/gu,'').slice(0,22);
      me.rd=Number.isInteger(m.rd)&&m.rd>0?m.rd:0;me.rs=me.rd?Math.max(0,Math.min(3,m.rs|0)):0;
      bcast(room,{t:'pos',id:me.id,x:me.x,y:me.y,z:me.z,r:me.r,f:me.f,c:me.c,a:me.a,sw:me.sw,mu:me.mu,rd:me.rd,rs:me.rs},ws);
    }else if(m.t==='car'){
      if(m.off){if(me.car)me.car.parked=1;bcast(room,{t:'car',id:me.id,off:1},ws);return;}
      const mk=/^[\w-]{1,12}$/.test(String(m.m))?String(m.m):'hatch',kk=/^#[0-9a-fA-F]{3,8}$/.test(String(m.k))?String(m.k):'#ff7eb6';
      me.car={m:mk,k:kk,x:num(m.x,3000),y:num(m.y,3000),z:num(m.z,3000),ya:num(m.ya,10),pi:num(m.pi,3),ro:num(m.ro,3)};
      bcast(room,Object.assign({t:'car',id:me.id},me.car),ws);
    }else if(m.t==='fx'){
      if(!me.mid)return;
      const o={t:'fx',s:m.s,x:num(m.x,50),ph:String(m.ph||'').slice(0,8),ty:m.ty==='slow'?'slow':'fast',dg:num(m.dg,2),bl:m.bl?1:0,hp:num(m.hp,100),ko:m.ko?1:0,hit:m.hit?{r:String(m.hit.r||'').slice(0,6),ty:m.hit.ty==='slow'?'slow':'fast'}:undefined};
      for(const p of room.values())if(p!==me&&p.mid===me.mid&&p.ws.readyState===1)send(p.ws,o);
    }else if(m.t==='res'){
      const g=me.gid&&room.grps&&room.grps[me.gid];if(!g||g.res.has(me.id))return;
      g.res.set(me.id,num(m.sc,1e7));
      if(!g.tm){const gid=me.gid,rm=room;g.tm=setTimeout(()=>finishGrp(rm,gid),20000);}
      if(g.res.size>=g.ids.size)finishGrp(room,me.gid);
    }else if(m.t==='fend'){
      me.mid='';
    }else if(m.t==='mreq'){
      const to=room.get(+m.to);if(!to||to===me)return;to.reqs.add(me.id);send(to.ws,{t:'mreq',from:me.id});
    }else if(m.t==='mchunk'){
      const to=room.get(+m.to);if(!to||!me.reqs.has(to.id))return;
      const n=m.n|0,i=m.i|0,d=String(m.d||'');if(n<1||n>800||i<0||i>=n||d.length>8200)return;
      send(to.ws,{t:'mchunk',from:me.id,i:i,n:n,mt:String(m.mt||'audio/mpeg').slice(0,30),d:d});
    }else if(m.t==='chat'){
      if(now-lastChat<800){send(ws,{t:'sys',m:'Calma! Espere um instante antes de mandar outra mensagem.'});return;}
      const text=String(m.m||'').replace(/\s+/g,' ').trim().slice(0,120);if(!text)return;lastChat=now;
      if(hasBad(text)){send(ws,{t:'warn'});return;}
      bcast(room,{t:'chat',id:me.id,name:me.name,m:text},ws);
    }else if(m.t==='eq'){
      me.eq=cleanEq(m.eq);if(m.name)me.name=cleanName(m.name);
      bcast(room,{t:'eq',id:me.id,eq:me.eq,name:me.name},ws);
    }else if(m.t==='emote'){
      bcast(room,{t:'emote',id:me.id,e:String(m.id||'').slice(0,16)},ws);
    }
  });
  ws.on('close',()=>{
    clearInterval(cntT);
    const c=(ipCount.get(ip)||1)-1;if(c<=0)ipCount.delete(ip);else ipCount.set(ip,c);
    if(me&&room){if(me.gid&&room.grps&&room.grps[me.gid]){const g=room.grps[me.gid],gid=me.gid;g.ids.delete(me.id);g.res.delete(me.id);if(g.ids.size===0){clearTimeout(g.tm);delete room.grps[gid];}else if(g.res.size>=g.ids.size)finishGrp(room,gid);}room.delete(me.id);for(const o of room.values())o.reqs.delete(me.id);bcast(room,{t:'leave',id:me.id});}
  });
  ws.on('error',()=>{});
});
// fila dos portais: o servidor conta quem está em cada círculo e começa o jogo para todos juntos
setInterval(()=>{
  const now=Date.now();
  for(const room of rooms){
    room.qs=room.qs||{};
    for(const gate of Object.keys(GATE_MAX)){
      const q=room.qs[gate]||(room.qs[gate]={cd:-1,n:0,last:''});
      for(const p of room.values())if(p.outG&&p.g!==p.outG&&!inGate(p,p.outG))p.outG='';
      const mem=[...room.values()].filter(p=>!p.u&&p.outG!==gate&&(p.g===gate||inGate(p,gate))&&p.a==='lobby'&&p.lockT<now&&p.ws.readyState===1);
      const n=mem.length;
      if(n===0){if(q.cd>=0||q.n){q.cd=-1;q.n=0;q.last='';bcast(room,{t:'queue',g:gate,n:0,cd:-1});}continue;}
      if(q.cd<0)q.cd=n>=GATE_MAX[gate]?0:QUEUE_WAIT;else if(n>=GATE_MAX[gate])q.cd=Math.min(q.cd,0);
      q.cd-=.25;q.n=n;
      if(q.cd<=0){
        const mid=gate+'-'+now;
        mem.forEach((p,i)=>{p.lockT=now+4000;p.g='';p.mid='';p.outG=gate;
          const o0=gate==='fight'?mem[i^1]:null,o=(o0&&p.cv>=7&&o0.cv>=7)?o0:null;
          if(o){p.mid=mid+'-'+(i>>1);send(p.ws,{t:'start',g:gate,n:2,opp:{name:o.name,eq:o.eq}});}
          else send(p.ws,{t:'start',g:gate,n:gate==='fight'?1:n,old:o0&&!o?1:0,rk:(gate!=='fight'&&gate!=='build'&&n>=2)?1:0});});
        if(gate!=='fight'&&n>=2){room.grps=room.grps||{};const gid=gate+'-'+now;room.grps[gid]={ids:new Set(mem.map(p=>p.id)),res:new Map(),tm:null};mem.forEach(p=>{p.gid=gid;});}
        q.cd=-1;q.n=0;q.last='';bcast(room,{t:'queue',g:gate,n:0,cd:-1});
      }else{const key=n+'|'+Math.ceil(q.cd);if(key!==q.last){q.last=key;bcast(room,{t:'queue',g:gate,n:n,cd:Math.ceil(q.cd)});}}
    }
  }
},250);
setInterval(()=>{for(const ws of wss.clients){if(!ws.isAlive){ws.terminate();continue;}ws.isAlive=false;ws.ping();}},25000);
server.listen(PORT,()=>console.log('Cumulim ouvindo na porta '+PORT));
