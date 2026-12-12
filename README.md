# Seeu — me importas (Hackaconce, Track 4)

Seeu es un chatbot web con una mascota virtual (un tiburón) que acompaña a adolescentes. Es cariñosa y juguetona, **no adula** (valida la emoción, no la decisión dañina), es honesta en que es una IA y, ante señales de riesgo, **deriva a ayuda humana** (*4141 del Minsal, Fono Infancia 800 200 818 y a un adulto de confianza).

Incluye avatar SVG animado (parpadeo, mirada que sigue el puntero, respiración, habla, salta, come, duerme, preocupada, te cuido), chat por texto y por voz (Web Speech API), botón fijo «Necesito ayuda ahora» y «Avisar a mi adulto» (simulado).

## Cómo correr

Requiere Node 18 o superior. Sin `npm install`.

```bash
cp .env.example .env      # luego edita .env y pon tu ANTHROPIC_API_KEY
node server.js
# abrir http://localhost:3000
```

Variables opcionales: `MODEL` (por defecto `claude-sonnet-5-5`) y `PORT`.
La clave solo vive en el servidor; nunca llega al navegador. El historial del chat queda solo en el navegador (localStorage) y el servidor no registra el contenido de los mensajes.
El prompt de la mascota está en `public/system.md`: se puede editar sin tocar código (reiniciar el server para aplicar).

## Demo en GitHub Pages

La carpeta `public/` se publica sola con `.github/workflows/pages.yml` (en cada push a `main` o a mano con *Run workflow*). Para activarlo, en el repositorio: **Settings → Pages → Source: GitHub Actions**.
URL esperada: https://marcoaac.github.io/HackaConce/

Pages es solo estático (no hay `/api/chat`), así que el chat funciona en **modo demo con la key en el navegador**:

1. Abre la demo y toca el botón ⚙️ (arriba a la derecha).
2. Pega tu API key de Anthropic y pulsa «Guardar key». Se guarda **solo en el localStorage de ese navegador**, nunca en el repo; «Borrar key» la elimina.
3. ⚠️ No la uses en equipos compartidos. Sin key, el pet y los comandos locales funcionan igual; el chat responde «Para conversar, pon tu key en ⚙️».

Con `node server.js` y sin key en ⚙️, el chat usa el server (`/api/chat`) como antes.

## Comandos de voz / texto (locales, sin gastar API)

Órdenes cortas que la mascota ejecuta al instante:

- **salta** (también «brinca», «salta de nuevo»)
- **come** (también «dame de comer», «alimenta»)
- **duerme** (también «a dormir», «descansa»)
- **despierta** (también «arriba»)

Además el modelo puede disparar animaciones con etiquetas al inicio de su respuesta (`[accion:salta]`, `[accion:come]`, `[accion:duerme]`, `[accion:preocupada]`, `[accion:cuido]`, `[accion:feliz]`); el front las oculta y ejecuta la animación. Si el navegador no soporta voz, el micrófono se oculta.

## Pendiente / simulado

- «Avisar a mi adulto» **solo simula** el envío (no se comparte el contenido del chat).
- Sin cuentas ni base de datos.

## Herramientas de IA usadas

Herramientas de IA usadas: Claude (Anthropic) para generar código y arte SVG

## Backend de monitoreo (`backend/`)

Servicio aparte (Node 22 + TypeScript + Fastify + WebSocket + SQLite) con puntaje de riesgo en tiempo real, triggers por palabra clave, señales conductuales, check-in opt-in, alertas al establecimiento y retención de texto de 48 h. Sirve este mismo front: con `cd backend && npm run dev`, el chat pasa por el monitoreo (consentimiento, check-in, alertas reales y "Avisar a mi adulto" real). Usa el mismo `public/system.md`. Ver [backend/README.md](backend/README.md) y el contrato para el front en [backend/docs/API.md](backend/docs/API.md).
