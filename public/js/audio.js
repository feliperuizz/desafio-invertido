/* Desafio Invertido - áudio no navegador: gravar, processar (inverter, efeitos), WAV e tocar. */
'use strict';
const SR = 16000; // voz: 16 kHz mono deixa os arquivos pequenos

const Audio2 = (() => {
  let ctx = null;
  let stream = null;

  function getCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  async function getMic() {
    if (stream && stream.getAudioTracks().some((t) => t.readyState === 'live')) return stream;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Seu navegador não permite gravar áudio. Use Chrome, Safari ou Firefox atualizados (em HTTPS).');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      if (e.name === 'NotAllowedError') throw new Error('Permissão do microfone negada. Libere o microfone nas configurações do navegador e tente de novo.');
      if (e.name === 'NotFoundError') throw new Error('Nenhum microfone encontrado.');
      throw new Error('Não foi possível acessar o microfone: ' + e.message);
    }
    return stream;
  }

  function releaseMic() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  /** Grava até maxSec. onLevel(0..1, analyser) a cada quadro. Retorna { stop(), done: Promise<Float32Array> }. */
  async function record(maxSec, onLevel) {
    const c = getCtx();
    const s = await getMic();
    const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'];
    const mimeType = types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported?.(t));
    const rec = new MediaRecorder(s, mimeType ? { mimeType } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const src = c.createMediaStreamSource(s);
    const an = c.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    let raf = 0;
    const tick = () => {
      an.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
      onLevel?.(peak, an);
      raf = requestAnimationFrame(tick);
    };
    tick();
    const done = new Promise((resolve, reject) => {
      rec.onstop = async () => {
        cancelAnimationFrame(raf);
        src.disconnect();
        try {
          const blob = new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' });
          const decoded = await decode(await blob.arrayBuffer());
          resolve(prepare(await toMono16k(decoded)));
        } catch (e) {
          reject(new Error('Não consegui processar a gravação. Tente de novo.'));
        }
      };
    });
    rec.start(250);
    const timer = setTimeout(() => rec.state !== 'inactive' && rec.stop(), maxSec * 1000);
    return {
      stop() { clearTimeout(timer); if (rec.state !== 'inactive') rec.stop(); },
      done,
    };
  }

  function decode(ab) {
    const c = getCtx();
    return new Promise((res, rej) => {
      const p = c.decodeAudioData(ab, res, rej); // forma com callback funciona no Safari antigo
      if (p && p.then) p.then(res, rej);
    });
  }

  async function toMono16k(buffer) {
    const len = Math.max(1, Math.ceil(buffer.duration * SR));
    const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const off = new Off(1, len, SR);
    const src = off.createBufferSource();
    src.buffer = buffer;
    src.connect(off.destination);
    src.start();
    const out = await off.startRendering();
    return new Float32Array(out.getChannelData(0));
  }

  /** Corta silêncio das pontas e normaliza o volume. */
  function prepare(x) {
    const th = 0.02;
    let a = 0;
    let b = x.length - 1;
    while (a < b && Math.abs(x[a]) < th) a++;
    while (b > a && Math.abs(x[b]) < th) b--;
    a = Math.max(0, a - SR * 0.08);
    b = Math.min(x.length, b + SR * 0.12);
    const y = x.slice(a, b);
    return normalize(y.length > SR * 0.2 ? y : x);
  }

  function normalize(x, target = 0.92) {
    let peak = 0;
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    if (peak < 1e-4) return x;
    const g = Math.min(8, target / peak);
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = x[i] * g;
    return y;
  }

  // ------------------------------------------------------------ efeitos (Float32Array @ 16 kHz)

  const reverse = (x) => Float32Array.from(x).reverse();

  /** Muda velocidade e tom juntos (fator > 1 = mais rápido e agudo). */
  function resample(x, f) {
    const n = Math.max(1, Math.floor(x.length / f));
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = i * f;
      const k = Math.floor(p);
      const t = p - k;
      y[i] = (x[k] || 0) * (1 - t) + (x[k + 1] || 0) * t;
    }
    return y;
  }

  /** Muda só o tom, mantendo a duração (granular com sobreposição). */
  function pitch(x, ratio) {
    const N = 1024;
    const H = N / 4;
    const y = new Float32Array(x.length + N);
    const w = new Float32Array(N);
    for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    for (let o = 0; o < x.length; o += H) {
      // lê o grão a partir de um ponto que mantém o alinhamento no tempo
      const start = ratio > 1 ? o - (N * (ratio - 1)) / 2 : o;
      for (let k = 0; k < N; k++) {
        const p = start + k * ratio;
        const i = Math.floor(p);
        const t = p - i;
        const s = i >= 0 && i + 1 < x.length ? x[i] * (1 - t) + x[i + 1] * t : 0;
        y[o + k] += s * w[k] * 0.5;
      }
    }
    return normalize(y.subarray(0, x.length));
  }

  function ring(x, freq, mix = 1) {
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) {
      const m = Math.sin((2 * Math.PI * freq * i) / SR);
      y[i] = x[i] * (1 - mix) + x[i] * m * mix;
    }
    return y;
  }

  function distort(x, k) {
    const d = Math.tanh(k);
    return x.map((v) => Math.tanh(k * v) / d);
  }

  function echo(x, sec, fb, mix) {
    const D = Math.max(1, Math.floor(sec * SR));
    const y = new Float32Array(x.length + D * 3);
    for (let i = 0; i < y.length; i++) {
      const dry = x[i] || 0;
      const wet = i >= D ? y[i - D] * fb : 0;
      y[i] = dry + wet;
    }
    const out = new Float32Array(y.length);
    for (let i = 0; i < y.length; i++) out[i] = (x[i] || 0) * (1 - mix) + y[i] * mix;
    return out;
  }

  function lowpass(x, hz) {
    const a = Math.exp((-2 * Math.PI * hz) / SR);
    const y = new Float32Array(x.length);
    let prev = 0;
    for (let i = 0; i < x.length; i++) { prev = (1 - a) * x[i] + a * prev; y[i] = prev; }
    return y;
  }

  function bass(x, hz, gain) {
    const lo = lowpass(x, hz);
    return x.map((v, i) => v + lo[i] * gain);
  }

  function tremolo(x, rate, depth) {
    return x.map((v, i) => v * (1 - depth / 2 + (depth / 2) * Math.sin((2 * Math.PI * rate * i) / SR)));
  }

  function crush(x, bits, hold) {
    const q = Math.pow(2, bits - 1);
    const y = new Float32Array(x.length);
    let last = 0;
    for (let i = 0; i < x.length; i++) {
      if (i % hold === 0) last = Math.round(x[i] * q) / q;
      y[i] = last;
    }
    return y;
  }

  /** Efeitos com nome: vozes da Dublagem Maluca e distorções do "Que palavra é essa?" */
  const EFFECTS = {
    reverse:   { label: 'De trás para frente', icon: '🔄', fn: (x) => reverse(x) },
    robot:     { label: 'Robô', icon: '🤖', fn: (x) => crush(echo(ring(x, 70, 0.85), 0.011, 0.45, 0.6), 6, 2) },
    alien:     { label: 'Alienígena', icon: '👽', fn: (x) => tremolo(ring(pitch(x, 1.35), 32, 0.5), 7, 0.6) },
    monster:   { label: 'Monstro', icon: '👹', fn: (x) => lowpass(distort(pitch(x, 0.6), 4), 1800) },
    baby:      { label: 'Bebê', icon: '👶', fn: (x) => resample(pitch(x, 1.55), 1.1) },
    deep:      { label: 'Voz grave', icon: '🐻', fn: (x) => pitch(x, 0.62) },
    high:      { label: 'Voz aguda', icon: '🐭', fn: (x) => pitch(x, 1.8) },
    fast:      { label: 'Acelerada', icon: '⚡', fn: (x) => resample(x, 1.7) },
    slow:      { label: 'Lenta', icon: '🐢', fn: (x) => resample(x, 0.62) },
    announcer: { label: 'Locutor', icon: '📻', fn: (x) => echo(bass(distort(pitch(x, 0.86), 1.6), 220, 1.2), 0.085, 0.28, 0.35) },
    cartoon:   { label: 'Desenho animado', icon: '🐿️', fn: (x) => tremolo(resample(pitch(x, 1.35), 1.18), 11, 0.25) },
    pitchup:   { label: 'Tom lá em cima', icon: '⬆️', fn: (x) => pitch(x, 1.9) },
    pitchdown: { label: 'Tom lá embaixo', icon: '⬇️', fn: (x) => pitch(x, 0.55) },
    distort:   { label: 'Distorcida', icon: '💥', fn: (x) => crush(distort(x, 9), 4, 3) },
  };

  function applyEffect(x, name) {
    const fx = EFFECTS[name];
    return fx ? normalize(fx.fn(x)) : x;
  }

  // ------------------------------------------------------------ WAV

  function encodeWav(x) {
    const n = x.length;
    const ab = new ArrayBuffer(44 + n * 2);
    const v = new DataView(ab);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const s = Math.max(-1, Math.min(1, x[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return ab;
  }

  function decodeWav(ab) {
    const v = new DataView(ab);
    const n = (ab.byteLength - 44) / 2;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = v.getInt16(44 + i * 2, true) / 0x8000;
    return x;
  }

  // ------------------------------------------------------------ tocar

  let current = null;

  /** Toca amostras. onFrame(analyser) para animar; retorna Promise que resolve ao terminar. */
  function play(x, onFrame) {
    stop();
    const c = getCtx();
    const b = c.createBuffer(1, x.length, SR);
    b.getChannelData(0).set(x);
    const src = c.createBufferSource();
    src.buffer = b;
    const an = c.createAnalyser();
    an.fftSize = 256;
    src.connect(an);
    an.connect(c.destination);
    let raf = 0;
    const loop = () => { onFrame?.(an); raf = requestAnimationFrame(loop); };
    return new Promise((resolve) => {
      const end = () => { cancelAnimationFrame(raf); onFrame?.(null); if (current?.src === src) current = null; resolve(); };
      src.onended = end;
      current = { src, end };
      src.start();
      loop();
    });
  }

  function stop() {
    if (current) {
      const c = current;
      current = null;
      try { c.src.onended = null; c.src.stop(); } catch (e) { /* já parou */ }
      c.end();
    }
  }

  return { getCtx, record, releaseMic, play, stop, encodeWav, decodeWav, applyEffect, reverse, EFFECTS, SR };
})();
