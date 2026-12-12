'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const svg = $('tiburon'), ojos = $('ojos'), boca = $('boca');
  const historialEl = $('historial'), form = $('form'), input = $('texto');
  const btnMic = $('btn-mic'), btnVoz = $('btn-voz'), estadoEl = $('estado');
  const LS_KEY = 'tiburon.historial.v1';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ======================= AVATAR =======================
  let cara = 'feliz';          // feliz | contenta | preocupada | cuido | dormida
  let dormida = false;
  let hablando = 0;            // contador de "razones para hablar" (tipeo, voz)
  let masticando = false;
  let timerCara = null;

  function setCara(c) {
    cara = c;
    svg.classList.remove('f-feliz', 'f-contenta', 'f-hablando', 'f-preocupada', 'f-cuido', 'f-dormida');
    svg.classList.add('f-' + c);
  }
  function actualizarBoca() {
    svg.classList.toggle('habla', hablando > 0 && !masticando && !dormida);
    svg.classList.toggle('mastica', masticando);
  }
  function hablar(on) { hablando = Math.max(0, hablando + (on ? 1 : -1)); actualizarBoca(); }

  // Cara temporal que vuelve a "feliz" (salvo dormida)
  function caraTemporal(c, ms) {
    if (dormida) despertar(true);
    clearTimeout(timerCara);
    setCara(c);
    timerCara = setTimeout(() => { if (!dormida) setCara('feliz'); }, ms);
  }

  async function animar(clase, ms) {
    svg.classList.remove(clase); void svg.getBoundingClientRect();
    svg.classList.add(clase);
    await sleep(ms);
    svg.classList.remove(clase);
  }

  const acciones = {
    async salta() { if (dormida) despertar(true); setCara('contenta'); await animar('salta', 900); setTimeout(() => { if (!dormida && cara === 'contenta') setCara('feliz'); }, 600); },
    async come() {
      if (dormida) despertar(true);
      setCara('feliz');
      svg.classList.remove('come'); void svg.getBoundingClientRect(); svg.classList.add('come');
      await sleep(800);
      masticando = true; actualizarBoca();
      await sleep(1500);
      masticando = false; actualizarBoca();
      svg.classList.remove('come');
      setCara('contenta'); setTimeout(() => { if (!dormida) setCara('feliz'); }, 1500);
    },
    duerme() { clearTimeout(timerCara); dormida = true; setCara('dormida'); actualizarBoca(); estadoEl.textContent = 'zzz… (toca a Seeu para despertarlo)'; },
    despierta() { despertar(); },
    preocupada() { caraTemporal('preocupada', 9000); },
    cuido() { caraTemporal('cuido', 12000); },
    feliz() { caraTemporal('contenta', 2500); setTimeout(() => { if (!dormida && cara === 'contenta') setCara('feliz'); }, 2600); },
  };
  function despertar(silencioso) {
    if (!dormida) return;
    dormida = false; estadoEl.textContent = '';
    setCara('feliz'); actualizarBoca();
    if (!silencioso) caraTemporal('contenta', 1500);
  }
  function ejecutar(nombre) { const f = acciones[nombre]; if (f) f(); }

  // Parpadeo periódico
  (function parpadeo() {
    setTimeout(async () => {
      if (!dormida) { svg.classList.add('parpadea'); await sleep(130); svg.classList.remove('parpadea'); if (Math.random() < .2) { await sleep(180); svg.classList.add('parpadea'); await sleep(110); svg.classList.remove('parpadea'); } }
      parpadeo();
    }, 2200 + Math.random() * 3200);
  })();

  // Ojos siguen el puntero / toque (movimiento suave por transición CSS)
  function mirar(cx, cy) {
    const r = svg.getBoundingClientRect();
    const dx = (cx - (r.left + r.width / 2)) / (window.innerWidth / 2);
    const dy = (cy - (r.top + r.height * .5)) / (window.innerHeight / 2);
    const x = Math.max(-1, Math.min(1, dx)), y = Math.max(-1, Math.min(1, dy));
    ojos.style.transform = `translate(${(x * 9).toFixed(1)}px,${(y * 6).toFixed(1)}px)`;
    boca.style.transform = `translate(${(x * 3).toFixed(1)}px,${(y * 2).toFixed(1)}px)`;
  }
  window.addEventListener('pointermove', (e) => mirar(e.clientX, e.clientY), { passive: true });
  window.addEventListener('pointerdown', (e) => mirar(e.clientX, e.clientY), { passive: true });
  svg.addEventListener('click', () => { if (dormida) despertar(); else acciones.feliz(); });

  // ======================= COMANDOS LOCALES =======================
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const COMANDOS = [
    { accion: 'despierta', re: /\b(despierta|despiertate|despertar|arriba|levantate)\b/, resp: '¡Buenas! Ya desperté 🌊' },
    { accion: 'duerme', re: /\b(duerme|duermete|dormir|a dormir|descansa|a la cama)\b/, resp: 'Zzz… me voy a dormir un ratito 💤' },
    { accion: 'salta', re: /\b(salta|saltar|salto|brinca|brincar|salta de nuevo)\b/, resp: '¡Hop! 🦈' },
    { accion: 'come', re: /\b(come|comer|comida|alimenta|alimentar|dame de comer|a comer)\b|dale de comer/, resp: '¡Ñam ñam! 🐟' },
  ];
  function comandoLocal(texto) {
    const t = norm(texto);
    if (!t || t.split(' ').length > 5) return null;
    const limpio = t.replace(/\b(por favor|porfa|ya|ahora|tiburon|tibu|puedes|podrias|quiero que|que)\b/g, '').replace(/\s+/g, ' ').trim();
    if (limpio.split(' ').length > 3) return null;
    return COMANDOS.find((c) => c.re.test(limpio)) || null;
  }

  // ======================= VOZ (salida) =======================
  const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
  let silenciado = localStorage.getItem('tiburon.silencio') === '1';
  let vozEs = null;
  function elegirVoz() {
    if (!synth) return;
    const v = synth.getVoices();
    vozEs = v.find((x) => /^es[-_]CL/i.test(x.lang)) || v.find((x) => /^es/i.test(x.lang)) || null;
  }
  if (synth) { elegirVoz(); synth.addEventListener && synth.addEventListener('voiceschanged', elegirVoz); }
  function pintarVoz() { btnVoz.textContent = silenciado ? '🔇' : '🔊'; btnVoz.setAttribute('aria-pressed', String(silenciado)); btnVoz.title = silenciado ? 'Activar voz' : 'Silenciar voz'; }
  if (!synth) btnVoz.hidden = true;
  pintarVoz();
  btnVoz.addEventListener('click', () => { silenciado = !silenciado; localStorage.setItem('tiburon.silencio', silenciado ? '1' : '0'); if (silenciado && synth) synth.cancel(); pintarVoz(); });

  // Devuelve una promesa que resuelve al terminar de hablar (o enseguida si no hay voz)
  function decir(texto) {
    return new Promise((resolve) => {
      if (!synth || silenciado || !texto) return resolve();
      try {
        synth.cancel();
        const limpio = texto.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}️]/gu, '').replace(/\*4141/g, 'asterisco 4 1 4 1');
        const u = new SpeechSynthesisUtterance(limpio);
        u.lang = (vozEs && vozEs.lang) || 'es-CL'; if (vozEs) u.voice = vozEs;
        u.rate = 1.02; u.pitch = 1.15;
        let fin = false; const listo = () => { if (!fin) { fin = true; resolve(); } };
        u.onend = listo; u.onerror = listo;
        setTimeout(listo, 30000);
        synth.speak(u);
      } catch (_) { resolve(); }
    });
  }

  // ======================= CHAT =======================
  // historial: [{role:'user'|'assistant', content, local?:true}]
  let historial = [];
  try { historial = JSON.parse(localStorage.getItem(LS_KEY) || '[]').filter((m) => m && typeof m.content === 'string'); } catch (_) { historial = []; }
  const guardar = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(historial.slice(-40))); } catch (_) {} };

  function burbuja(rol, texto) {
    const d = document.createElement('div');
    d.className = 'burbuja ' + rol; d.textContent = texto;
    historialEl.appendChild(d); historialEl.scrollTop = historialEl.scrollHeight;
    return d;
  }
  function pintarHistorial() {
    historialEl.textContent = '';
    if (!historial.length) burbuja('bot', '¡Hola! Soy Seeu 🦈 Puedes contarme cómo estás o pedirme que salte, coma o duerma.');
    for (const m of historial) burbuja(m.role === 'user' ? 'yo' : 'bot', m.content);
  }

  // Extrae etiquetas [accion:xxx] y devuelve {acciones, texto}
  function extraerAcciones(raw) {
    const acc = []; 
    const texto = raw.replace(/\[\s*accion\s*:\s*([a-zñ]+)\s*\]/gi, (_, a) => { acc.push(a.toLowerCase()); return ''; }).replace(/^\s+/, '');
    return { acc, texto };
  }
  const ALIAS = { saltar: 'salta', comer: 'come', dormir: 'duerme', preocupado: 'preocupada', cuidar: 'cuido' };

  async function escribir(el, texto) {
    hablar(true);
    try {
      for (let i = 1; i <= texto.length; i++) {
        el.textContent = texto.slice(0, i);
        historialEl.scrollTop = historialEl.scrollHeight;
        await sleep(18);
      }
    } finally { hablar(false); }
  }

  async function responderLocal(cmd, textoUsuario) {
    historial.push({ role: 'user', content: textoUsuario, local: true });
    historial.push({ role: 'assistant', content: cmd.resp, local: true });
    guardar();
    burbuja('yo', textoUsuario);
    const b = burbuja('bot', '');
    ejecutar(cmd.accion);
    const voz = decir(cmd.resp);
    hablar(true); await escribir(b, cmd.resp); hablar(false); hablar(true); await voz; hablar(false);
  }

  // ======================= API: key en el navegador o server =======================
  const KEY_LS = 'seeu.apikey';
  const MODELO = 'claude-sonnet-5-5';
  let systemPrompt = '';
  // Fuente única del prompt: public/system.md (el server también lo lee de ahí). Ruta relativa para Pages.
  const systemListo = fetch('system.md').then((r) => (r.ok ? r.text() : '')).then((t) => { systemPrompt = t; }).catch(() => {});
  const getKey = () => { try { return (localStorage.getItem(KEY_LS) || '').trim(); } catch (_) { return ''; } };

  async function pedirRespuesta(mensajes, hora) {
    const key = getKey();
    if (key) {
      // MODO DEMO: llamada directa desde el navegador con la key del usuario (solo en su localStorage).
      await systemListo;
      const system = (systemPrompt || 'Eres Seeu, una mascota tiburón virtual cariñosa. Responde en 1-3 frases.') + `\n\n(Hora local de la persona: ${hora}.)`;
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model: MODELO, max_tokens: 400, system, messages: mensajes }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((d.error && d.error.message) || 'error ' + r.status);
      return (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    }
    // MODO SERVER: ruta relativa (funciona bajo /HackaConce/). En Pages no existe -> 404.
    let r;
    try { r = await fetch('api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: mensajes, hora }) }); }
    catch (_) { throw new Error('SIN_KEY'); }
    if (r.status === 404 || r.status === 405 || r.status === 501) throw new Error('SIN_KEY');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 503) throw new Error('SIN_KEY');
      throw new Error(d.error || 'error ' + r.status);
    }
    return d.text || '';
  }

  let ocupado = false;
  async function enviar(texto) {
    texto = texto.trim();
    if (!texto || ocupado) return;
    if (synth) synth.cancel();
    const cmd = comandoLocal(texto);
    if (cmd) { await responderLocal(cmd, texto); return; }

    ocupado = true; $('btn-enviar').disabled = true;
    if (dormida) despertar(true);
    historial.push({ role: 'user', content: texto });
    guardar(); burbuja('yo', texto);
    const espera = burbuja('bot', '…');
    estadoEl.textContent = 'pensando…';
    try {
      // Solo se envía lo que la IA necesita: se omiten los intercambios locales (comandos)
      const mensajes = historial.filter((m) => !m.local).map(({ role, content }) => ({ role, content })).slice(-20);
      const d = new Date();
      const hora = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
      const texto_ia = await pedirRespuesta(mensajes, hora);
      const { acc, texto: limpio } = extraerAcciones(texto_ia || '');
      const final = limpio || '…';
      for (const a of acc) ejecutar(ALIAS[a] || a);
      historial.push({ role: 'assistant', content: final }); guardar();
      estadoEl.textContent = '';
      const voz = decir(final);
      await escribir(espera, final);
      hablar(true); await voz; hablar(false);
    } catch (e) {
      historial.pop(); guardar(); // no dejar un mensaje sin respuesta en el historial
      espera.className = 'burbuja sistema';
      espera.textContent = e.message === 'SIN_KEY'
        ? 'Para conversar, pon tu key en ⚙️'
        : 'No pude responder ahora (' + e.message + '). Si necesitas ayuda ya, usa el botón rojo de arriba.';
      estadoEl.textContent = '';
      if (e.message !== 'SIN_KEY') caraTemporal('preocupada', 4000);
    } finally { ocupado = false; $('btn-enviar').disabled = false; }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value; input.value = ''; enviar(t); });
  document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => enviar(b.dataset.cmd)));

  // ======================= VOZ (entrada) =======================
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    btnMic.hidden = false;
    let rec = null, activo = false;
    btnMic.addEventListener('click', () => {
      if (activo && rec) { rec.stop(); return; }
      try {
        if (synth) synth.cancel();
        rec = new SR(); rec.lang = 'es-CL'; rec.interimResults = false; rec.maxAlternatives = 1; rec.continuous = false;
        rec.onstart = () => { activo = true; btnMic.classList.add('escuchando'); estadoEl.textContent = 'te escucho…'; };
        rec.onend = () => { activo = false; btnMic.classList.remove('escuchando'); if (estadoEl.textContent === 'te escucho…') estadoEl.textContent = ''; };
        rec.onerror = () => { activo = false; btnMic.classList.remove('escuchando'); estadoEl.textContent = ''; };
        rec.onresult = (ev) => { const t = ev.results[0] && ev.results[0][0] && ev.results[0][0].transcript; if (t) enviar(t); };
        rec.start();
      } catch (_) { btnMic.hidden = true; }
    });
  }

  // ======================= AYUDA / ADULTO =======================
  const abrir = (id) => { $(id).hidden = false; };
  const cerrarTodo = () => { document.querySelectorAll('.panel').forEach((p) => { p.hidden = true; }); };
  $('btn-ayuda').addEventListener('click', () => { abrir('panel-ayuda'); caraTemporal('cuido', 8000); });
  $('btn-adulto').addEventListener('click', () => { $('adulto-resultado').hidden = true; $('btn-enviar-adulto').hidden = false; abrir('panel-adulto'); });
  document.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrarTodo));
  document.querySelectorAll('.panel').forEach((p) => p.addEventListener('click', (e) => { if (e.target === p) cerrarTodo(); }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarTodo(); });
  // SIMULADO: no se envía nada a ningún adulto ni al servidor. Aquí iría la integración real
  // (SMS/WhatsApp/correo) enviando SOLO el aviso, nunca el contenido del chat.
  $('btn-enviar-adulto').addEventListener('click', () => {
    const r = $('adulto-resultado');
    r.textContent = 'Se envió a tu adulto de confianza: 🟡 me vendría bien hablar';
    r.hidden = false; $('btn-enviar-adulto').hidden = true;
  });

  // ======================= AJUSTES (key en el navegador) =======================
  const inKey = $('input-key'), estadoKey = $('estado-key');
  const pintarKey = () => { estadoKey.textContent = getKey() ? 'Hay una key guardada en este navegador.' : 'No hay key guardada.'; inKey.value = ''; };
  $('btn-ajustes').addEventListener('click', () => { pintarKey(); abrir('panel-ajustes'); });
  $('btn-guardar-key').addEventListener('click', () => {
    const k = inKey.value.trim();
    if (!k) return;
    try { localStorage.setItem(KEY_LS, k); } catch (_) {}
    pintarKey();
  });
  $('btn-borrar-key').addEventListener('click', () => { try { localStorage.removeItem(KEY_LS); } catch (_) {} pintarKey(); });

  // ======================= INICIO =======================
  pintarHistorial();
  window.__tiburon = { ejecutar, comandoLocal, extraerAcciones }; // útil para depurar en consola
})();
