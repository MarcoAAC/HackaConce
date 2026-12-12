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

  // ======================= MODO SEEU (backend de monitoreo) =======================
  // Si el front se sirve desde backend/ (mismo origen), el chat pasa por el backend:
  // análisis de riesgo en tiempo real, check-in, recursos y alertas al colegio.
  // En GitHub Pages no hay backend y se mantienen los modos demo/server de arriba.
  const ST_LS = 'seeu.student';
  const seeu = { activo: false, token: '', sesion: '', ws: null, abierto: null, burbujaBot: null, crudo: '', acciones: new Set(), fin: null };
  const backendListo = fetch('health').then((r) => (r.ok ? r.json() : null)).then((d) => !!(d && d.service === 'seeu')).catch(() => false);
  // Content-Type solo cuando hay cuerpo: Fastify rechaza JSON vacío.
  const authH = (json = true) => (json ? { Authorization: 'Bearer ' + seeu.token, 'Content-Type': 'application/json' } : { Authorization: 'Bearer ' + seeu.token });

  // Telemetría de escritura: tiempo componiendo y caracteres borrados (nunca el texto borrado).
  const comp = { inicio: 0, teclas: 0, borrados: 0 };
  input.addEventListener('beforeinput', (e) => {
    if (!comp.inicio) comp.inicio = Date.now();
    comp.teclas++;
    if (e.inputType && e.inputType.startsWith('delete')) comp.borrados += Math.max(1, (input.selectionEnd - input.selectionStart) || 1);
  });
  const tomarComposicion = () => {
    const c = comp.inicio ? { durationMs: Date.now() - comp.inicio, deletions: comp.borrados, keystrokes: comp.teclas } : undefined;
    comp.inicio = 0; comp.teclas = 0; comp.borrados = 0;
    return c;
  };

  async function asegurarEstudiante() {
    seeu.token = localStorage.getItem(ST_LS) || '';
    if (seeu.token) {
      const r = await fetch('api/students/me', { headers: authH(false) });
      if (r.ok) return (await r.json()).consent;
      seeu.token = '';
    }
    const r = await fetch('api/demo/student', { method: 'POST' });
    if (!r.ok) throw new Error('No hay cuenta de estudiante');
    seeu.token = (await r.json()).token;
    localStorage.setItem(ST_LS, seeu.token);
    return false;
  }

  function pedirConsentimiento() {
    return new Promise((resolve) => {
      abrir('panel-consentimiento');
      $('btn-aceptar-consent').onclick = async () => {
        await fetch('api/students/me/consent', { method: 'POST', headers: authH(), body: JSON.stringify({ accepted: true }) });
        $('panel-consentimiento').hidden = true; resolve(true);
      };
      $('btn-rechazar-consent').onclick = () => { $('panel-consentimiento').hidden = true; resolve(false); };
    });
  }

  function conectar() {
    if (seeu.ws && seeu.ws.readyState <= 1) return seeu.abierto;
    seeu.abierto = (async () => {
      const r = await fetch('api/sessions', { method: 'POST', headers: authH(false) });
      if (!r.ok) throw new Error('No pude abrir la sesión');
      seeu.sesion = (await r.json()).sessionId;
      const url = new URL('ws/chat', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      url.search = new URLSearchParams({ sessionId: seeu.sesion, token: seeu.token });
      const ws = new WebSocket(url);
      seeu.ws = ws;
      ws.onmessage = (ev) => { try { alRecibir(JSON.parse(ev.data)); } catch (_) {} };
      ws.onclose = () => { if (seeu.fin) seeu.fin(new Error('se cortó la conexión')); seeu.ws = null; };
      await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = () => mal(new Error('sin conexión')); });
    })();
    return seeu.abierto;
  }

  function alRecibir(m) {
    switch (m.type) {
      case 'checkin_prompt': return mostrarCheckin(m);
      case 'resources': caraTemporal('cuido', 12000); return abrir('panel-ayuda');
      case 'assistant_start':
        seeu.crudo = ''; seeu.acciones = new Set();
        estadoEl.textContent = '';
        if (!seeu.burbujaBot) seeu.burbujaBot = burbuja('bot', ''); // el bot inicia (tras un check-in de malestar)
        hablar(true);
        return;
      case 'delta': {
        seeu.crudo += m.text;
        const { acc, texto } = extraerAcciones(seeu.crudo);
        for (const a of acc) if (!seeu.acciones.has(a)) { seeu.acciones.add(a); ejecutar(ALIAS[a] || a); }
        // Oculta una etiqueta [accion:...] a medio llegar
        seeu.burbujaBot.textContent = texto.replace(/\[[^\]]*$/, '');
        historialEl.scrollTop = historialEl.scrollHeight;
        return;
      }
      case 'assistant_end': {
        hablar(false);
        const final = extraerAcciones(seeu.crudo).texto.trim() || '…';
        if (seeu.burbujaBot) seeu.burbujaBot.textContent = final;
        historial.push({ role: 'assistant', content: final }); guardar();
        seeu.burbujaBot = null;
        const voz = decir(final);
        hablar(true); voz.then(() => hablar(false));
        if (seeu.fin) seeu.fin(null);
        return;
      }
      case 'error': if (seeu.fin) seeu.fin(new Error(m.code)); return;
    }
  }

  function mostrarCheckin(m) {
    const caja = document.createElement('div');
    caja.className = 'burbuja bot checkin';
    const p = document.createElement('p'); p.textContent = m.question; caja.appendChild(p);
    const fila = document.createElement('div'); fila.className = 'checkin-opciones';
    const cerrar = () => caja.remove();
    for (const o of m.options) {
      const b = document.createElement('button');
      b.type = 'button'; b.title = o.label; b.setAttribute('aria-label', o.label);
      b.innerHTML = `<span>${o.icon}</span><small></small>`; b.querySelector('small').textContent = o.label;
      b.onclick = () => {
        cerrar();
        burbuja('yo', `${o.icon} ${o.label}`);
        if (o.mood === 'mal' || o.mood === 'crisis') caraTemporal('preocupada', 6000); else acciones.feliz();
        seeu.ws && seeu.ws.send(JSON.stringify({ type: 'checkin', mood: o.mood }));
      };
      fila.appendChild(b);
    }
    const no = document.createElement('button');
    no.type = 'button'; no.className = 'checkin-no'; no.textContent = 'Ahora no';
    no.onclick = () => { cerrar(); seeu.ws && seeu.ws.send(JSON.stringify({ type: 'checkin_dismiss' })); };
    caja.appendChild(fila); caja.appendChild(no);
    historialEl.appendChild(caja); historialEl.scrollTop = historialEl.scrollHeight;
  }

  async function enviarSeeu(texto) {
    const compose = tomarComposicion();
    await conectar();
    historial.push({ role: 'user', content: texto }); guardar();
    burbuja('yo', texto);
    seeu.burbujaBot = burbuja('bot', '…');
    estadoEl.textContent = 'pensando…';
    const listo = new Promise((ok, mal) => { seeu.fin = (e) => { seeu.fin = null; e ? mal(e) : ok(); }; });
    seeu.ws.send(JSON.stringify({ type: 'message', text: texto, compose }));
    try { await listo; }
    catch (e) {
      hablar(false); estadoEl.textContent = '';
      if (seeu.burbujaBot) { seeu.burbujaBot.className = 'burbuja sistema'; seeu.burbujaBot.textContent = 'No pude responder ahora (' + e.message + '). Si necesitas ayuda ya, usa el botón rojo de arriba.'; }
      seeu.burbujaBot = null;
    }
  }

  async function iniciarSeeu() {
    if (!(await backendListo)) return;
    try {
      let consentido = await asegurarEstudiante();
      if (!consentido) consentido = await pedirConsentimiento();
      if (!consentido) { $('aviso').textContent = 'Sin tu permiso, Seeu no puede conversar desde aquí.'; return; }
      seeu.activo = true;
      $('btn-ajustes').hidden = true; // la key vive en el servidor
      $('aviso').textContent = 'Soy una IA, no una persona. Tus mensajes se borran del servidor a las 48 h. Si estás en riesgo, el equipo de apoyo de tu colegio recibe un aviso.';
      await conectar();
    } catch (e) {
      burbuja('sistema', 'No pude conectarme con Seeu (' + e.message + ').');
    }
  }

  let ocupado = false;
  async function enviar(texto) {
    texto = texto.trim();
    if (!texto || ocupado) return;
    if (synth) synth.cancel();
    const cmd = comandoLocal(texto);
    if (cmd) { await responderLocal(cmd, texto); return; }

    if (seeu.activo) {
      ocupado = true; $('btn-enviar').disabled = true;
      if (dormida) despertar(true);
      try { await enviarSeeu(texto); } finally { ocupado = false; $('btn-enviar').disabled = false; }
      return;
    }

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
  $('btn-enviar-adulto').addEventListener('click', async () => {
    const r = $('adulto-resultado');
    if (seeu.activo) {
      const resp = await fetch('api/students/me/help-request', { method: 'POST', headers: authH(), body: JSON.stringify({ sessionId: seeu.sesion || undefined }) }).catch(() => null);
      r.textContent = resp && resp.ok ? 'Listo. Avisamos al equipo de apoyo de tu colegio: 🟡 me vendría bien hablar' : 'No pude enviar el aviso. Prueba de nuevo o usa el botón rojo.';
      r.hidden = false; $('btn-enviar-adulto').hidden = !(resp && resp.ok);
      return;
    }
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
  iniciarSeeu();
  window.__tiburon = { ejecutar, comandoLocal, extraerAcciones }; // útil para depurar en consola
})();
