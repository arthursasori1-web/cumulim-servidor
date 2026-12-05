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
const wss=new WebSocketServer({server,maxPayload:8*1024});
let nextId=1;const rooms=[];const ipCount=new Map();
const online=()=>rooms.reduce((n,r)=>n+r.size,0);
function pickRoom(){let r=rooms.find(x=>x.size<MAX_ROOM);if(!r){r=new Map();rooms.push(r);}return r;}
function send(ws,o){if(ws.readyState===1)ws.send(JSON.stringify(o));}
function bcast(room,o,except){const m=JSON.stringify(o);for(const p of room.values())if(p.ws!==except&&p.ws.readyState===1)p.ws.send(m);}
const pub=p=>({id:p.id,name:p.name,eq:p.eq,x:p.x,y:p.y,z:p.z,r:p.r,f:p.f,a:p.a,c:p.c});

wss.on('connection',(ws,req)=>{
  const origin=req.headers.origin||'';
  if(ORIGINS.length&&!ORIGINS.includes(origin)){ws.close(1008,'origem nao permitida');return;}
  const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();
  const n=(ipCount.get(ip)||0)+1;if(n>MAX_PER_IP){ws.close(1008,'muitas conexoes');return;}ipCount.set(ip,n);
  let me=null,room=null,lastPos=0,lastChat=0;ws.isAlive=true;
  ws.on('pong',()=>{ws.isAlive=true;});
  ws.on('message',buf=>{
    let m;try{m=JSON.parse(buf);}catch(e){return;}
    if(!m||typeof m.t!=='string')return;
    const now=Date.now();
    if(m.t==='hello'&&!me){
      room=pickRoom();
      me={id:nextId++,ws,name:cleanName(m.name),eq:cleanEq(m.eq),x:0,y:0,z:8,r:0,f:0,a:'lobby',c:0};
      room.set(me.id,me);
      send(ws,{t:'welcome',id:me.id,online:online(),players:[...room.values()].filter(p=>p!==me).map(pub)});
      bcast(room,{t:'join',p:pub(me)},ws);
      bcast(room,{t:'sys',m:me.name+' entrou no Cumulim'},ws);
      return;
    }
    if(!me)return;
    if(m.t==='pos'){
      if(now-lastPos<40)return;lastPos=now;
      me.x=num(m.x,3000);me.y=num(m.y,3000);me.z=num(m.z,3000);me.r=num(m.r,10);me.f=m.f?1:0;me.c=m.c?1:0;
      me.a=(m.a==='lobby'||m.a==='house'||m.a==='creative')?m.a:'lobby';
      bcast(room,{t:'pos',id:me.id,x:me.x,y:me.y,z:me.z,r:me.r,f:me.f,c:me.c,a:me.a},ws);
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
    const c=(ipCount.get(ip)||1)-1;if(c<=0)ipCount.delete(ip);else ipCount.set(ip,c);
    if(me&&room){room.delete(me.id);bcast(room,{t:'leave',id:me.id});}
  });
  ws.on('error',()=>{});
});
setInterval(()=>{for(const ws of wss.clients){if(!ws.isAlive){ws.terminate();continue;}ws.isAlive=false;ws.ping();}},25000);
server.listen(PORT,()=>console.log('Cumulim ouvindo na porta '+PORT));
