'use strict';
/**
 * Lógica das salas e partidas. O estado vive na memória do servidor (partidas são curtas).
 *
 * Segurança: cada jogador recebe uma "visão" própria do estado (viewFor). Textos secretos e áudios
 * só entram na visão de quem pode vê-los; o download de áudio confere essa mesma lista (player.allowed).
 */
const crypto = require('crypto');
const { pick, freeSecret, setFreeText, THEMES } = require('./words');

const MAX_PLAYERS = 8; // a arquitetura não depende disso; é só um limite de sala
const MAX_AUDIO_BYTES = 1.5 * 1024 * 1024;
const AVATARS = ['🐶', '🐱', '🦊', '🐼', '🐸', '🐵', '🦄', '🐙', '🦖', '🐧', '🐯', '🐨', '🤖', '👽', '🎃', '🤠'];

const MODES = {
  reverse:   { name: 'Áudio Invertido',      min: 2 },
  guess:     { name: 'Repete e Adivinha',    min: 2 },
  telephone: { name: 'Telefone Sem Fio',     min: 2 },
  dub:       { name: 'Dublagem Maluca',      min: 2 },
  whatword:  { name: 'Que Palavra É Essa?',  min: 2 },
};

const VOICES = ['robot', 'alien', 'monster', 'baby', 'deep', 'high', 'fast', 'slow', 'announcer', 'cartoon'];
const MYSTERY = ['reverse', 'fast', 'slow', 'pitchup', 'pitchdown', 'distort', 'robot'];

const DEFAULT_SETTINGS = {
  rounds: 1,          // voltas: cada jogador grava uma vez por volta (no telefone, 1 corrente por volta)
  recordSec: 8,       // duração máxima de cada gravação
  phaseSec: 60,       // tempo de cada fase (gravar, imitar, responder)
  points: { word: 100, phrase: 150, first: 50, participation: 20, speaker: 30 },
  free: false,        // tema livre: quem grava escreve a própria palavra
  theme: '',          // tema fixo do tema livre ('' = sorteia a cada rodada)
};

const rooms = new Map();
const id = (n = 8) => crypto.randomBytes(n).toString('base64url');

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 5 }, () => A[crypto.randomInt(A.length)]).join('');
  } while (rooms.has(code));
  return code;
}

// ------------------------------------------------------------------ texto e pontuação

function normalize(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 0..1: quão parecida a resposta está do texto original (ignora acentos e pontuação). */
function similarity(answer, secret) {
  const a = normalize(answer);
  const b = normalize(secret);
  if (!a || !b) return 0;
  return Math.max(0, 1 - levenshtein(a, b) / Math.max(a.length, b.length));
}

// ------------------------------------------------------------------ salas e jogadores

function createRoom() {
  const room = {
    code: newCode(),
    hostId: null,
    players: [],
    mode: 'reverse',
    settings: structuredClone(DEFAULT_SETTINGS),
    phase: 'lobby', // lobby | game | final
    game: null,
    audios: new Map(),
    used: new Set(),
    timer: null,
    hostTimer: null,
    emptySince: null,
    createdAt: Date.now(),
  };
  rooms.set(room.code, room);
  return room;
}

function addPlayer(room, name, avatar) {
  if (room.players.length >= MAX_PLAYERS) throw new Error('A sala está cheia (máximo ' + MAX_PLAYERS + ' jogadores).');
  const p = {
    id: id(6),
    token: id(18),
    name: cleanName(name),
    avatar: AVATARS.includes(avatar) ? avatar : AVATARS[room.players.length % AVATARS.length],
    score: 0,
    connected: true,
    sid: null,
    allowed: new Set(),
  };
  if (room.players.some((o) => o.name.toLowerCase() === p.name.toLowerCase())) {
    p.name = p.name.slice(0, 14) + ' ' + (room.players.length + 1);
  }
  room.players.push(p);
  if (!room.hostId) room.hostId = p.id;
  return p;
}

function cleanName(n) {
  const s = String(n || '').replace(/[<>]/g, '').trim().slice(0, 18);
  return s || 'Jogador';
}

const getPlayer = (room, pid) => room.players.find((p) => p.id === pid);
const connected = (room) => room.players.filter((p) => p.connected);

function removePlayer(room, pid) {
  room.players = room.players.filter((p) => p.id !== pid);
  if (room.hostId === pid) room.hostId = (connected(room)[0] || room.players[0] || {}).id || null;
}

function setConnected(room, p, on) {
  p.connected = on;
  if (on) {
    room.emptySince = null;
    if (room.hostTimer && p.id === room.hostId) {
      clearTimeout(room.hostTimer);
      room.hostTimer = null;
    }
  } else if (!connected(room).length) {
    room.emptySince = Date.now();
  }
}

// ------------------------------------------------------------------ áudios

function storeAudio(room, ownerId, buf, label) {
  if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.length > MAX_AUDIO_BYTES) {
    throw new Error('Áudio inválido ou grande demais.');
  }
  // Aceita só WAV PCM gerado pelo próprio app (cabeçalho RIFF/WAVE)
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Formato de áudio inválido.');
  }
  const aid = id(9);
  room.audios.set(aid, { buf, owner: ownerId, label });
  return aid;
}

// ------------------------------------------------------------------ partida

function startGame(room, now = Date.now()) {
  const players = connected(room);
  const mode = MODES[room.mode];
  if (players.length < mode.min) throw new Error(`Esse modo precisa de pelo menos ${mode.min} jogadores conectados.`);
  room.players.forEach((p) => { p.score = 0; });
  room.audios.clear();
  const order = shuffle(players.map((p) => p.id));
  const rounds = room.settings.rounds;
  room.game = {
    mode: room.mode,
    order,
    totalRounds: room.mode === 'telephone' ? rounds : order.length * rounds,
    roundIndex: -1,
    round: null,
    lastResults: null,
  };
  room.phase = 'game';
  nextRound(room, now);
}

function shuffle(a) {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

function nextRound(room, now = Date.now()) {
  const g = room.game;
  g.roundIndex++;
  if (g.roundIndex >= g.totalRounds) {
    room.phase = 'final';
    g.round = null;
    clearTimer(room);
    return;
  }
  const secret = room.settings.free ? freeSecret(room.settings.theme) : pick(g.mode, room.used);
  if (g.mode === 'telephone') {
    // Corrente com os jogadores conectados, começando por alguém diferente a cada volta
    const live = g.order.filter((pid) => getPlayer(room, pid)?.connected);
    const shift = g.roundIndex % Math.max(1, live.length);
    const chain = [...live.slice(shift), ...live.slice(0, shift)];
    g.round = { num: g.roundIndex + 1, secret, chain, step: 0, entries: [], finalAnswer: null, phase: 'chain', skipped: [] };
  } else {
    // Próximo a gravar: segue a ordem, pulando quem saiu da sala
    let speakerId = null;
    for (let k = 0; k < g.order.length; k++) {
      const pid = g.order[(g.roundIndex + k) % g.order.length];
      if (getPlayer(room, pid)?.connected) { speakerId = pid; break; }
    }
    if (!speakerId) { room.phase = 'final'; return; }
    g.round = {
      num: g.roundIndex + 1,
      speakerId,
      secret,
      rerolls: 2,
      effect: g.mode === 'dub' ? VOICES[crypto.randomInt(VOICES.length)]
        : g.mode === 'whatword' ? MYSTERY[crypto.randomInt(MYSTERY.length)] : null,
      phase: 'record',
      audio: null,       // áudio que os outros escutam (invertido / com efeito / normal)
      original: null,    // áudio original (revelado no fim)
      imitations: {},    // reverse: pid -> { audio, reversed }
      answers: {},       // pid -> { text, at, rating }
      results: null,
    };
  }
  setPhaseTimer(room, now);
}

function setPhaseTimer(room, now = Date.now()) {
  clearTimer(room);
  const r = room.game.round;
  if (!r || r.phase === 'reveal') { if (r) r.deadline = null; return; }
  const sec = room.settings.phaseSec;
  r.deadline = now + sec * 1000;
  room.timer = setTimeout(() => {
    room.timer = null;
    onTimeout(room);
    room.onChange?.();
  }, sec * 1000 + 300);
}

function clearTimer(room) {
  if (room.timer) clearTimeout(room.timer);
  room.timer = null;
}

/** O tempo acabou: segue em frente sem travar a sala. */
function onTimeout(room) {
  const g = room.game;
  const r = g?.round;
  if (!r || room.phase !== 'game') return;
  if (g.mode === 'telephone') {
    if (r.phase === 'chain') {
      r.skipped.push(r.chain[r.step]);
      advanceChain(room);
    }
    return;
  }
  if (r.phase === 'record') {
    r.skippedRound = true;
    toReveal(room);
  } else {
    toReveal(room);
  }
}

// ---- modos com "quem grava" (reverse, guess, dub, whatword)

function reroll(room, p) {
  const r = room.game?.round;
  if (!r || r.speakerId !== p.id || r.phase !== 'record' || r.rerolls <= 0) throw new Error('Não dá para trocar agora.');
  r.rerolls--;
  r.secret = r.secret.free ? freeSecret(room.settings.theme) : pick(room.game.mode, room.used);
}

function submitRecording(room, p, { audio, original, text }) {
  const g = room.game;
  const r = g?.round;
  if (!r || room.phase !== 'game') throw new Error('Nenhuma rodada em andamento.');

  if (g.mode === 'telephone') {
    if (r.phase !== 'chain' || r.chain[r.step] !== p.id || r.step === r.chain.length - 1 && r.chain.length > 1) {
      throw new Error('Não é a sua vez de gravar.');
    }
    if (r.secret.free && !r.entries.length) setFreeText(r.secret, text);
    r.entries.push({ pid: p.id, audio: storeAudio(room, p.id, audio, 'chain') });
    advanceChain(room);
    return;
  }

  if (r.phase === 'record') {
    if (r.speakerId !== p.id) throw new Error('Não é a sua vez de gravar.');
    if (r.secret.free) setFreeText(r.secret, text);
    r.audio = storeAudio(room, p.id, audio, 'main');
    r.original = original ? storeAudio(room, p.id, original, 'original') : r.audio;
    r.phase = g.mode === 'reverse' ? 'imitate' : 'answer';
    setPhaseTimer(room);
    return;
  }

  if (r.phase === 'imitate' && g.mode === 'reverse') {
    if (r.speakerId === p.id) throw new Error('Você é quem gravou o original.');
    r.imitations[p.id] = {
      audio: storeAudio(room, p.id, audio, 'imitation'),
      reversed: original ? storeAudio(room, p.id, original, 'imitation-reversed') : null,
    };
    maybeFinishAnswers(room);
    return;
  }
  throw new Error('Não é hora de gravar.');
}

function submitAnswer(room, p, { text, rating }) {
  const g = room.game;
  const r = g?.round;
  if (!r || room.phase !== 'game') throw new Error('Nenhuma rodada em andamento.');
  const clean = String(text || '').trim().slice(0, 160);

  if (g.mode === 'telephone') {
    const last = r.chain.length - 1;
    if (r.phase !== 'chain' || r.step !== last || r.chain[last] !== p.id) throw new Error('Não é a sua vez.');
    r.finalAnswer = { pid: p.id, text: clean };
    toTelephoneReveal(room);
    return;
  }
  const okPhase = r.phase === 'answer' || (g.mode === 'reverse' && r.phase === 'imitate');
  if (!okPhase || r.speakerId === p.id) throw new Error('Não é hora de responder.');
  if (r.answers[p.id]) throw new Error('Você já respondeu.');
  if (g.mode === 'reverse' && !r.imitations[p.id]) throw new Error('Grave sua imitação primeiro.');
  const ans = { text: clean, at: Date.now() };
  if (g.mode === 'dub') ans.rating = Math.max(1, Math.min(5, parseInt(rating, 10) || 3));
  r.answers[p.id] = ans;
  maybeFinishAnswers(room);
}

/** Avança quando todos os conectados (menos quem gravou) já fizeram sua parte. */
function maybeFinishAnswers(room) {
  const r = room.game.round;
  const others = connected(room).filter((p) => p.id !== r.speakerId);
  const done = others.every((p) => r.answers[p.id]);
  if (done && others.length) toReveal(room);
}

function toReveal(room) {
  const g = room.game;
  const r = g.round;
  r.phase = 'reveal';
  clearTimer(room);
  r.deadline = null;
  const P = room.settings.points;
  const base = r.secret.type === 'phrase' ? P.phrase : P.word;
  const results = [];
  let firstGiven = false;
  const sorted = Object.entries(r.answers).sort((a, b) => a[1].at - b[1].at);
  let correctCount = 0;
  for (const [pid, a] of sorted) {
    const sim = similarity(a.text, r.secret.text);
    let pts = a.text ? P.participation : 0;
    let verdict = 'wrong';
    if (sim >= 0.85) {
      verdict = 'right';
      pts += base;
      correctCount++;
      if (!firstGiven) { pts += P.first; firstGiven = true; verdict = 'first'; }
    } else if (sim >= 0.6) {
      verdict = 'close';
      pts += Math.round(base / 2);
    }
    results.push({ pid, text: a.text, sim: Math.round(sim * 100), verdict, points: pts, rating: a.rating || null });
  }
  // Quem gravou ganha por cada pessoa que entendeu (e, na dublagem, pelas estrelas)
  let speakerPts = r.skippedRound ? 0 : P.participation + correctCount * P.speaker;
  if (g.mode === 'dub') {
    const ratings = results.map((x) => x.rating).filter(Boolean);
    const avg = ratings.length ? ratings.reduce((s, x) => s + x, 0) / ratings.length : 0;
    r.avgRating = Math.round(avg * 10) / 10;
    speakerPts += Math.round(avg * 20);
  }
  results.forEach((x) => { const pl = getPlayer(room, x.pid); if (pl) pl.score += x.points; });
  const sp = getPlayer(room, r.speakerId);
  if (sp) sp.score += speakerPts;
  r.results = { list: results, speakerPoints: speakerPts };
}

// ---- telefone sem fio

function advanceChain(room) {
  const r = room.game.round;
  r.step++;
  // Pula quem desconectou (exceto se for o último e ainda houver áudio para ouvir)
  while (r.step < r.chain.length && !getPlayer(room, r.chain[r.step])?.connected) {
    r.skipped.push(r.chain[r.step]);
    r.step++;
  }
  if (r.step >= r.chain.length) {
    toTelephoneReveal(room);
    return;
  }
  // Ninguém gravou ainda e o primeiro foi pulado: o próximo vira o "primeiro" (vê o texto)
  setPhaseTimer(room);
}

function toTelephoneReveal(room) {
  const r = room.game.round;
  r.phase = 'reveal';
  clearTimer(room);
  r.deadline = null;
  const P = room.settings.points;
  const sim = r.finalAnswer ? similarity(r.finalAnswer.text, r.secret.text) : 0;
  r.similarity = Math.round(sim * 100);
  const each = Math.round(sim * P.phrase) + P.participation;
  const participants = new Set([...r.entries.map((e) => e.pid), ...(r.finalAnswer ? [r.finalAnswer.pid] : [])]);
  const list = [];
  for (const pid of participants) {
    let pts = each;
    if (r.finalAnswer?.pid === pid && sim >= 0.85) pts += P.first;
    const pl = getPlayer(room, pid);
    if (pl) pl.score += pts;
    list.push({ pid, points: pts });
  }
  r.results = { list };
}

function hostNext(room) {
  if (room.phase !== 'game') return;
  const r = room.game.round;
  if (r.phase === 'reveal') {
    nextRound(room);
  } else {
    onTimeout(room); // "pular": encerra a fase atual
  }
}

function backToLobby(room) {
  clearTimer(room);
  room.phase = 'lobby';
  room.game = null;
  room.audios.clear();
}

// ------------------------------------------------------------------ visão por jogador

function statusOf(room, p) {
  if (!p.connected) return { key: 'off', label: 'desconectado' };
  if (room.phase !== 'game') return { key: 'idle', label: room.hostId === p.id ? 'anfitrião' : 'no lobby' };
  const g = room.game;
  const r = g.round;
  if (!r) return { key: 'idle', label: '' };
  if (r.phase === 'reveal') return { key: 'idle', label: 'vendo a revelação' };
  if (g.mode === 'telephone') {
    const i = r.chain.indexOf(p.id);
    if (i === -1) return { key: 'idle', label: 'assistindo' };
    if (i < r.step) return { key: 'done', label: r.skipped.includes(p.id) ? 'pulado' : 'pronto' };
    if (i === r.step) return { key: 'busy', label: i === r.chain.length - 1 && r.chain.length > 1 ? 'escrevendo' : 'gravando' };
    return { key: 'wait', label: 'na fila' };
  }
  if (r.speakerId === p.id) return r.phase === 'record' ? { key: 'busy', label: 'gravando' } : { key: 'done', label: 'gravou' };
  if (r.phase === 'record') return { key: 'wait', label: 'aguardando' };
  if (r.answers[p.id]) return { key: 'done', label: 'respondeu' };
  if (r.phase === 'imitate') return r.imitations[p.id] ? { key: 'busy', label: 'adivinhando' } : { key: 'busy', label: 'imitando' };
  return { key: 'busy', label: 'pensando' };
}

function viewFor(room, me) {
  const allowed = new Set();
  const allow = (aid) => { if (aid) allowed.add(aid); return aid || null; };
  const view = {
    now: Date.now(),
    code: room.code,
    me: { id: me.id, name: me.name, avatar: me.avatar },
    hostId: room.hostId,
    isHost: room.hostId === me.id,
    phase: room.phase,
    mode: room.mode,
    modes: MODES,
    settings: room.settings,
    themes: THEMES,
    players: room.players.map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, score: p.score, connected: p.connected, status: statusOf(room, p),
    })),
    game: null,
  };

  const g = room.game;
  if (room.phase === 'game' && g && g.round) {
    const r = g.round;
    const reveal = r.phase === 'reveal';
    const gv = { mode: g.mode, roundNum: r.num, totalRounds: g.totalRounds, phase: r.phase, deadline: r.deadline || null, theme: r.secret.free ? r.secret.theme : null };

    if (g.mode === 'telephone') {
      const last = r.chain.length - 1;
      gv.chain = r.chain;
      gv.step = r.step;
      gv.isLast = r.chain[last] === me.id;
      const myTurn = r.phase === 'chain' && r.chain[r.step] === me.id;
      gv.myTurn = myTurn;
      if (myTurn) {
        const prev = r.entries[r.entries.length - 1];
        if (prev) gv.listen = allow(prev.audio);
        else gv.secret = r.secret; // primeiro da corrente (ou o próximo, se o primeiro foi pulado)
        gv.task = r.step === last && r.chain.length > 1 && prev ? 'write' : 'record';
      }
      if (reveal) {
        gv.secret = r.secret;
        gv.entries = r.entries.map((e) => ({ pid: e.pid, audio: allow(e.audio) }));
        gv.finalAnswer = r.finalAnswer;
        gv.similarity = r.similarity;
        gv.results = r.results;
        gv.skipped = r.skipped;
      }
    } else {
      gv.speakerId = r.speakerId;
      gv.isSpeaker = r.speakerId === me.id;
      gv.effect = r.effect && (g.mode === 'dub' || gv.isSpeaker || reveal) ? r.effect : (g.mode === 'whatword' ? 'mystery' : null);
      if (gv.isSpeaker || reveal) gv.secret = r.secret;
      if (gv.isSpeaker && r.phase === 'record') gv.rerolls = r.rerolls;
      if (r.phase !== 'record') gv.audio = allow(r.audio);
      gv.answered = !!r.answers[me.id];
      gv.myAnswer = r.answers[me.id] || null;
      const others = connected(room).filter((p) => p.id !== r.speakerId);
      gv.progress = { done: others.filter((p) => r.answers[p.id]).length, total: others.length };
      if (g.mode === 'reverse') {
        gv.imitated = !!r.imitations[me.id];
        if (r.imitations[me.id]) {
          gv.myImitation = allow(r.imitations[me.id].audio);
          gv.myImitationReversed = allow(r.imitations[me.id].reversed);
        }
      }
      if (reveal) {
        gv.skippedRound = !!r.skippedRound;
        gv.original = allow(r.original);
        gv.results = r.results;
        gv.avgRating = r.avgRating ?? null;
        gv.answers = Object.fromEntries(Object.entries(r.answers).map(([k, v]) => [k, { text: v.text, rating: v.rating || null }]));
        if (g.mode === 'reverse') {
          gv.imitations = Object.entries(r.imitations).map(([pid, im]) => ({ pid, audio: allow(im.audio), reversed: allow(im.reversed) }));
        }
      }
    }
    view.game = gv;
  }
  me.allowed = allowed;
  return view;
}

function canHear(room, p, aid) {
  return p.allowed?.has(aid) && room.audios.has(aid);
}

module.exports = {
  rooms, MODES, AVATARS, THEMES, VOICES, MAX_PLAYERS,
  createRoom, addPlayer, removePlayer, getPlayer, setConnected, connected,
  startGame, reroll, submitRecording, submitAnswer, hostNext, backToLobby,
  viewFor, canHear, similarity, normalize, clearTimer,
};
