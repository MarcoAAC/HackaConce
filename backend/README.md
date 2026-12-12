# SeeU — backend (`backend/`)

Acompañamiento y contención emocional para estudiantes, con monitoreo de riesgo en tiempo real y alertas al equipo de apoyo del establecimiento. Este repo contiene **solo el backend**; el front (MVP en la raíz del repo) se conecta con el contrato de [docs/API.md](docs/API.md). El backend **sirve el mismo front** (`public/`): al abrirlo desde aquí, el chat pasa por el monitoreo (pide consentimiento, check-in, recursos, alertas y "Avisar a mi adulto" real). En GitHub Pages el front sigue en modo demo. Usa el mismo prompt de la mascota: [`../public/system.md`](../public/system.md).

**Stack (mínima latencia):** Node 22 + TypeScript · Fastify · WebSocket · SQLite embebido (WAL) · Claude (`claude-sonnet-5-5` por defecto, igual que el MVP; streaming).

```bash
cd backend
npm install
cp .env.example .env   # agrega ANTHROPIC_API_KEY y STAFF_TOKEN
npm run dev            # http://localhost:3000 → app completa (front + backend)
npm test
```

## Cómo funciona

1. Cada mensaje del estudiante se analiza **antes** de llamar al LLM (µs, sin red):
   - **Texto:** regresión logística sobre léxico en español chileno (ideación, autolesión, desesperanza, violencia, consumo, malestar, factores protectores), negación, lenguaje absolutista y primera persona. Suavizado bayesiano por sesión.
   - **Triggers por palabra clave:** frases críticas fuerzan nivel `critico` al instante.
   - **Conducta:** madrugada (00–05 h Chile), ráfagas, sesión continua > 40 min, reintentos tras respuestas breves, escribir/borrar mucho, picos de longitud, aperturas diarias.
   - **Check-in opt-in** (“¿Cómo vienes hoy?”, 4 opciones) al inicio y a mitad de sesión.
2. Puntaje compuesto por noisy-OR → `bajo / moderado / alto / critico`. Las señales conductuales solas no pueden llegar a `critico`.
3. Según el nivel, el asistente cambia a modo contención o crisis (mensaje de sistema a mitad de conversación) y, en crisis, se envían recursos de ayuda.
4. `alto`/`critico` generan una alerta (con cooldown) para los tutores vinculados: WebSocket del panel + webhook opcional.
5. **Retención:** el texto (mensajes y extractos de alertas) se borra a las **48 h**; se conservan solo métricas numéricas.

## Estructura

```
src/risk/     lexicon · text (puntaje) · behavior (señales) · engine (composición)
src/llm/      prompts (rol contenedor, modos, recursos) · assistant (streaming Claude)
src/monitor.ts  orquestación por mensaje/sesión     src/alerts.ts  alertas y webhook
src/retention.ts purga 48 h                         src/routes/    HTTP + WS
```

## Pendientes / a validar

- Calibrar léxico y umbrales con profesionales de salud mental y datos reales.
- Verificar vigencia de los teléfonos de ayuda en `src/llm/prompts.ts`.
- Auth simple (token de staff y token por estudiante): reemplazar por SSO/JWT antes de producción.
- Requiere consentimiento informado del estudiante (y apoderado si corresponde) antes de monitorear.
