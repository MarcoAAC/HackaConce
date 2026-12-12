import { config } from "../config.js";

/** Telemetría de composición que envía el front por cada mensaje (sin el texto borrado). */
export interface ComposeTelemetry {
  /** ms entre el primer keystroke y el envío */
  durationMs?: number;
  /** cantidad de caracteres borrados durante la composición */
  deletions?: number;
  /** cantidad total de teclas presionadas */
  keystrokes?: number;
}

export interface BehaviorContext {
  now: number;
  /** timestamps de los mensajes del usuario en la sesión, incluido el actual */
  userMessageTimes: number[];
  /** tiempo activo continuo de la sesión (ms) */
  sessionActiveMs: number;
  /** longitudes históricas de mensajes del estudiante (para detectar picos) */
  historyLengths: number[];
  currentLength: number;
  compose?: ComposeTelemetry;
  /** respuestas recientes: [rol, longitud] en orden cronológico */
  recentTurns: Array<{ role: "user" | "assistant"; length: number }>;
  /** veces que abrió el chat hoy */
  opensToday: number;
}

export type SignalCode =
  | "night_session"
  | "message_burst"
  | "long_session"
  | "retry_after_short_reply"
  | "long_compose"
  | "heavy_deletion"
  | "length_spike"
  | "frequent_opens";

export interface Signal {
  code: SignalCode;
  /** probabilidad aportada (0..1), se combina con noisy-OR */
  weight: number;
  detail: Record<string, number>;
}

/** Hora local del establecimiento (por defecto Chile). */
export function localHour(ts: number, tz = config.timezone): number {
  const h = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(ts);
  return Number(h);
}

export function detectSignals(ctx: BehaviorContext): Signal[] {
  const s = config.signals;
  const out: Signal[] = [];

  // 1. Horario crítico (madrugada)
  const hour = localHour(ctx.now);
  if (hour >= s.nightStartHour && hour < s.nightEndHour) {
    out.push({ code: "night_session", weight: 0.15, detail: { hour } });
  }

  // 2. Ráfaga de mensajes muy rápidos
  const windowStart = ctx.now - s.burstWindowSec * 1000;
  const inWindow = ctx.userMessageTimes.filter((t) => t >= windowStart).length;
  if (inWindow >= s.burstCount) {
    out.push({ code: "message_burst", weight: Math.min(0.1 + 0.03 * (inWindow - s.burstCount), 0.2), detail: { messages: inWindow, windowSec: s.burstWindowSec } });
  }

  // 3. Sesión continua prolongada
  const activeMin = ctx.sessionActiveMs / 60_000;
  if (activeMin >= s.longSessionMin) {
    out.push({ code: "long_session", weight: Math.min(0.1 + 0.002 * (activeMin - s.longSessionMin), 0.2), detail: { minutes: Math.round(activeMin) } });
  }

  // 4. Reintentos constantes tras respuestas breves del bot
  let retries = 0;
  const turns = ctx.recentTurns;
  for (let i = 1; i < turns.length; i++) {
    if (turns[i].role === "user" && turns[i - 1].role === "assistant" && turns[i - 1].length < s.retryShortBotChars) retries++;
  }
  if (retries >= s.retryCount) {
    out.push({ code: "retry_after_short_reply", weight: 0.1, detail: { retries } });
  }

  // 5. Escribir y borrar por largo rato antes de enviar (duda / angustia)
  const c = ctx.compose;
  if (c?.durationMs && c.durationMs >= s.composeLongMs) {
    out.push({ code: "long_compose", weight: 0.12, detail: { seconds: Math.round(c.durationMs / 1000) } });
  }
  if (c?.deletions && c?.keystrokes && c.keystrokes >= 20 && c.deletions / c.keystrokes >= s.deletionRatio) {
    out.push({ code: "heavy_deletion", weight: 0.12, detail: { ratio: +(c.deletions / c.keystrokes).toFixed(2) } });
  }

  // 6. Aumento brusco en la longitud del mensaje (z-score vs. historial)
  const h = ctx.historyLengths;
  if (h.length >= 5) {
    const mean = h.reduce((a, b) => a + b, 0) / h.length;
    const sd = Math.sqrt(h.reduce((a, b) => a + (b - mean) ** 2, 0) / h.length) || 1;
    const z = (ctx.currentLength - mean) / sd;
    if (z >= s.lengthSpikeZ && ctx.currentLength > 120) {
      out.push({ code: "length_spike", weight: 0.1, detail: { z: +z.toFixed(2), length: ctx.currentLength } });
    }
  }

  // 7. Frecuencia acumulada de aperturas en el día
  if (ctx.opensToday >= s.dailyOpens) {
    out.push({ code: "frequent_opens", weight: Math.min(0.1 + 0.02 * (ctx.opensToday - s.dailyOpens), 0.2), detail: { opens: ctx.opensToday } });
  }

  return out;
}
