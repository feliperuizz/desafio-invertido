/* Modo local: um celular só, passando de mão em mão. Roda todo no aparelho (sem sala, sem servidor durante o jogo).
   Quem grava vê o segredo; o grupo ouve junto; no fim alguém toca em quem acertou. */
'use strict';

const Local = (() => {
  const VOICES = ['robot', 'alien', 'monster', 'baby', 'deep', 'high', 'fast', 'slow', 'announcer', 'cartoon'];
  const MYSTERY = ['reverse', 'fast', 'slow', 'pitchup', 'pitchdown', 'distort', 'robot'];
  const PTS = { acerto: 100, quem: 30 };
  const FALLBACK = ['abacaxi', 'jacaré', 'pipoca', 'borboleta', 'helicóptero', 'o rato roeu a roupa do rei de roma'];
  let pools = null;
  let L = null; // estado do jogo local
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];

  async function loadWords() {
    if (pools) return;
    try { pools = await (await fetch('/api/words')).json(); } catch (e) { pools = {}; }
  }
  function pick(mode) {
    const pool = [...new Set(pools[mode] || pools.reverse || FALLBACK)];
    const fresh = pool.filter((w) => !L.used.has(w));
    const t = rnd(fresh.length ? fresh : pool);
    L.used.add(t);
    return t;
  }
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  function similarity(a, b) {
    a = norm(a); b = norm(b);
    if (!a && !b) return 1;
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return 1 - d[m][n] / Math.max(m, n);
  }

  // ------------------------------------------------------------------ telas
  const app = () => document.getElementById('app');
  function show(html, bind) {
    Audio2.stop();
    app().innerHTML = `<header class="top"><span class="code-pill">Modo <b>LOCAL</b></span>
      <div class="top-title">${L.phase === 'setup' ? 'Um celular só' : `${esc(MODE_NAMES[L.mode])} <em>· ${L.turn + 1}/${L.order.length}</em>`}</div>
      <button class="icon-btn" id="lxBtn" aria-label="Sair">${ICON.leave}</button></header>
      <main class="main" style="padding-top:24px">${html}</main>
      ${L.phase !== 'setup' ? `<aside class="players">${scoreHTML()}</aside>` : ''}`;
    document.getElementById('lxBtn').onclick = async () => { if (L.phase === 'setup' || await ask('Sair do jogo local?', 'Sair')) exit(); };
    bind?.();
    Mascote.acorda(app());
    idleBars(app());
    scrollTo(0, 0);
  }
  const scoreHTML = () => [...L.players].sort((a, b) => b.score - a.score).map((p) =>
    `<div class="pl"><span class="av">${p.avatar}</span><span class="nm">${esc(p.name)}</span><span class="st"></span><span class="sc">${p.score}</span></div>`).join('');
  const who = (i) => L.players[i];

  function start() {
    const prof = store.profile();
    L = { active: true, phase: 'setup', mode: 'reverse', free: false, theme: '', players: [], used: new Set(), turn: 0, order: [] };
    Local.active = true;
    const saved = JSON.parse(localStorage.getItem('di_local') || 'null');
    L.players = saved?.length ? saved.map((p) => ({ ...p, score: 0 })) : [{ name: prof.name || 'Jogador 1', avatar: prof.avatar || '🐶', score: 0 }, { name: 'Jogador 2', avatar: '🦊', score: 0 }];
    history.replaceState(null, '', location.pathname);
    loadWords();
    setup();
  }
  function exit() {
    Audio2.stop();
    L = null; Local.active = false;
    mainKey = '';
    render();
  }

  function setup() {
    L.phase = 'setup';
    show(`<section class="stage">
      <div class="turn">Quem vai <span class="cor">jogar</span></div>
      <p class="tip">Um celular só, passando de mão em mão. Mínimo 2 pessoas.</p>
      <div class="card">
        <div id="lpl" style="display:flex;flex-direction:column;gap:8px">${L.players.map((p, i) => `
          <div class="join-row"><button class="av-pick" data-av="${i}" style="width:52px;flex:none">${p.avatar}</button>
            <input data-nm="${i}" maxlength="18" value="${esc(p.name)}" style="text-transform:none;letter-spacing:0;text-align:left;font-family:var(--sans)">
            ${L.players.length > 2 ? `<button class="btn ghost" data-rm="${i}" aria-label="Remover" style="flex:none;padding:0 18px">✕</button>` : ''}</div>`).join('')}</div>
        ${L.players.length < 12 ? '<button class="btn ghost" id="addP" style="margin-top:12px;width:100%">+ Adicionar pessoa</button>' : ''}
      </div>
      <h2 class="h">Escolha o <span class="cor">modo</span></h2>
      <div class="modes">${Object.keys(MODE_INFO).map((k) => `
        <button class="mode ${L.mode === k ? 'on' : ''}" data-mode="${k}"><span class="mi">${ICON[k]}</span><span class="mt">${esc(MODE_NAMES[k])}</span><span class="md">${esc(LOCAL_DESC[k])}</span></button>`).join('')}</div>
      <h2 class="h">De onde vêm as <span class="cor">palavras</span></h2>
      <div class="modes">
        <button class="mode ${L.free ? '' : 'on'}" data-free="0"><span class="mi">${ICON.reverse}</span><span class="mt">Sorteadas</span><span class="md">O jogo sorteia palavras e frases.</span></button>
        <button class="mode ${L.free ? 'on' : ''}" data-free="1"><span class="mi">${ICON.dub}</span><span class="mt">Tema livre</span><span class="md">Sai um tema (ex.: comida) e quem grava escreve a própria palavra, tipo "batata", e fala.</span></button>
      </div>
      ${L.free ? `<div class="card"><label class="lbl">Tema</label><select id="themeSel"><option value="">Sortear um tema a cada vez</option>${(pools?.themes || []).map((t) => `<option ${L.theme === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>` : ''}
      <button class="btn primary big" id="goL">Começar ${ICON.arrow}</button>
    </section>`, () => {
      const sync = () => document.querySelectorAll('[data-nm]').forEach((el) => { L.players[+el.dataset.nm].name = el.value.trim() || `Jogador ${+el.dataset.nm + 1}`; });
      document.querySelectorAll('[data-av]').forEach((b) => b.onclick = () => {
        sync(); const p = L.players[+b.dataset.av]; p.avatar = AVATARS[(AVATARS.indexOf(p.avatar) + 1) % AVATARS.length]; setup();
      });
      document.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { sync(); L.players.splice(+b.dataset.rm, 1); setup(); });
      const add = document.getElementById('addP');
      if (add) add.onclick = () => { sync(); const used = L.players.map((p) => p.avatar); L.players.push({ name: `Jogador ${L.players.length + 1}`, avatar: AVATARS.find((a) => !used.includes(a)) || '🙂', score: 0 }); setup(); };
      document.querySelectorAll('[data-free]').forEach((b) => b.onclick = async () => { sync(); L.free = b.dataset.free === '1'; await loadWords(); setup(); });
      const ts = document.getElementById('themeSel'); if (ts) ts.onchange = () => { L.theme = ts.value; };
      document.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { sync(); L.mode = b.dataset.mode; setup(); });
      document.getElementById('goL').onclick = async () => {
        sync();
        localStorage.setItem('di_local', JSON.stringify(L.players.map(({ name, avatar }) => ({ name, avatar }))));
        await loadWords();
        L.phase = 'game';
        L.players.forEach((p) => { p.score = 0; });
        L.used.clear();
        if (L.mode === 'telephone') { L.order = [0]; L.turn = 0; telephoneStart(); }
        else { L.order = L.players.map((_, i) => i); L.turn = 0; turnStart(); }
      };
    });
  }

  /** Tela de "passe o celular": esconde o segredo até a pessoa certa tocar. */
  function passTo(i, text, next) {
    const p = who(i);
    show(`<section class="stage">
      <div class="card waiting">${Mascote.html('oi')}<p>Passe o celular para<br><span class="cor">${p.avatar} ${esc(p.name)}</span></p>
        <div class="small" style="margin-bottom:18px">${text}</div>
        <button class="btn primary big" id="me">Sou eu, pode mostrar ${ICON.arrow}</button></div>
    </section>`, () => { document.getElementById('me').onclick = next; });
  }

  // ------------------------------------------------------------------ modos com quem grava
  function turnStart() {
    const sp = L.order[L.turn];
    L.round = {
      speaker: sp, secret: L.free ? '' : pick(L.mode), theme: L.free ? (L.theme || rnd(pools.themes || ['Comida'])) : null,
      effect: L.mode === 'dub' ? rnd(VOICES) : L.mode === 'whatword' ? rnd(MYSTERY) : null,
      audio: null, original: null, rerolls: 2,
    };
    passTo(sp, 'Os outros não podem olhar a tela agora.', recordScreen);
  }

  function recordScreen() {
    const r = L.round, p = who(r.speaker);
    const tips = {
      reverse: 'Fale normalmente. O grupo vai ouvir <b>de trás para frente</b>.',
      guess: 'Fale do jeito normal, rápido se quiser dificultar.',
      dub: 'Interprete! A voz de verdade é aplicada no seu áudio.',
      whatword: 'Fale a palavra normal. O áudio sai distorcido.',
    };
    show(`<section class="stage">
      <div class="turn">${p.avatar} Sua vez de gravar</div>
      ${r.theme ? freeHTML(r.theme, 'Tema · só você vê o que escrever') : secretHTML({ text: r.secret }, 'Só você vê')}
      ${r.effect ? `<div class="center">${L.mode === 'dub' ? 'Voz' : 'Efeito'}: ${effectBadge(r.effect)}</div>` : ''}
      <p class="tip">${tips[L.mode]}</p>
      ${r.rerolls && !(r.theme && L.theme) ? `<div class="center"><button class="btn link" id="rr">Trocar (${r.rerolls})</button></div>` : ''}
      <div id="recBox"></div>
    </section>`, () => {
      const rr = document.getElementById('rr');
      if (rr) rr.onclick = () => { r.rerolls--; if (r.theme) r.theme = L.theme || rnd(pools.themes); else r.secret = pick(L.mode); recordScreen(); };
      mountRecorder(document.getElementById('recBox'), {
        maxSec: 10,
        process: (x) => {
          if (L.mode === 'reverse') { const v = Audio2.reverse(x); return { audio: v, original: x, previews: [['Como vão ouvir (invertido)', v], ['Original', x]] }; }
          if (r.effect) { const fx = Audio2.applyEffect(x, r.effect); return { audio: fx, original: x, previews: [['Com o efeito', fx], ['Original', x]] }; }
          return { audio: x, original: x, previews: [['Minha gravação', x]] };
        },
        onSend: async (res) => {
          if (r.theme) { const t = freeText(); if (!t) return { ok: false }; r.secret = t; }
          r.audio = Audio2.decodeWav(res.audio.buffer || res.audio);
          r.original = res.original ? Audio2.decodeWav(res.original.buffer || res.original) : r.audio;
          listenScreen();
          return { ok: true };
        },
      });
    });
  }

  function listenScreen() {
    const r = L.round, p = who(r.speaker);
    const t = r.theme ? `Tema: ${r.theme}` : { reverse: 'Ouçam o áudio invertido', guess: `O que ${p.name} disse?`, dub: 'Que dublagem é essa?', whatword: 'Que palavra é essa?' }[L.mode];
    show(`<section class="stage">
      <div class="turn">${esc(t)}</div>
      <p class="tip">Coloquem o celular no meio e ouçam juntos. Pode repetir quantas vezes quiserem. Falem o palpite em voz alta.</p>
      <div class="center">${playBtn(r.audio, 'Ouvir', 'big')}</div>
      ${L.mode === 'reverse' ? `<div class="card"><label class="lbl">Desafio extra</label>
        <p class="small" style="margin-bottom:14px">Alguém imita o som invertido; a imitação é invertida de novo e pode virar a palavra.</p>
        <div id="recBox"></div><div id="imits" class="previews" style="margin-top:14px"></div></div>` : ''}
      <button class="btn primary big" id="rv">Revelar ${ICON.arrow}</button>
    </section>`, () => {
      document.getElementById('rv').onclick = reveal;
      const box = document.getElementById('recBox');
      if (box) {
        const mount = () => mountRecorder(box, {
          maxSec: 10, hint: 'Toque e imite o som invertido',
          process: (x) => { const v = Audio2.reverse(x); return { audio: x, previews: [['Imitação desinvertida', v]] }; },
          onSend: async (res) => {
            const x = Audio2.decodeWav(res.audio.buffer || res.audio);
            const el = document.getElementById('imits');
            el.insertAdjacentHTML('beforeend', playBtn(Audio2.reverse(x), `Imitação ${el.children.length + 1} desinvertida`));
            idleBars(el);
            mount();
            return { ok: true };
          },
        });
        mount();
      }
    });
  }

  function reveal() {
    const r = L.round, sp = who(r.speaker);
    const hit = new Set();
    show(`<section class="stage reveal">
      <div class="turn">Revelação</div>
      <div class="rv-head">${Mascote.html('oi', '', { feliz: true })}${secretHTML({ text: r.secret }, sp.name + ' falou')}</div>
      <div class="rv-step"><div class="rv-h">Os áudios ${r.effect ? effectBadge(r.effect) : ''}</div>
        ${playBtn(r.audio, L.mode === 'guess' ? 'Ouvir de novo' : 'Como vocês ouviram')}
        ${r.original !== r.audio ? playBtn(r.original, 'Original') : ''}</div>
      <div class="rv-step"><div class="rv-h">Quem acertou? Toque nos nomes</div>
        <div class="row" style="justify-content:flex-start">${L.players.map((p, i) => i === r.speaker ? '' :
          `<button class="btn ghost small" data-hit="${i}">${p.avatar} ${esc(p.name)}</button>`).join('')}</div>
        <p class="small">Acerto vale ${PTS.acerto}. Quem gravou ganha ${PTS.quem} por pessoa que entendeu.</p></div>
      <button class="btn primary big" id="nx">${L.turn + 1 >= L.order.length ? 'Ver resultado' : 'Próximo'} ${ICON.arrow}</button>
    </section>`, () => {
      document.querySelectorAll('[data-hit]').forEach((b) => b.onclick = () => {
        const i = +b.dataset.hit;
        hit.has(i) ? hit.delete(i) : hit.add(i);
        b.classList.toggle('secondary', hit.has(i)); b.classList.toggle('ghost', !hit.has(i));
      });
      document.getElementById('nx').onclick = () => {
        hit.forEach((i) => { L.players[i].score += PTS.acerto; });
        sp.score += hit.size * PTS.quem;
        L.turn++;
        L.turn >= L.order.length ? final() : turnStart();
      };
    });
  }

  // ------------------------------------------------------------------ telefone sem fio
  function telephoneStart() {
    L.chain = { phrase: L.free ? '' : pick('telephone'), theme: L.free ? (L.theme || rnd(pools.themes || ['Comida'])) : null, entries: [] };
    L.order = L.players.map((_, i) => i);
    L.turn = 0;
    passTo(0, 'Só você vai ver a frase.', telRecord);
  }
  function telRecord() {
    const i = L.turn, p = who(i), c = L.chain, prev = c.entries[c.entries.length - 1];
    const last = i === L.players.length - 1;
    if (last) {
      return show(`<section class="stage">
        <div class="turn">${p.avatar} Você é o último</div>
        <div class="center">${playBtn(prev.audio, 'Ouvir a mensagem', 'big')}</div>
        <form class="card answer" id="af"><label class="lbl">Escreva a frase que você entendeu</label>
          <input id="at" maxlength="160" autocomplete="off" placeholder="Digite aqui..."><button class="btn primary big">Revelar ${ICON.arrow}</button></form>
      </section>`, () => {
        document.getElementById('af').onsubmit = (e) => { e.preventDefault(); c.final = document.getElementById('at').value.trim(); telReveal(); };
      });
    }
    show(`<section class="stage">
      <div class="turn">${p.avatar} Sua vez</div>
      ${prev ? `<div class="center">${playBtn(prev.audio, 'Ouvir o que chegou até você', 'big')}</div><p class="tip">Repita <b>do jeito que você entendeu</b>.</p>` : c.theme ? freeHTML(c.theme, 'Tema · escreva a frase que vai começar a corrente') : secretHTML({ text: c.phrase }, 'Grave esta frase')}
      <div id="recBox"></div>
    </section>`, () => {
      mountRecorder(document.getElementById('recBox'), {
        maxSec: 12,
        process: (x) => ({ audio: x, previews: [['Minha gravação', x]] }),
        onSend: async (res) => {
          if (c.theme && !c.entries.length) { const t = freeText(); if (!t) return { ok: false }; c.phrase = t; }
          c.entries.push({ pid: i, audio: Audio2.decodeWav(res.audio.buffer || res.audio) });
          L.turn++;
          passTo(L.turn, L.turn === L.players.length - 1 ? 'Você vai ouvir e escrever.' : 'Você vai ouvir e repetir. Nada de olhar a tela antes.', telRecord);
          return { ok: true };
        },
      });
    });
  }
  function telReveal() {
    const c = L.chain;
    const sim = Math.round(similarity(c.phrase, c.final) * 100);
    const pts = Math.round(sim * 1.5);
    L.players.forEach((p) => { p.score += pts; });
    L.turn = L.order.length - 1;
    const steps = [`<div class="tl-card first"><div class="small">Frase original</div><div class="secret-text">“${esc(c.phrase)}”</div></div>`];
    c.entries.forEach((e, n) => steps.push(`<div class="tl-card"><div class="tl-n">${n + 1}</div><span class="pchip"><span class="av">${who(e.pid).avatar}</span>${esc(who(e.pid).name)}</span>${playBtn(e.audio, 'Ouvir')}</div>`));
    const lp = who(L.players.length - 1);
    steps.push(`<div class="tl-card last"><span class="pchip"><span class="av">${lp.avatar}</span>${esc(lp.name)}</span><div class="small">entendeu:</div><div class="secret-text">“${esc(c.final || '...')}”</div></div>`);
    show(`<section class="stage reveal tel">
      <div class="turn">Como a mensagem chegou</div>
      <div class="similar"><div class="meter"><i style="width:${sim}%"></i></div><b>${sim}%</b> da frase preservada · todos ganham +${pts}</div>
      <div class="timeline">${steps.join('<div class="tl-arrow">↓</div>')}</div>
      <div class="row"><button class="btn secondary" id="again">Outra corrente</button><button class="btn primary" id="fim">Ver resultado ${ICON.arrow}</button></div>
    </section>`, () => {
      document.getElementById('again').onclick = () => { L.players.push(L.players.shift()); telephoneStart(); };
      document.getElementById('fim').onclick = final;
    });
  }

  // ------------------------------------------------------------------ final
  function final() {
    L.phase = 'final';
    const rank = [...L.players].sort((a, b) => b.score - a.score);
    const [a, b, c] = rank;
    const pod = (p, place, h) => p ? `<div class="pod p${place}"><div class="av">${p.avatar}</div><div class="nm">${esc(p.name)}</div><div class="bar" style="height:${h}px"><b>${place}º</b><span>${p.score}</span></div></div>` : '';
    show(`<section class="final">
      <div class="confetti">${Array.from({ length: 28 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${-(i % 7) * 0.5}s"></i>`).join('')}</div>
      ${Mascote.html('pulo', '', { feliz: true })}
      <div class="champ">${esc(a.name)} <span class="cor">venceu</span></div>
      <div class="podium">${pod(b, 2, 90)}${pod(a, 1, 130)}${pod(c, 3, 60)}</div>
      <ol class="rank">${rank.map((p) => `<li>${p.avatar} ${esc(p.name)} <b>${p.score} pts</b></li>`).join('')}</ol>
      <button class="btn primary big" id="again">Jogar de novo ${ICON.arrow}</button>
    </section>`, () => { document.getElementById('again').onclick = setup; });
  }

  const LOCAL_DESC = {
    reverse: 'Um grava, o grupo ouve de trás para frente e tenta adivinhar. Dá para imitar e desinverter.',
    telephone: 'A frase passa de mão em mão só por áudio. No fim, vejam como ela mudou.',
    guess: 'Um fala uma frase ou trava-língua. Quem entender primeiro grita.',
    dub: 'Grave com uma voz maluca de verdade e o grupo adivinha o que foi dito.',
    whatword: 'A palavra sai distorcida. Quem descobre primeiro?',
  };

  return { start, active: false };
})();
