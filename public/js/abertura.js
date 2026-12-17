/* A abertura e o cursor próprio.
   Abertura: a frase se decifra letra a letra conforme a página carrega de verdade (fontes, imagem do mascote e a
   conexão com o servidor), com curva mínima para não piscar e teto de 6 s. As três letras seguintes embaralham a cada
   55 ms. No fim a tela sobe.
   Cursor: um mascote chapado centrado no ponteiro, só com mouse, que segue com atraso curto. */
'use strict';

const Abertura = (() => {
  const GLIFOS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&+?';
  const CURVA = { espera: 250, dura: 1300 }; // ms
  const TETO = 6000;
  const el = document.querySelector('[data-carregando]');
  const reduzido = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const etapas = { fontes: false, imagem: false, conexao: false };
  let pronto = () => {};
  const fim = new Promise((ok) => { pronto = ok; });

  const marca = (k) => { etapas[k] = true; if (Object.values(etapas).every(Boolean)) pronto(); };
  setTimeout(pronto, TETO);

  document.fonts?.load('900 1em "Anybody"').then(() => document.fonts.load('400 1em "Outfit"')).catch(() => {}).finally(() => marca('fontes'));
  if (!document.fonts) marca('fontes');
  const im = new Image();
  im.onload = im.onerror = () => marca('imagem');
  im.src = 'img/m/mascote-cintura-520.webp';

  function letras(frase) {
    const lista = [];
    frase.querySelectorAll('[data-dec]').forEach((parte) => {
      const texto = parte.textContent;
      parte.textContent = '';
      for (const c of texto) {
        const s = document.createElement('span');
        s.className = 'dec';
        s.textContent = c;
        parte.append(s);
        if (c.trim()) lista.push({ el: s, final: c }); else s.classList.add('is-firme');
      }
    });
    lista.forEach((l) => { l.el.style.width = l.el.getBoundingClientRect().width + 'px'; });
    frase.classList.add('is-pronta');
    return lista;
  }

  function roda() {
    if (!el) return;
    if (reduzido) { fim.then(() => el.remove()); return; }
    const frase = el.querySelector('[data-frase]');
    const go = () => {
      const ls = letras(frase);
      const n = ls.length;
      const t0 = performance.now();
      let firmes = 0, ultimo = 0, terminou = false;
      fim.then(() => { terminou = true; });
      const feitos = () => Object.values(etapas).filter(Boolean).length / 3;
      const tick = (t) => {
        const curva = Math.max(0, Math.min(1, (t - t0 - CURVA.espera) / CURVA.dura));
        const curvaSuave = curva < 0.5 ? 2 * curva * curva : 1 - Math.pow(-2 * curva + 2, 2) / 2;
        const real = terminou ? 1 : feitos() * 0.9;
        const alvo = Math.floor(Math.min(real, curvaSuave) * n + 1e-6);
        while (firmes < alvo) {
          const l = ls[firmes++];
          l.el.textContent = l.final;
          l.el.classList.remove('is-mexe');
          l.el.classList.add('is-firme');
        }
        if (t - ultimo > 55) {
          ultimo = t;
          for (let i = firmes; i < Math.min(n, firmes + 3); i++) {
            ls[i].el.classList.add('is-mexe');
            ls[i].el.textContent = GLIFOS[(Math.random() * GLIFOS.length) | 0];
          }
        }
        if (firmes === n) {
          setTimeout(() => {
            el.classList.add('is-saindo');
            document.dispatchEvent(new Event('abertura:fim'));
            setTimeout(() => el.remove(), 900);
          }, 300);
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    // a frase só começa com a fonte na mão (a largura medida de cada letra depende dela)
    Promise.race([document.fonts ? document.fonts.load('900 1em "Anybody"') : Promise.resolve(), new Promise((r) => setTimeout(r, 1500))]).then(go, go);
  }

  // ---------- cursor próprio ----------
  function cursor() {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const html = document.documentElement;
    const c = document.createElement('div');
    c.className = 'cursor';
    c.setAttribute('aria-hidden', 'true');
    c.innerHTML = `<svg viewBox="0 0 32 46">
      <rect class="cursor__corpo" x="1.5" y="1.5" width="29" height="43" rx="8.5"/>
      <rect class="cursor__tela" x="4.6" y="4.6" width="22.8" height="36.8" rx="5"/>
      <ellipse class="cursor__olho" cx="12" cy="17" rx="2.5" ry="3.4"/><ellipse class="cursor__olho" cx="20" cy="17" rx="2.5" ry="3.4"/>
      <path class="cursor__boca" d="M11.6 24.4 Q16 28.2 20.4 24.4"/></svg>`;
    document.body.append(c);
    html.classList.add('cursor-proprio');
    const p = { x: 0, y: 0 }, a = { x: 0, y: 0 };
    let ativo = false, antes = performance.now();
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      p.x = e.clientX; p.y = e.clientY;
      if (!ativo) { ativo = true; a.x = p.x; a.y = p.y; c.classList.add('is-on'); }
      c.classList.toggle('is-campo', !!(e.target instanceof Element && e.target.closest('input:not([type=hidden]), textarea')));
    }, { passive: true });
    html.addEventListener('pointerleave', () => { ativo = false; c.classList.remove('is-on'); });
    addEventListener('blur', () => { ativo = false; c.classList.remove('is-on'); });
    const laco = (t) => {
      const dms = Math.min(50, t - antes); antes = t;
      if (ativo) {
        const k = reduzido ? 1 : 1 - Math.pow(0.3, dms / 50);
        a.x += (p.x - a.x) * k; a.y += (p.y - a.y) * k;
        c.style.transform = `translate3d(${(a.x - 14).toFixed(1)}px, ${(a.y - 20).toFixed(1)}px, 0)`;
      }
      requestAnimationFrame(laco);
    };
    requestAnimationFrame(laco);
  }

  roda();
  cursor();
  return { conectou: () => marca('conexao') };
})();
