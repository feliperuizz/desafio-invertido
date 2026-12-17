/* O mascote apresentador: a imagem vem com a tela apagada e a cara é desenhada em código por cima, encaixada nos
   quatro cantos da tela de cada pose por uma matriz afim. Os olhos seguem o cursor numa curva só (~63% do caminho a
   cada 0,2 s), ele pisca a cada 3,6–7,2 s e a única expressão é a feliz (olhos em arco, sorriso 12% maior).
   As telas são refeitas a cada render; um laço só cuida de todas as caras que estão no documento. */
'use strict';

const Mascote = (() => {
  // cantos da tela de cada pose, em frações da imagem: sup. esq., sup. dir., inf. dir., inf. esq.
  const TELAS = {
    heroi: { se: [0.4091, 0.0602], sd: [0.823, 0.1186], id: [0.5962, 0.7271], ie: [0.2052, 0.6653] },
    frente: { se: [0.2372, 0.0377], sd: [0.7578, 0.0368], id: [0.7578, 0.7045], ie: [0.2412, 0.7048] },
    oi: { se: [0.3139, 0.0368], sd: [0.7906, 0.0376], id: [0.7906, 0.7044], ie: [0.3114, 0.7044] },
    cintura: { se: [0.2357, 0.0384], sd: [0.7625, 0.0358], id: [0.7625, 0.7063], ie: [0.2388, 0.7074] },
    pulo: { se: [0.3394, 0.0277], sd: [0.7365, 0.066], id: [0.647, 0.6968], ie: [0.2508, 0.6564] },
  };
  const IMG = {
    oi: ['img/m/mascote-oi-560.webp', 560, 751],
    frente: ['img/m/mascote-frente-520.webp', 520, 758],
    pulo: ['img/m/mascote-pulo-520.webp', 520, 615],
    cintura: ['img/m/mascote-cintura-520.webp', 520, 764],
  };
  const VB = { w: 100, h: 190 };
  const ROSTO = `<svg viewBox="0 0 100 190">
    <g class="rosto__olho"><g class="rosto__pisca">
      <ellipse class="rosto__halo" cx="31" cy="76" rx="11" ry="15"/><ellipse class="rosto__branco" cx="31" cy="76" rx="11" ry="15"/>
      <g class="rosto__mira"><ellipse class="rosto__pupila" cx="32" cy="79" rx="5.6" ry="7.6"/><circle class="rosto__brilho" cx="34.4" cy="75.6" r="1.7"/></g>
    </g><path class="rosto__feliz" d="M20 80 Q31 63 42 80"/></g>
    <g class="rosto__olho"><g class="rosto__pisca">
      <ellipse class="rosto__halo" cx="69" cy="76" rx="11" ry="15"/><ellipse class="rosto__branco" cx="69" cy="76" rx="11" ry="15"/>
      <g class="rosto__mira"><ellipse class="rosto__pupila" cx="70" cy="79" rx="5.6" ry="7.6"/><circle class="rosto__brilho" cx="72.4" cy="75.6" r="1.7"/></g>
    </g><path class="rosto__feliz" d="M58 80 Q69 63 80 80"/></g>
    <path class="rosto__sobrancelha" d="M19 53 Q29 45 41 51"/><path class="rosto__sobrancelha" d="M58 50 Q70 41 81 49"/>
    <path class="rosto__sorriso" d="M33 104 Q50 110 68 100 Q66 125 50 127 Q35 126 33 104Z"/>
  </svg>`;

  /** HTML de uma pose. feliz: já nasce sorrindo. */
  function html(pose, cls = '', { feliz = false, alt = '' } = {}) {
    const [src, w, h] = IMG[pose];
    return `<figure class="mascote mascote--${pose} ${cls}" data-mascote="${pose}">
      <img src="${src}" width="${w}" height="${h}" alt="${alt}" ${alt ? '' : 'aria-hidden="true"'} draggable="false">
      <div class="rosto ${feliz ? 'is-feliz' : ''}" aria-hidden="true">${ROSTO}</div>
    </figure>`;
  }

  // matriz afim que encaixa o retângulo w × h no quadrilátero da tela (mesma conta do pacote original)
  function encaixa(w, h, [se, sd, id, ie]) {
    let ex = [(sd[0] - se[0] + id[0] - ie[0]) / 2, (sd[1] - se[1] + id[1] - ie[1]) / 2];
    let ey = [(ie[0] - se[0] + id[0] - sd[0]) / 2, (ie[1] - se[1] + id[1] - sd[1]) / 2];
    const cx = (se[0] + sd[0] + id[0] + ie[0]) / 4, cy = (se[1] + sd[1] + id[1] + ie[1]) / 4;
    const desvio = Math.hypot(...ey) / Math.hypot(...ex) / (VB.h / VB.w);
    if (desvio < 1 / 1.1) ex = ex.map((v) => v * desvio);
    else if (desvio > 1.1) ey = ey.map((v) => v / desvio);
    return `matrix(${ex[0] / w},${ex[1] / w},${ey[0] / h},${ey[1] / h},${cx - (ex[0] + ey[0]) / 2},${cy - (ex[1] + ey[1]) / 2})`;
  }

  const caras = new Set();
  const fino = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reduzido = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ponteiro = { x: -1, y: -1, ativo: false };

  function prepara(fig) {
    const pose = fig.dataset.mascote;
    const img = fig.querySelector('img');
    const rosto = fig.querySelector('.rosto');
    const q = TELAS[pose];
    const c = { fig, img, rosto, q, miras: rosto.querySelectorAll('.rosto__mira'), piscas: rosto.querySelectorAll('.rosto__pisca'),
      atual: { x: 0, y: 0 }, largura: 1, prox: performance.now() + 1500 + Math.random() * 2500 };
    const mapeia = () => {
      const W = img.clientWidth, H = img.clientHeight;
      if (!W || !H) return;
      const pts = [q.se, q.sd, q.id, q.ie].map(([x, y]) => [x * W, y * H]);
      c.largura = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
      const w = Math.round(c.largura), h = Math.round((c.largura * VB.h) / VB.w);
      rosto.style.width = w + 'px';
      rosto.style.height = h + 'px';
      rosto.style.transform = encaixa(w, h, pts);
    };
    c.ro = new ResizeObserver(mapeia);
    c.ro.observe(img);
    if (img.complete) mapeia(); else img.addEventListener('load', mapeia, { once: true });
    fig.dataset.vivo = '1';
    caras.add(c);
  }

  /** Procura mascotes novos na página (chame depois de cada render). */
  function acorda(raiz = document) {
    raiz.querySelectorAll('[data-mascote]:not([data-vivo])').forEach(prepara);
  }

  function feliz(fig, on = true) {
    fig?.querySelector('.rosto')?.classList.toggle('is-feliz', on);
  }

  if (fino) {
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      ponteiro.x = e.clientX; ponteiro.y = e.clientY; ponteiro.ativo = true;
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { ponteiro.ativo = false; });
  }

  const PISCADA = [
    { transform: 'scaleY(1)', easing: 'cubic-bezier(0.55, 0.085, 0.68, 0.53)' },
    { transform: 'scaleY(0.08)', offset: 0.38, easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)' },
    { transform: 'scaleY(1)' },
  ];
  let antes = performance.now();
  function laco(agora) {
    const dms = Math.min(50, agora - antes);
    antes = agora;
    const k = 1 - Math.exp(-dms / 200);
    for (const c of caras) {
      if (!c.fig.isConnected) { c.ro.disconnect(); caras.delete(c); continue; }
      if (reduzido) continue;
      // olhar
      let ax = 0, ay = 0;
      if (ponteiro.ativo) {
        const r = c.img.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) continue;
        const q = c.q;
        const cx = r.left + ((q.se[0] + q.sd[0] + q.id[0] + q.ie[0]) / 4) * r.width;
        const cy = r.top + ((q.se[1] + q.sd[1] + q.id[1] + q.ie[1]) / 4) * r.height * 0.8;
        const dx = ponteiro.x - cx, dy = ponteiro.y - cy;
        const dist = Math.hypot(dx, dy) || 1, forca = Math.min(1, dist / (c.largura * 3.2));
        ax = (dx / dist) * forca * 4; ay = (dy / dist) * forca * 4.6;
      }
      c.atual.x += (ax - c.atual.x) * k; c.atual.y += (ay - c.atual.y) * k;
      const tr = `translate(${c.atual.x.toFixed(2)}px, ${c.atual.y.toFixed(2)}px)`;
      c.miras.forEach((m) => { m.style.transform = tr; });
      // piscar
      if (agora > c.prox) {
        c.prox = agora + 3600 + Math.random() * 3600;
        if (!c.rosto.classList.contains('is-feliz')) c.piscas.forEach((p) => p.animate(PISCADA, { duration: 210 }));
      }
    }
    requestAnimationFrame(laco);
  }
  requestAnimationFrame(laco);

  return { html, acorda, feliz };
})();
