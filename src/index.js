// Servidor do Cumulim (Colyseus). Uma sala "lobby" com até 40 jogadores.
// Guarda só posição, aparência e chat. Moedas e itens ficam no navegador por enquanto.
const http = require('http');
const express = require('express');
const cors = require('cors');
const { Server, Room } = require('colyseus');
const { WebSocketTransport } = require('@colyseus/ws-transport');

const { hasBad } = require('../filter');
const MAX_PLAYERS = 40;
const EQ_KEYS = ['skin','hair','hairStyle','face','shirt','topStyle','outer','outerColor','pants','bottom','hat','wings','pack','blush','ghost'];

const num = (v, lim) => { v = Number(v); return Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0; };
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
function cleanEq(eq) {
  const o = {};
  if (eq && typeof eq === 'object') for (const k of EQ_KEYS) if (typeof eq[k] === 'string') o[k] = clean(eq[k], 24);
  return o;
}

class LobbyRoom extends Room {
  onCreate() {
    this.maxClients = MAX_PLAYERS;
    this.P = {};
    this.lastChat = {};

    this.onMessage('move', (client, m) => {
      const p = this.P[client.sessionId];
      if (!p || !Array.isArray(m)) return;
      p.x = num(m[0], 2000); p.y = num(m[1], 2000); p.z = num(m[2], 2000); p.r = num(m[3], 10);
      p.a = m[4] === 'l' ? 'l' : 'x';
    });

    this.onMessage('eq', (client, m) => {
      const p = this.P[client.sessionId];
      if (!p || !m) return;
      const nn = clean(m.name, 14);
      p.name = (nn && !hasBad(nn)) ? nn : p.name;
      p.eq = cleanEq(m.eq);
      this.broadcast('who', [{ id: p.id, name: p.name, eq: p.eq }]);
    });

    this.onMessage('chat', (client, text) => {
      const p = this.P[client.sessionId];
      if (!p) return;
      const now = Date.now();
      if (now - (this.lastChat[p.id] || 0) < 700) return; // anti-spam
      const t = clean(text, 120);
      if (!t) return;
      if (hasBad(t)) { client.send('warn'); return; } // palavrão: não chega aos outros
      this.lastChat[p.id] = now;
      this.broadcast('chat', { id: p.id, name: p.name, text: t });
    });

    // manda as posições 10 vezes por segundo
    this.setSimulationInterval(() => {
      const list = Object.values(this.P).map(p => [p.id, p.x, p.y, p.z, p.r, p.a]);
      if (list.length > 1) this.broadcast('snap', list);
    }, 100);
  }

  onJoin(client, opts) {
    opts = opts || {};
    const p = {
      id: client.sessionId,
      name: (clean(opts.name, 14) && !hasBad(clean(opts.name, 14))) ? clean(opts.name, 14) : 'Jogador',
      eq: cleanEq(opts.eq),
      x: 0, y: 0, z: 8, r: 0, a: 'l'
    };
    this.P[p.id] = p;
    // quem entrou recebe todo mundo; os outros recebem só o novo
    client.send('who', Object.values(this.P).map(q => ({ id: q.id, name: q.name, eq: q.eq })));
    this.broadcast('who', [{ id: p.id, name: p.name, eq: p.eq }], { except: client });
  }

  onLeave(client) {
    delete this.P[client.sessionId];
    delete this.lastChat[client.sessionId];
    this.broadcast('left', client.sessionId);
  }
}

const app = express();
app.use(cors());
app.get('/', (req, res) => res.send('Cumulim server ok'));
const server = http.createServer(app);
const gameServer = new Server({ transport: new WebSocketTransport({ server }) });
gameServer.define('lobby', LobbyRoom);
const port = Number(process.env.PORT) || 2567;
gameServer.listen(port).then(() => console.log('Cumulim server na porta ' + port));
