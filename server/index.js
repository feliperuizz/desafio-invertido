'use strict';
/**
 * Desafio Invertido - servidor HTTP + Socket.IO (tempo real, sem recarregar a página).
 *   PORT (padrão 3100), HOST (padrão 127.0.0.1 em produção atrás do nginx)
 */
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const G = require('./game');

const PORT = parseInt(process.env.PORT || '3100', 10);
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self)');
  next();
});
app.get('/api/words', (req, res) => { const W = require('./words'); res.json({ ...W.POOLS, themes: W.THEMES }); });
app.get('/health', (req, res) => res.json({ ok: true, rooms: G.rooms.size }));
app.use(express.static(path.join(__dirname, '..', 'public'), {
  maxAge: '1h',
  setHeaders: (res, file) => { if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); },
}));

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 4 * 1024 * 1024, // 2 áudios de até 1,5 MB por envio
  pingInterval: 10000,
  pingTimeout: 15000,
  connectionStateRecovery: { maxDisconnectionDuration: 60 * 1000 },
});

/** Envia a cada jogador conectado a sua própria visão da sala. */
function broadcast(room) {
  for (const p of room.players) {
    if (p.connected && p.sid) io.to(p.sid).emit('state', G.viewFor(room, p));
  }
}

function attach(room) {
  if (!room.onChange) room.onChange = () => broadcast(room);
}

io.on('connection', (socket) => {
  let room = null;
  let me = null;

  const bind = (r, p) => {
    room = r;
    me = p;
    attach(r);
    p.sid = socket.id;
    G.setConnected(r, p, true);
    socket.join(r.code);
  };

  /** Executa uma ação, responde ao cliente e sincroniza todos. */
  const act = (fn) => async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      const out = await fn(payload || {});
      reply({ ok: true, ...(out || {}) });
      if (room) broadcast(room);
    } catch (e) {
      reply({ ok: false, error: e.message || 'Erro' });
    }
  };
  const needRoom = () => { if (!room || !me) throw new Error('Você não está numa sala.'); };
  const needHost = () => { needRoom(); if (room.hostId !== me.id) throw new Error('Só o anfitrião pode fazer isso.'); };

  socket.on('create', act(({ name, avatar }) => {
    const r = G.createRoom();
    const p = G.addPlayer(r, name, avatar);
    bind(r, p);
    return { code: r.code, token: p.token };
  }));

  socket.on('join', act(({ code, name, avatar }) => {
    const r = G.rooms.get(String(code || '').toUpperCase().trim());
    if (!r) throw new Error('Sala não encontrada. Confira o código.');
    const p = G.addPlayer(r, name, avatar);
    bind(r, p);
    return { code: r.code, token: p.token };
  }));

  // Reconexão: o navegador guarda o token e volta para a mesma vaga, com pontos e tudo
  socket.on('rejoin', act(({ code, token }) => {
    const r = G.rooms.get(String(code || '').toUpperCase());
    const p = r && r.players.find((x) => x.token === token);
    if (!p) throw new Error('Sessão expirada.');
    if (p.sid && p.sid !== socket.id) io.sockets.sockets.get(p.sid)?.disconnect(true);
    bind(r, p);
    return { code: r.code, token: p.token };
  }));

  socket.on('profile', act(({ name, avatar }) => {
    needRoom();
    if (name) me.name = String(name).replace(/[<>]/g, '').trim().slice(0, 18) || me.name;
    if (G.AVATARS.includes(avatar)) me.avatar = avatar;
  }));

  socket.on('setMode', act(({ mode }) => {
    needHost();
    if (room.phase !== 'lobby') throw new Error('Espere a partida terminar.');
    if (!G.MODES[mode]) throw new Error('Modo inválido.');
    room.mode = mode;
  }));

  socket.on('setSettings', act(({ rounds, recordSec, phaseSec, points, free, theme }) => {
    needHost();
    if (room.phase !== 'lobby') throw new Error('Espere a partida terminar.');
    const s = room.settings;
    const clamp = (v, a, b, d) => Math.max(a, Math.min(b, parseInt(v, 10) || d));
    if (rounds !== undefined) s.rounds = clamp(rounds, 1, 3, 1);
    if (recordSec !== undefined) s.recordSec = clamp(recordSec, 3, 15, 8);
    if (phaseSec !== undefined) s.phaseSec = clamp(phaseSec, 20, 180, 60);
    if (free !== undefined) s.free = !!free;
    if (theme !== undefined) s.theme = G.THEMES.includes(theme) ? theme : '';
    if (points) for (const k of Object.keys(s.points)) if (points[k] !== undefined) s.points[k] = clamp(points[k], 0, 1000, s.points[k]);
  }));

  socket.on('kick', act(({ pid }) => {
    needHost();
    if (pid === me.id) throw new Error('Você não pode se remover.');
    const p = G.getPlayer(room, pid);
    if (!p) return;
    if (p.sid) io.to(p.sid).emit('kicked');
    G.removePlayer(room, pid);
  }));

  socket.on('start', act(() => { needHost(); G.startGame(room); }));
  socket.on('next', act(() => { needHost(); G.hostNext(room); }));
  socket.on('lobby', act(() => { needHost(); G.backToLobby(room); }));
  socket.on('reroll', act(() => { needRoom(); G.reroll(room, me); }));

  socket.on('record', act(({ audio, original, text }) => {
    needRoom();
    const toBuf = (x) => (x ? Buffer.from(x) : null);
    G.submitRecording(room, me, { audio: toBuf(audio), original: toBuf(original), text });
  }));

  socket.on('answer', act(({ text, rating }) => { needRoom(); G.submitAnswer(room, me, { text, rating }); }));

  // Download de áudio: só o que está na visão atual do jogador
  socket.on('audio', (aid, ack) => {
    if (typeof ack !== 'function') return;
    if (!room || !me || !G.canHear(room, me, aid)) return ack({ ok: false, error: 'Sem acesso a esse áudio.' });
    ack({ ok: true, data: room.audios.get(aid).buf });
  });

  socket.on('leave', act(() => {
    needRoom();
    const r = room;
    G.removePlayer(r, me.id);
    socket.leave(r.code);
    room = null;
    me = null;
    broadcast(r);
  }));

  socket.on('disconnect', () => {
    if (!room || !me || me.sid !== socket.id) return;
    const r = room;
    const p = me;
    G.setConnected(r, p, false);
    // Anfitrião caiu: passa o controle depois de 20 s se não voltar
    if (r.hostId === p.id) {
      clearTimeout(r.hostTimer);
      r.hostTimer = setTimeout(() => {
        r.hostTimer = null;
        if (!p.connected) {
          const next = G.connected(r)[0];
          if (next) { r.hostId = next.id; broadcast(r); }
        }
      }, 20000);
    }
    // Se a fase dependia só de quem saiu, segue o jogo
    if (r.phase === 'game' && r.game?.round) {
      const rd = r.game.round;
      if (rd.phase === 'answer' || rd.phase === 'imitate') {
        const others = G.connected(r).filter((x) => x.id !== rd.speakerId);
        if (others.length && others.every((x) => rd.answers[x.id])) G.hostNext(r);
      }
    }
    broadcast(r);
  });
});

// Limpeza: salas vazias há 30 min ou com mais de 12 h
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of G.rooms) {
    if ((r.emptySince && now - r.emptySince > 30 * 60 * 1000) || now - r.createdAt > 12 * 3600 * 1000) {
      G.clearTimer(r);
      G.rooms.delete(code);
    }
  }
}, 60 * 1000).unref();

server.listen(PORT, HOST, () => console.log(`Desafio Invertido em http://${HOST}:${PORT}`));
