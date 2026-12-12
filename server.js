// Servidor MVP: sirve /public y reenvía /api/chat a la API de Anthropic.
// Solo módulos nativos. La API key vive solo aquí (nunca llega al navegador).
// Privacidad: NO se loguea el contenido de los mensajes ni se guarda historial.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');

// --- .env a mano (sin dependencias) ---
function cargarEnv() {
  try {
    const txt = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
    for (const linea of txt.split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || linea.trim().startsWith('#')) continue;
      let v = m[2];
      if (/^(".*"|'.*')$/.test(v)) v = v.slice(1, -1);
      if (!process.env[m[1]]) process.env[m[1]] = v; // el entorno real manda
    }
  } catch (_) { /* sin .env: está bien */ }
}
cargarEnv();

const PORT = Number(process.env.PORT) || 3000;
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const MAX_TOKENS = 400;

function leerSystem() {
  try { return fs.readFileSync(path.join(ROOT, 'prompts', 'system.md'), 'utf8'); }
  catch (e) { console.error('No se pudo leer prompts/system.md:', e.message); return 'Eres una mascota tiburón virtual cariñosa. Responde en 1-3 frases.'; }
}
const SYSTEM_BASE = leerSystem();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
};

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function leerCuerpo(req, limite = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let n = 0; const partes = [];
    req.on('data', (c) => {
      n += c.length;
      if (n > limite) { reject(new Error('demasiado grande')); req.destroy(); return; }
      partes.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
    req.on('error', reject);
  });
}

// Normaliza el historial: solo user/assistant, texto acotado, empieza en user y alterna.
function limpiarMensajes(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const m of raw.slice(-20)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') continue;
    const content = m.content.trim().slice(0, 2000);
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += '\n' + content;
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

async function manejarChat(req, res) {
  const key = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (!key) {
    return json(res, 503, { error: 'falta ANTHROPIC_API_KEY: copia .env.example a .env, pon tu clave y reinicia el servidor.' });
  }
  let datos;
  try { datos = JSON.parse(await leerCuerpo(req)); }
  catch (_) { return json(res, 400, { error: 'solicitud inválida' }); }

  const messages = limpiarMensajes(datos.messages);
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return json(res, 400, { error: 'falta un mensaje del usuario' });
  }
  const hora = typeof datos.hora === 'string' && /^\d{1,2}:\d{2}$/.test(datos.hora) ? datos.hora : null;
  const system = SYSTEM_BASE + (hora ? `\n\n(Hora local de la persona: ${hora}.)` : '');

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: MAX_TOKENS, system, messages }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('Anthropic respondió', r.status, out && out.error && out.error.type);
      return json(res, 502, { error: `la API respondió con error (${r.status}${out.error && out.error.message ? ': ' + out.error.message : ''})` });
    }
    const text = (out.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    return json(res, 200, { text });
  } catch (e) {
    console.error('Fallo de red hacia Anthropic:', e.message);
    return json(res, 502, { error: 'no se pudo contactar a la API de Anthropic' });
  }
}

function servirEstatico(req, res) {
  let ruta;
  try { ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch (_) { res.writeHead(400); return res.end('Bad request'); }
  if (ruta === '/') ruta = '/index.html';
  const archivo = path.normalize(path.join(PUBLIC, ruta));
  if (!archivo.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Prohibido'); }
  fs.readFile(archivo, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(archivo).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer((req, res) => {
  const p = (req.url || '').split('?')[0];
  if (p === '/api/chat') {
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { error: 'usa POST' }); }
    return manejarChat(req, res).catch((e) => { console.error('Error interno:', e.message); json(res, 500, { error: 'error interno' }); });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  servirEstatico(req, res);
});

server.listen(PORT, () => {
  console.log(`Mascota lista en http://localhost:${PORT}  (modelo: ${MODEL})`);
  if (!(process.env.ANTHROPIC_API_KEY || '').trim()) console.warn('AVISO: falta ANTHROPIC_API_KEY (ver .env.example). La página abre, pero el chat con IA no responderá.');
});
