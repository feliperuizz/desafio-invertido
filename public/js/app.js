/* Desafio Invertido - interface. Tudo sincroniza pelo Socket.IO: nenhuma tela precisa recarregar. */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AVATARS = ['🐶', '🐱', '🦊', '🐼', '🐸', '🐵', '🦄', '🐙', '🦖', '🐧', '🐯', '🐨', '🤖', '👽', '🎃', '🤠'];
const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  reverse: SVG('<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>'),
  telephone: SVG('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'),
  guess: SVG('<path d="M6 8.5a6.5 6.5 0 1 1 13 0c0 6-6 6-6 10a3.5 3.5 0 1 1-7 0"/><path d="M15 8.5a2.5 2.5 0 0 0-5 0v1a2 2 0 1 1 0 4"/>'),
  dub: SVG('<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>'),
  whatword: SVG('<path d="M2 12h2l2-6 3 12 3-9 2 6 2-3h6"/>'),
  arrow: SVG('<path d="M5 12h13m-5-6 6 6-6 6"/>'),
  leave: SVG('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
  mic: SVG('<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>'),
};
const MODE_INFO = {
  reverse:   { icon: '🔄', color: 'violet', desc: 'Um grava, todos ouvem de trás para frente e tentam imitar. Depois a imitação é invertida de novo!' },
  telephone: { icon: '📞', color: 'pink', desc: 'A frase passa de boca em boca, só por áudio. No fim, veja como ela se transformou.' },
  guess:     { icon: '👂', color: 'sky', desc: 'Um fala uma frase secreta (às vezes um trava-língua). Os outros escrevem o que entenderam.' },
  dub:       { icon: '🎭', color: 'orange', desc: 'Grave com uma voz maluca de verdade: robô, monstro, bebê, locutor... Adivinhem e deem estrelas.' },
  whatword:  { icon: '❓', color: 'lime', desc: 'A palavra vem distorcida: acelerada, lenta, invertida, robótica... Quem descobre primeiro?' },
};

const MODE_NAMES = { reverse: 'Áudio Invertido', telephone: 'Telefone Sem Fio', guess: 'Repete e Adivinha', dub: 'Dublagem Maluca', whatword: 'Que Palavra É Essa?' };

const store = {
  get() { try { return JSON.parse(localStorage.getItem('di_session') || 'null'); } catch (e) { return null; } },
  set(v) { try { localStorage.setItem('di_session', JSON.stringify(v)); } catch (e) { /* modo privado */ } },
  clear() { try { localStorage.removeItem('di_session'); } catch (e) { /* */ } },
  profile() { try { return JSON.parse(localStorage.getItem('di_profile') || '{}'); } catch (e) { return {}; } },
  saveProfile(p) { try { localStorage.setItem('di_profile', JSON.stringify(p)); } catch (e) { /* */ } },
};

let S = null;          // estado vindo do servidor (visão deste jogador)
let offset = 0;        // relógio do servidor - relógio local
let mainKey = '';
let recorder = null;   // gravação em andamento
const audioCache = new Map();

const socket = io({ reconnectionDelayMax: 3000 });

// ------------------------------------------------------------------ conexão

socket.on('connect', () => {
  setNet(true);
  Abertura.conectou();
  const sess = store.get();
  if (sess) {
    socket.emit('rejoin', sess, (r) => {
      if (!r.ok) { store.clear(); S = null; render(); }
    });
  } else if (!S) render();
});
socket.on('disconnect', () => setNet(false));
socket.on('state', (st) => {
  offset = st.now - Date.now();
  S = st;
  render();
});
socket.on('kicked', () => { store.clear(); S = null; toast('Você foi removido da sala.'); render(); });

function setNet(on) {
  document.body.classList.toggle('offline', !on);
}

function emit(ev, payload) {
  return new Promise((resolve) => {
    if (!socket.connected) { toast('Sem conexão. Tentando reconectar...'); return resolve({ ok: false }); }
    socket.timeout(20000).emit(ev, payload, (err, r) => {
      if (err) { toast('O servidor demorou a responder. Tente de novo.'); return resolve({ ok: false }); }
      if (!r.ok && r.error) toast(r.error);
      resolve(r);
    });
  });
}

async function getAudio(aid) {
  if (audioCache.has(aid)) return audioCache.get(aid);
  const r = await new Promise((res) => socket.timeout(20000).emit('audio', aid, (err, x) => res(err ? { ok: false } : x)));
  if (!r.ok) throw new Error(r.error || 'Não consegui baixar o áudio.');
  const x = Audio2.decodeWav(r.data instanceof ArrayBuffer ? r.data : new Uint8Array(r.data).buffer);
  audioCache.set(aid, x);
  return x;
}

// ------------------------------------------------------------------ util de UI

/** Pop-up de confirmação próprio (o confirm() do navegador congela o cursor do site). */
function ask(msg, ok = 'Confirmar') {
  return new Promise((resolve) => {
    const d = document.createElement('div');
    d.className = 'ask';
    d.innerHTML = `<div class="ask__box card" role="dialog" aria-modal="true"><p>${esc(msg)}</p>
      <div class="row"><button class="btn ghost" data-no>Cancelar</button><button class="btn primary" data-yes>${esc(ok)}</button></div></div>`;
    const done = (v) => { d.classList.add('out'); setTimeout(() => d.remove(), 200); removeEventListener('keydown', key); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') done(false); if (e.key === 'Enter') done(true); };
    d.onclick = (e) => { if (e.target === d || e.target.closest('[data-no]')) done(false); else if (e.target.closest('[data-yes]')) done(true); };
    addEventListener('keydown', key);
    document.body.append(d);
    d.querySelector('[data-yes]').focus();
  });
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('out'), 3200);
  setTimeout(() => t.remove(), 3700);
}

const player = (pid) => S?.players.find((p) => p.id === pid) || { name: '?', avatar: '❔' };
const chip = (pid) => { const p = player(pid); return `<span class="pchip"><span class="av">${p.avatar}</span>${esc(p.name)}</span>`; };

/** Botão que toca um áudio do servidor (ou amostras locais) com ondas animadas. */
function playBtn(src, label, cls = '') {
  const key = typeof src === 'string' ? src : 'local' + Math.random().toString(36).slice(2);
  if (typeof src !== 'string') audioCache.set(key, src);
  return `<button class="play ${cls}" data-audio="${esc(key)}"><span class="pi">▶</span><canvas width="120" height="34"></canvas><span class="plabel">${esc(label)}</span></button>`;
}

async function playEl(btn) {
  const aid = btn.dataset.audio;
  if (btn.classList.contains('playing')) { Audio2.stop(); return; }
  document.querySelectorAll('.play.playing').forEach((b) => b.classList.remove('playing'));
  btn.classList.add('loading');
  let x;
  try { x = await getAudio(aid); } catch (e) { toast(e.message); btn.classList.remove('loading'); return; }
  btn.classList.remove('loading');
  btn.classList.add('playing');
  const cv = btn.querySelector('canvas');
  await Audio2.play(x, (an) => drawBars(cv, an));
  btn.classList.remove('playing');
  btn.classList.add('played');
}

/** Barras paradas (forma de onda estilizada) nos botões que ainda não tocaram. */
function idleBars(root) {
  root.querySelectorAll('.play canvas').forEach((cv) => {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    g.fillStyle = getComputedStyle(cv).color;
    g.globalAlpha = 0.45;
    const n = 20, w = cv.width / n;
    for (let i = 0; i < n; i++) {
      const h = Math.max(3, (0.25 + 0.55 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6))) * cv.height);
      g.fillRect(i * w + 1, (cv.height - h) / 2, w - 2, h);
    }
    g.globalAlpha = 1;
  });
}

function drawBars(cv, an) {
  if (!cv) return;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  const n = 20;
  const data = new Uint8Array(an ? an.frequencyBinCount : n);
  if (an) an.getByteFrequencyData(data);
  const w = cv.width / n;
  g.fillStyle = getComputedStyle(cv).color;
  for (let i = 0; i < n; i++) {
    const v = an ? data[Math.floor((i / n) * data.length * 0.7)] / 255 : 0.12;
    const h = Math.max(3, v * cv.height);
    g.fillRect(i * w + 1, (cv.height - h) / 2, w - 2, h);
  }
}

document.addEventListener('click', (e) => {
  Audio2.getCtx(); // iOS: o áudio precisa ser liberado num toque
  const b = e.target.closest('.play');
  if (b) { e.preventDefault(); playEl(b); }
});

/** Toca uma lista de botões em sequência (revelação). */
async function playSequence(buttons) {
  for (const b of buttons) {
    b.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await playEl(b);
    await new Promise((r) => setTimeout(r, 450));
  }
}

// ------------------------------------------------------------------ gravador

/**
 * Monta o gravador num container. process(samples) devolve { audio, original?, previews: [[rótulo, samples]] }.
 * onSend(result) envia ao servidor.
 */
function mountRecorder(box, { process, onSend, hint = 'Toque no microfone para gravar', maxSec: ms }) {
  const maxSec = ms || S.settings.recordSec;
  box.innerHTML = `
    <div class="rec">
      <canvas class="wave" width="600" height="90"></canvas>
      <div class="rec-time"><span class="t">0,0</span> / ${maxSec}s</div>
      <button class="mic" aria-label="Gravar">${ICON.mic}<span class="stop"></span></button>
      <div class="rec-hint">${esc(hint)}</div>
      <div class="rec-review hidden">
        <div class="previews"></div>
        <div class="row">
          <button class="btn ghost redo">↺ Regravar</button>
          <button class="btn primary send">Enviar ✓</button>
        </div>
      </div>
    </div>`;
  const cv = $('.wave', box);
  const g = cv.getContext('2d');
  const mic = $('.mic', box);
  const tEl = $('.t', box);
  const hintEl = $('.rec-hint', box);
  const review = $('.rec-review', box);
  let result = null;
  let started = 0;
  const hist = [];

  const drawWave = (lvl) => {
    hist.push(lvl);
    if (hist.length > 120) hist.shift();
    g.clearRect(0, 0, cv.width, cv.height);
    g.fillStyle = getComputedStyle(cv).color;
    const w = cv.width / 120;
    hist.forEach((v, i) => {
      const h = Math.max(4, Math.min(1, v * 1.6) * cv.height);
      g.fillRect(i * w, (cv.height - h) / 2, w - 1.5, h);
    });
    tEl.textContent = ((Date.now() - started) / 1000).toFixed(1).replace('.', ',');
  };

  const startRec = async () => {
    Audio2.stop();
    try {
      recorder = await Audio2.record(maxSec, drawWave);
    } catch (e) {
      toast(e.message);
      hintEl.textContent = e.message;
      return;
    }
    started = Date.now();
    hist.length = 0;
    box.classList.add('recording');
    hintEl.textContent = 'Gravando... toque de novo para parar';
    if (navigator.vibrate) navigator.vibrate(40);
    let samples;
    try { samples = await recorder.done; } catch (e) { toast(e.message); box.classList.remove('recording'); recorder = null; return; }
    recorder = null;
    box.classList.remove('recording');
    if (samples.length < Audio2.SR * 0.3) { hintEl.textContent = 'Ficou curtinho demais. Grave de novo!'; return; }
    hintEl.textContent = 'Processando...';
    await new Promise((r) => setTimeout(r, 20));
    result = process(samples);
    $('.previews', box).innerHTML = result.previews.map(([label, x]) => playBtn(x, label)).join('');
    idleBars(box);
    review.classList.remove('hidden');
    mic.classList.add('hidden');
    hintEl.textContent = 'Escute antes de enviar.';
    const first = $('.previews .play', box);
    if (first) playEl(first);
  };

  mic.onclick = () => (recorder ? recorder.stop() : startRec());
  $('.redo', box).onclick = () => {
    Audio2.stop();
    result = null;
    review.classList.add('hidden');
    mic.classList.remove('hidden');
    hintEl.textContent = hint;
    tEl.textContent = '0,0';
  };
  $('.send', box).onclick = async (e) => {
    if (!result) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Enviando...';
    Audio2.stop();
    const r = await onSend({
      audio: Audio2.encodeWav(result.audio),
      original: result.original ? Audio2.encodeWav(result.original) : undefined,
    });
    if (!r.ok) { btn.disabled = false; btn.textContent = 'Enviar ✓'; }
  };
}

// ------------------------------------------------------------------ telas

function render() {
  if (window.Local?.active) return;
  const app = $('#app');
  if (!S) {
    if (mainKey !== 'home') { mainKey = 'home'; app.innerHTML = homeHTML(); bindHome(); Mascote.acorda(app); }
    return;
  }
  const g = S.game;
  const key = [S.phase, S.code, S.mode, g?.roundNum, g?.phase, g?.isSpeaker, g?.answered, g?.imitated, g?.myTurn, g?.step, g?.task, S.isHost].join('|');
  if (key !== mainKey || S.phase === 'lobby') {
    if (recorder && key !== mainKey) { recorder.stop(); recorder = null; }
    const scroll = key === mainKey ? window.scrollY : 0;
    mainKey = key;
    app.innerHTML = shellHTML();
    bindShell();
    Mascote.acorda(app);
    idleBars(app);
    window.scrollTo(0, scroll);
  } else {
    updateLive();
  }
}

// ---- página inicial

function homeHTML() {
  const prof = store.profile();
  const code = new URLSearchParams(location.search).get('sala') || '';
  const av = prof.avatar || AVATARS[Math.floor(Math.random() * AVATARS.length)];
  return `
  <div class="home__marca"><i></i>desafio invertido</div>
  <section class="home">
    <div class="logo">
      <div class="selo-topo"><b></b>Party game de áudio · 2 a 8 pessoas</div>
      <h1 aria-label="Desafio Invertido">
        <span class="linha"><span>Desafio</span></span>
        <span class="linha"><span><span class="flip">Invertido</span></span></span>
        <img class="adesivo adesivo--raio" src="img/m/adesivo-raio.webp" alt="" width="244" height="360">
      </h1>
      <p>Ouça ao contrário, imite, distorça e adivinhe. Cada um no seu celular, tudo ao vivo, sem cadastro.</p>
      <div class="mode-pills">
        ${Object.entries(MODE_INFO).map(([k]) => `<span class="mode-pill"><span class="ic">${ICON[k]}</span>${esc(MODE_NAMES[k])}</span>`).join('')}
      </div>
    </div>
    <div class="entrar-wrap">
      ${Mascote.html('cintura', '', { alt: 'O mascote do jogo, espiando por cima do cartão' })}
      <div class="card">
        <label class="lbl" for="name">Seu apelido</label>
        <input id="name" maxlength="18" placeholder="Ex.: Rei do Grave" value="${esc(prof.name || '')}" autocomplete="nickname">
        <label class="lbl">Avatar</label>
        <div class="avatars">${AVATARS.map((a) => `<button class="av-pick ${a === av ? 'on' : ''}" data-av="${a}">${a}</button>`).join('')}</div>
        ${code ? `
          <button class="btn primary big" id="joinBtn">Entrar na sala ${esc(code.toUpperCase())} ${ICON.arrow}</button>
          <input id="code" type="hidden" value="${esc(code)}">
          <div class="center"><button class="btn link" id="createBtn">ou criar uma sala nova</button></div>` : `
          <button class="btn primary big" id="createBtn">Criar sala ${ICON.arrow}</button>
          <div class="or"><span>ou entre com um código</span></div>
          <div class="join-row">
            <input id="code" maxlength="5" placeholder="CÓDIGO" autocapitalize="characters" autocomplete="off">
            <button class="btn secondary" id="joinBtn">Entrar</button>
          </div>`}
      </div>
      <button class="btn ghost big" id="localBtn" style="margin-top:12px">Jogar local · um celular só</button>
      <p class="foot">Sem cadastro e sem instalar nada.</p>
    </div>
  </section>`;
}

function bindHome() {
  let avatar = $('.av-pick.on')?.dataset.av;
  document.querySelectorAll('.av-pick').forEach((b) => b.onclick = () => {
    document.querySelectorAll('.av-pick').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    avatar = b.dataset.av;
  });
  const profile = () => {
    const name = $('#name').value.trim();
    if (!name) { toast('Escolha um apelido 😉'); $('#name').focus(); return null; }
    store.saveProfile({ name, avatar });
    return { name, avatar };
  };
  const go = async (ev, extra, btn) => {
    const p = profile();
    if (!p) return;
    btn.disabled = true;
    const r = await emit(ev, { ...p, ...extra });
    btn.disabled = false;
    if (r.ok) {
      store.set({ code: r.code, token: r.token });
      history.replaceState(null, '', '?sala=' + r.code);
    }
  };
  $('#createBtn').onclick = (e) => go('create', {}, e.currentTarget);
  $('#localBtn').onclick = () => Local.start();
  $('#joinBtn').onclick = (e) => {
    const code = $('#code').value.trim().toUpperCase();
    if (code.length < 5) { toast('Digite o código de 5 letras da sala.'); return; }
    go('join', { code }, e.currentTarget);
  };
  $('#code')?.addEventListener('keydown', (e) => e.key === 'Enter' && $('#joinBtn').click());
}

// ---- moldura comum: topo, jogadores, conteúdo

function shellHTML() {
  const g = S.game;
  let title = 'Lobby';
  if (S.phase === 'game') title = `${S.modes[g.mode].name} <em>· rodada ${g.roundNum}/${g.totalRounds}${g.theme ? ' · tema ' + esc(g.theme) : ''}</em>`;
  if (S.phase === 'final') title = 'Resultado final';
  return `
  <header class="top">
    <button class="code-pill" id="codePill" title="Copiar convite">Sala <b>${S.code}</b></button>
    <div class="top-title">${title}</div>
    <button class="icon-btn" id="leaveBtn" title="Sair da sala" aria-label="Sair da sala">${ICON.leave}</button>
  </header>
  <div class="timer ${S.phase === 'game' && g.deadline ? '' : 'hidden'}"><i id="timerBar"></i><span id="timerTxt"></span></div>
  <main class="main">${S.phase === 'lobby' ? lobbyHTML() : S.phase === 'final' ? finalHTML() : gameHTML()}</main>
  <aside class="players" id="players">${playersHTML()}</aside>`;
}

function playersHTML() {
  const sorted = S.phase === 'lobby' ? S.players : [...S.players].sort((a, b) => b.score - a.score);
  return sorted.map((p) => `
    <div class="pl ${p.connected ? '' : 'off'} st-${p.status.key} ${p.id === S.me.id ? 'me' : ''}">
      <span class="av">${p.avatar}</span>
      <span class="nm">${esc(p.name)}${p.id === S.hostId ? '<span class="host-tag">anfitrião</span>' : ''}</span>
      <span class="st">${esc(p.status.label)}</span>
      ${S.phase !== 'lobby' ? `<span class="sc">${p.score}</span>` : ''}
      ${S.isHost && S.phase === 'lobby' && p.id !== S.me.id ? `<button class="kick" data-kick="${p.id}" title="Remover">✕</button>` : ''}
    </div>`).join('');
}

function bindShell() {
  $('#codePill').onclick = share;
  $('#leaveBtn').onclick = async () => {
    if (!(await ask('Sair da sala?', 'Sair'))) return;
    await emit('leave');
    store.clear();
    S = null;
    history.replaceState(null, '', location.pathname);
    render();
  };
  bindPlayers();
  if (S.phase === 'lobby') bindLobby();
  else if (S.phase === 'final') bindFinal();
  else bindGame();
  updateLive();
}

function bindPlayers() {
  document.querySelectorAll('[data-kick]').forEach((b) => b.onclick = async () => (await ask('Remover este jogador da sala?', 'Remover')) && emit('kick', { pid: b.dataset.kick }));
}

/** Atualiza só o que muda sem trocar de tela (lista de jogadores, progresso). */
function updateLive() {
  const pl = $('#players');
  if (pl) { pl.innerHTML = playersHTML(); bindPlayers(); }
  const pr = $('#progress');
  if (pr && S.game?.progress) pr.textContent = `${S.game.progress.done} de ${S.game.progress.total} já responderam`;
  const tl = $('#chainLive');
  if (tl && S.game?.chain) tl.innerHTML = chainHTML();
}

setInterval(() => {
  const g = S?.game;
  const bar = $('#timerBar');
  if (!g || !g.deadline || !bar) return;
  const left = Math.max(0, g.deadline - (Date.now() + offset));
  const total = S.settings.phaseSec * 1000;
  bar.style.width = Math.min(100, (left / total) * 100) + '%';
  bar.parentElement.classList.toggle('hurry', left < 10000);
  $('#timerTxt').textContent = Math.ceil(left / 1000) + 's';
}, 250);

function share() {
  const url = location.origin + location.pathname + '?sala=' + S.code;
  const txt = `Bora jogar DESAFIO INVERTIDO! 🎙️🔄 Entra na minha sala: ${url} (código ${S.code})`;
  if (navigator.share) { navigator.share({ title: 'Desafio Invertido', text: txt, url }).catch(() => {}); return; }
  navigator.clipboard?.writeText(url).then(() => toast('Link copiado!'), () => toast(url));
}

// ---- lobby

function lobbyHTML() {
  const url = location.origin + location.pathname + '?sala=' + S.code;
  const wa = 'https://wa.me/?text=' + encodeURIComponent(`Bora jogar DESAFIO INVERTIDO! 🎙️🔄 Entra na minha sala: ${url}`);
  const s = S.settings;
  const n = S.players.filter((p) => p.connected).length;
  const min = S.modes[S.mode].min;
  return `
  <section class="lobby">
    <div class="card invite">
      <div class="small">Código da sala</div>
      <div class="big-code">${S.code}</div>
      <div class="row">
        <a class="btn wa" href="${wa}" target="_blank" rel="noopener">Chamar no WhatsApp</a>
        <button class="btn ghost" id="copyBtn">Copiar link</button>
      </div>
      ${Mascote.html('oi')}
    </div>

    <h2 class="h">Escolha o <span class="cor">modo</span>${S.isHost ? '' : '<small>O anfitrião escolhe o modo.</small>'}</h2>
    <div class="modes">
      ${Object.entries(S.modes).map(([k, m]) => `
        <button class="mode mode-${MODE_INFO[k].color} ${S.mode === k ? 'on' : ''}" data-mode="${k}" ${S.isHost ? '' : 'disabled'}>
          <span class="mi">${ICON[k]}</span>
          <span class="mt">${esc(m.name)}</span>
          <span class="md">${esc(MODE_INFO[k].desc)}</span>
        </button>`).join('')}
    </div>

    <h2 class="h">De onde vêm as <span class="cor">palavras</span></h2>
    <div class="modes">
      <button class="mode ${s.free ? '' : 'on'}" data-free="0" ${S.isHost ? '' : 'disabled'}><span class="mi">${ICON.reverse}</span><span class="mt">Sorteadas</span><span class="md">O jogo sorteia palavras, frases e trava-línguas.</span></button>
      <button class="mode ${s.free ? 'on' : ''}" data-free="1" ${S.isHost ? '' : 'disabled'}><span class="mi">${ICON.dub}</span><span class="mt">Tema livre</span><span class="md">Sai um tema (ex.: comida) e quem grava escreve a própria palavra, tipo "batata", e fala.</span></button>
    </div>
    ${s.free ? `<div class="card" style="margin-top:12px"><label class="lbl">Tema</label>
      <select id="themeSel" ${S.isHost ? '' : 'disabled'}><option value="">Sortear um tema a cada rodada</option>${(S.themes || []).map((t) => `<option ${s.theme === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>` : ''}

    ${S.isHost ? `
    <details class="card settings">
      <summary>Configurar partida</summary>
      <div class="grid">
        <label>Voltas<select data-set="rounds">${[1, 2, 3].map((v) => `<option ${s.rounds === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Gravação máx. (s)<select data-set="recordSec">${[5, 8, 10, 12, 15].map((v) => `<option ${s.recordSec === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Tempo por fase (s)<select data-set="phaseSec">${[30, 45, 60, 90, 120].map((v) => `<option ${s.phaseSec === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Acertar palavra<input type="number" data-pt="word" value="${s.points.word}" min="0" max="1000"></label>
        <label>Acertar frase<input type="number" data-pt="phrase" value="${s.points.phrase}" min="0" max="1000"></label>
        <label>Bônus 1º a acertar<input type="number" data-pt="first" value="${s.points.first}" min="0" max="1000"></label>
        <label>Participação<input type="number" data-pt="participation" value="${s.points.participation}" min="0" max="1000"></label>
        <label>Por quem entendeu você<input type="number" data-pt="speaker" value="${s.points.speaker}" min="0" max="1000"></label>
      </div>
    </details>
    <button class="btn primary big" id="startBtn" ${n < min ? 'disabled' : ''}>
      ${n < min ? `Esperando jogadores (${n}/${min})` : `Começar partida ${ICON.arrow}`}
    </button>` : `<div class="card wait-host">${Mascote.html('frente')}<div><div class="dots"><i></i><i></i><i></i></div><p style="margin-top:10px">Esperando o anfitrião começar a partida.</p></div></div>`}
  </section>`;
}

function bindLobby() {
  $('#copyBtn').onclick = () => {
    const url = location.origin + location.pathname + '?sala=' + S.code;
    navigator.clipboard?.writeText(url).then(() => toast('Link copiado!'), () => toast(url));
  };
  document.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => emit('setMode', { mode: b.dataset.mode }));
  document.querySelectorAll('[data-free]').forEach((b) => b.onclick = () => emit('setSettings', { free: b.dataset.free === '1' }));
  const ts = $('#themeSel'); if (ts) ts.onchange = () => emit('setSettings', { theme: ts.value });
  document.querySelectorAll('[data-set]').forEach((el) => el.onchange = () => emit('setSettings', { [el.dataset.set]: el.value }));
  document.querySelectorAll('[data-pt]').forEach((el) => el.onchange = () => emit('setSettings', { points: { [el.dataset.pt]: el.value } }));
  const st = $('#startBtn');
  if (st) st.onclick = async () => {
    // pede o microfone já no começo (no iPhone precisa ser num toque)
    st.disabled = true;
    await emit('start');
    st.disabled = false;
  };
  const det = $('.settings');
  if (det) {
    det.open = sessionStorage.getItem('di_set_open') === '1';
    det.ontoggle = () => sessionStorage.setItem('di_set_open', det.open ? '1' : '0');
  }
}

// ---- partida

function effectBadge(name) {
  if (!name) return '';
  if (name === 'mystery') return '<span class="fx">❓ efeito surpresa</span>';
  const fx = Audio2.EFFECTS[name];
  return fx ? `<span class="fx">${fx.icon} ${esc(fx.label)}</span>` : '';
}

/** Tema livre: cartão com o tema e o campo para escrever a própria palavra. */
function freeHTML(theme, title = 'Tema livre') {
  return `<div class="secret free"><img class="adesivo" src="img/m/adesivo-cronometro.webp" alt="" width="295" height="360">
    <div class="small">${esc(title)}</div><div class="secret-text">${esc(theme)}</div>
    <input id="freeText" maxlength="60" autocomplete="off" placeholder="Escreva sua palavra (ex.: batata)"></div>`;
}
/** Lê a palavra do tema livre antes de enviar. Devolve null (e avisa) se estiver vazia. */
function freeText() {
  const el = $('#freeText');
  if (!el) return undefined;
  const t = el.value.trim();
  if (t.length < 2) { toast('Escreva a palavra que você falou.'); el.focus(); return null; }
  return t;
}
const sendRecord = async (p) => {
  const text = freeText();
  if (text === null) return { ok: false };
  return emit('record', { ...p, text });
};

function secretHTML(sec, title = 'Sua frase secreta') {
  if (!sec?.text) return '';
  return `<div class="secret"><img class="adesivo" src="img/m/adesivo-cronometro.webp" alt="" width="295" height="360"><div class="small">${esc(title)}</div><div class="secret-text">“${esc(sec.text)}”</div></div>`;
}

function waitingHTML(text) {
  return `<div class="card waiting">${Mascote.html('frente')}<p>${text}</p><div class="eq">${'<i></i>'.repeat(5)}</div><div class="small" id="progress"></div></div>`;
}

function hostBar() {
  if (!S.isHost) return '';
  const g = S.game;
  return `<div class="host-bar">
    ${g.phase === 'reveal'
      ? `<button class="btn primary" id="nextBtn">${g.roundNum >= g.totalRounds ? 'Ver resultado final' : 'Próxima rodada'} ${ICON.arrow}</button>`
      : '<button class="btn ghost small" id="skipBtn">Pular fase</button>'}
    <button class="btn ghost small" id="endBtn">Encerrar partida</button>
  </div>`;
}

function gameHTML() {
  const g = S.game;
  if (g.mode === 'telephone') return telephoneHTML() + hostBar();
  const speaker = player(g.speakerId);

  if (g.phase === 'reveal') return revealHTML() + hostBar();

  if (g.phase === 'record') {
    if (g.isSpeaker) {
      const tips = {
        reverse: 'Grave falando normalmente. Os outros vão ouvir <b>de trás para frente</b>.',
        guess: 'Grave falando do jeito normal. Os outros vão tentar escrever o que você disse.',
        dub: 'Interprete! O sistema vai aplicar a voz de verdade no seu áudio.',
        whatword: 'Fale a palavra normalmente. O sistema vai distorcer o áudio antes de mandar.',
      };
      return `<section class="stage">
        <div class="turn">🎙️ Sua vez de gravar!</div>
        ${g.secret.free ? freeHTML(g.secret.theme, 'Tema · só você vê o que escrever') : secretHTML(g.secret, g.mode === 'reverse' ? 'Fale isto' : 'Frase secreta (só você vê)')}
        ${g.mode === 'dub' ? `<div class="center">Voz: ${effectBadge(g.effect)}</div>` : ''}
        ${g.mode === 'whatword' ? `<div class="center">Efeito que vão ouvir: ${effectBadge(g.effect)}</div>` : ''}
        <p class="tip">${tips[g.mode]}</p>
        ${g.rerolls > 0 && !(g.secret.free && S.settings.theme) ? `<button class="btn link" id="rerollBtn">Trocar ${g.secret.free ? 'tema' : g.secret.type === 'word' ? 'palavra' : 'frase'} (${g.rerolls})</button>` : ''}
        <div id="recBox"></div>
      </section>` + hostBar();
    }
    return `<section class="stage">
      <div class="turn">${speaker.avatar} ${esc(speaker.name)} está gravando...</div>
      ${g.mode === 'dub' ? `<div class="center">Voz sorteada: ${effectBadge(g.effect)}</div>` : ''}
      ${waitingHTML('Prepare os ouvidos! 👂')}
    </section>` + hostBar();
  }

  // Áudio invertido: imitar o som invertido, depois adivinhar
  if (g.mode === 'reverse' && g.phase === 'imitate') {
    if (g.isSpeaker) return `<section class="stage"><div class="turn">Todo mundo está imitando o seu áudio invertido 😂</div>${waitingHTML('Aguarde a revelação...')}</section>` + hostBar();
    if (!g.imitated) {
      return `<section class="stage">
        <div class="turn">🔄 Ouça o áudio invertido de ${esc(speaker.name)}</div>
        <div class="center">${playBtn(g.audio, 'Ouvir invertido', 'big')}</div>
        <p class="tip">Agora <b>imite exatamente o som</b> que você ouviu. Sua gravação vai ser invertida de novo, e talvez vire a palavra original!</p>
        <div id="recBox"></div>
      </section>` + hostBar();
    }
    if (!g.answered) {
      return `<section class="stage">
        <div class="turn">🧐 Sua imitação, desinvertida:</div>
        <div class="center">${playBtn(g.myImitationReversed, 'Ouvir minha imitação ao contrário', 'big')}</div>
        <div class="center">${playBtn(g.audio, 'Ouvir o original invertido de novo')}</div>
        ${answerFormHTML('Então... qual era a palavra/frase?')}
      </section>` + hostBar();
    }
    return `<section class="stage">${waitingHTML('Resposta enviada! Esperando os outros...')}</section>` + hostBar();
  }

  // Responder: guess / dub / whatword
  if (g.isSpeaker) {
    return `<section class="stage"><div class="turn">Seu áudio foi enviado! 🚀</div>
      <div class="center">${playBtn(g.audio, 'Ouvir como os outros estão ouvindo')}</div>
      ${waitingHTML('Os outros estão tentando entender...')}</section>` + hostBar();
  }
  if (g.answered) return `<section class="stage">${waitingHTML('Resposta enviada! Esperando os outros...')}</section>` + hostBar();
  const titles = {
    guess: `👂 O que ${esc(speaker.name)} disse?`,
    dub: `🎭 Dublagem de ${esc(speaker.name)}`,
    whatword: '❓ Que palavra é essa?',
  };
  return `<section class="stage">
    <div class="turn">${titles[g.mode]}</div>
    ${g.mode === 'dub' ? `<div class="center">${effectBadge(g.effect)}</div>` : ''}
    <div class="center">${playBtn(g.audio, 'Ouvir', 'big')}</div>
    ${answerFormHTML(g.mode === 'dub' ? 'O que foi dito?' : 'Escreva o que você entendeu', g.mode === 'dub')}
  </section>` + hostBar();
}

function answerFormHTML(label, stars = false) {
  return `<form class="card answer" id="answerForm">
    <label class="lbl">${esc(label)}</label>
    <input id="answerText" maxlength="160" autocomplete="off" placeholder="Digite aqui...">
    ${stars ? `<label class="lbl">Nota para a interpretação</label>
      <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" class="${n <= 4 ? 'on' : ''}">★</button>`).join('')}</div>` : ''}
    <button class="btn primary big">Enviar resposta</button>
  </form>`;
}

function bindGame() {
  const g = S.game;
  const n = $('#nextBtn'); if (n) n.onclick = () => emit('next');
  const sk = $('#skipBtn'); if (sk) sk.onclick = async () => (await ask('Encerrar esta fase agora?', 'Pular')) && emit('next');
  const en = $('#endBtn'); if (en) en.onclick = async () => (await ask('Encerrar a partida e voltar ao lobby?', 'Encerrar')) && emit('lobby');
  const rr = $('#rerollBtn'); if (rr) rr.onclick = () => emit('reroll');
  const seq = $('#playAll'); if (seq) seq.onclick = () => playSequence([...document.querySelectorAll('.reveal .play')]);

  const box = $('#recBox');
  if (box) {
    if (g.mode === 'telephone') {
      mountRecorder(box, {
        process: (x) => ({ audio: x, previews: [['Ouvir minha gravação', x]] }),
        onSend: sendRecord,
      });
    } else if (g.phase === 'record') {
      mountRecorder(box, {
        process: (x) => {
          if (g.mode === 'reverse') { const r = Audio2.reverse(x); return { audio: r, original: x, previews: [['Como os outros vão ouvir (invertido)', r], ['Original', x]] }; }
          if (g.mode === 'dub' || g.mode === 'whatword') { const fx = Audio2.applyEffect(x, g.effect); return { audio: fx, original: x, previews: [['Com o efeito', fx], ['Original', x]] }; }
          return { audio: x, previews: [['Ouvir minha gravação', x]] };
        },
        onSend: sendRecord,
      });
    } else if (g.phase === 'imitate') {
      mountRecorder(box, {
        hint: 'Toque e imite o som invertido!',
        process: (x) => { const r = Audio2.reverse(x); return { audio: x, original: r, previews: [['Minha imitação', x], ['Minha imitação ao contrário', r]] }; },
        onSend: sendRecord,
      });
    }
  }

  const f = $('#answerForm');
  if (f) {
    let rating = 4;
    f.querySelectorAll('[data-star]').forEach((b) => b.onclick = () => {
      rating = +b.dataset.star;
      f.querySelectorAll('[data-star]').forEach((x) => x.classList.toggle('on', +x.dataset.star <= rating));
    });
    f.onsubmit = async (e) => {
      e.preventDefault();
      const text = $('#answerText').value.trim();
      if (!text && !(await ask('Enviar sem resposta?', 'Enviar'))) return;
      f.querySelector('button.primary').disabled = true;
      const r = await emit('answer', { text, rating });
      if (!r.ok) f.querySelector('button.primary').disabled = false;
    };
    setTimeout(() => $('#answerText')?.focus({ preventScroll: true }), 300);
  }
}

// ---- revelação (modos com quem grava)

const VERDICT = { first: ['🥇 primeiro a acertar!', 'ok'], right: ['✅ acertou', 'ok'], close: ['🤏 quase', 'mid'], wrong: ['❌ errou', 'bad'] };

function revealHTML() {
  const g = S.game;
  const sp = player(g.speakerId);
  const res = g.results?.list || [];
  const items = [];
  if (g.skippedRound) {
    return `<section class="stage reveal"><div class="turn">⏰ ${esc(sp.name)} não gravou a tempo</div>
      ${g.secret ? secretHTML(g.secret, 'Era') : ''}</section>`;
  }
  if (g.mode === 'reverse') {
    items.push(`<div class="rv-step"><div class="rv-h">1. O que vocês ouviram (invertido)</div>${playBtn(g.audio, sp.name + ' ao contrário')}</div>`);
    if (g.imitations?.length) {
      items.push(`<div class="rv-step"><div class="rv-h">2. As imitações, desinvertidas 🤣</div>
        ${g.imitations.map((im) => `<div class="rv-item">${chip(im.pid)}${playBtn(im.reversed || im.audio, 'Ouvir')}</div>`).join('')}</div>`);
    }
    items.push(`<div class="rv-step"><div class="rv-h">3. O original</div>${playBtn(g.original, 'Áudio original de ' + sp.name)}</div>`);
  } else {
    items.push(`<div class="rv-step"><div class="rv-h">O áudio ${g.effect && g.effect !== 'mystery' ? effectBadge(g.effect) : ''}</div>
      ${playBtn(g.audio, g.mode === 'guess' ? 'Ouvir de novo' : 'Com efeito')}
      ${g.original && g.original !== g.audio ? playBtn(g.original, 'Sem efeito (original)') : ''}</div>`);
  }
  const mine = res.find((x) => x.pid === S.me.id);
  const feliz = g.speakerId === S.me.id || (mine && (mine.verdict === 'first' || mine.verdict === 'right'));
  return `<section class="stage reveal">
    <div class="turn">Revelação</div>
    <div class="rv-head">${Mascote.html('oi', '', { feliz })}${secretHTML(g.secret, sp.name + ' falou')}</div>
    <button class="btn secondary" id="playAll">Tocar tudo em sequência ${ICON.arrow}</button>
    ${items.join('')}
    <div class="rv-step"><div class="rv-h">Respostas</div>
      ${res.length ? res.map((x) => `
        <div class="answer-row v-${VERDICT[x.verdict][1]}">
          ${chip(x.pid)}<span class="ans">“${esc(x.text || '...')}”</span>
          <span class="verdict">${VERDICT[x.verdict][0]}${x.rating ? ' · ' + '★'.repeat(x.rating) : ''}</span>
          <span class="pts">+${x.points}</span>
        </div>`).join('') : '<p class="small">Ninguém respondeu.</p>'}
      <div class="answer-row speaker">${chip(g.speakerId)}<span class="ans">quem gravou${g.avgRating ? ` · média ${String(g.avgRating).replace('.', ',')} ★` : ''}</span><span class="pts">+${g.results?.speakerPoints || 0}</span></div>
    </div>
  </section>`;
}

// ---- telefone sem fio

function chainHTML() {
  const g = S.game;
  return g.chain.map((pid, i) => {
    const cls = i < g.step ? 'done' : i === g.step && g.phase === 'chain' ? 'now' : 'next';
    return `<div class="ch ${cls}"><span class="av">${player(pid).avatar}</span><span>${esc(player(pid).name)}</span></div>${i < g.chain.length - 1 ? '<span class="arrow">→</span>' : ''}`;
  }).join('');
}

function telephoneHTML() {
  const g = S.game;
  if (g.phase === 'reveal') {
    const steps = [`<div class="tl-card first"><div class="small">Frase original</div><div class="secret-text">“${esc(g.secret.text)}”</div></div>`];
    g.entries.forEach((e, i) => steps.push(`<div class="tl-card"><div class="tl-n">${i + 1}</div>${chip(e.pid)}${playBtn(e.audio, 'Ouvir')}</div>`));
    steps.push(g.finalAnswer
      ? `<div class="tl-card last">${chip(g.finalAnswer.pid)}<div class="small">entendeu:</div><div class="secret-text">“${esc(g.finalAnswer.text || '...')}”</div></div>`
      : '<div class="tl-card last"><div class="small">O último não escreveu a tempo 😅</div></div>');
    const pts = g.results.list.map((x) => `${chip(x.pid)} <b>+${x.points}</b>`).join(' ');
    return `<section class="stage reveal tel">
      <div class="turn">Como a mensagem chegou</div>
      <div class="similar"><div class="meter"><i style="width:${g.similarity}%"></i></div><b>${g.similarity}%</b> da frase original preservada</div>
      <button class="btn secondary" id="playAll">Tocar a corrente inteira ${ICON.arrow}</button>
      <div class="timeline">${steps.join('<div class="tl-arrow">↓</div>')}</div>
      <div class="small center">${pts}</div>
    </section>`;
  }
  const live = `<div class="chain" id="chainLive">${chainHTML()}</div>`;
  if (!g.myTurn) {
    const cur = player(g.chain[g.step]);
    const mine = g.chain.indexOf(S.me.id);
    const msg = mine > g.step ? `Você é o ${mine + 1}º da corrente. Prepare-se!` : mine === -1 ? 'Você está assistindo esta rodada.' : 'Sua parte já foi! Aguarde a revelação 🍿';
    return `<section class="stage">${live}<div class="turn">${cur.avatar} ${esc(cur.name)} está ${g.step === g.chain.length - 1 && g.chain.length > 1 ? 'escrevendo' : 'gravando'}...</div>${waitingHTML(msg)}</section>`;
  }
  if (g.task === 'write') {
    return `<section class="stage">${live}
      <div class="turn">✍️ Você é o último!</div>
      <div class="center">${playBtn(g.listen, 'Ouvir a mensagem', 'big')}</div>
      ${answerFormHTML('Escreva a frase que você entendeu')}
    </section>`;
  }
  return `<section class="stage">${live}
    <div class="turn">🎙️ Sua vez!</div>
    ${g.secret?.free ? freeHTML(g.secret.theme, 'Tema · escreva a frase que vai começar a corrente') : g.secret ? secretHTML(g.secret, 'Grave esta frase') : `<div class="center">${playBtn(g.listen, 'Ouvir o que chegou até você', 'big')}</div><p class="tip">Repita <b>do jeito que você entendeu</b>. Você não vai ver o texto!</p>`}
    <div id="recBox"></div>
  </section>`;
}

// ---- final

function finalHTML() {
  const rank = [...S.players].sort((a, b) => b.score - a.score);
  const [a, b, c] = rank;
  const pod = (p, place, h) => p ? `<div class="pod p${place}"><div class="av">${p.avatar}</div><div class="nm">${esc(p.name)}</div><div class="bar" style="height:${h}px"><b>${place}º</b><span>${p.score}</span></div></div>` : '';
  return `<section class="final">
    <div class="confetti">${Array.from({ length: 28 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${-(i % 7) * 0.5}s"></i>`).join('')}</div>
    ${Mascote.html('pulo', '', { feliz: true })}
    <div class="champ">${esc(a?.name || '')} <span class="cor">venceu</span></div>
    <div class="podium">${pod(b, 2, 90)}${pod(a, 1, 130)}${pod(c, 3, 60)}</div>
    <ol class="rank">${rank.map((p) => `<li>${p.avatar} ${esc(p.name)} <b>${p.score} pts</b></li>`).join('')}</ol>
    ${S.isHost ? `<button class="btn primary big" id="againBtn">Jogar de novo ${ICON.arrow}</button>` : '<p class="center small">O anfitrião pode começar outra partida.</p>'}
  </section>`;
}

function bindFinal() {
  const b = $('#againBtn');
  if (b) b.onclick = () => emit('lobby');
}

document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const b = e.target.closest?.('.btn.primary:not(:disabled), .mode:not(:disabled), .play.big');
  document.querySelectorAll('[data-mascote]').forEach((m) => {
    if (m.closest('.final') || m.dataset.fixo) return;
    if (!m.dataset.inicial) m.dataset.inicial = m.querySelector('.rosto').classList.contains('is-feliz') ? '1' : '0';
    Mascote.feliz(m, !!b || m.dataset.inicial === '1');
  });
});

// liberar o microfone ao sair da aba por muito tempo não é necessário; o navegador cuida
render();
