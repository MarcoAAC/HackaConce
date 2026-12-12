import { EventEmitter } from "node:events";
import { config } from "./config.js";
import type { DB } from "./db.js";
import type { RiskLevel, RiskResult } from "./risk/engine.js";

const RANK: Record<RiskLevel, number> = { bajo: 0, moderado: 1, alto: 2, critico: 3 };

export interface AlertRecord {
  id: number;
  studentId: string;
  sessionId: string | null;
  level: RiskLevel;
  score: number;
  reasons: string[];
  excerpt: string | null;
  status: string;
  createdAt: number;
  tutors: Array<{ id: string; name: string; role: string; contact: string | null }>;
}

/** Bus interno: el canal WS del staff se suscribe a "alert". */
export const alertBus = new EventEmitter();

export function reasonsFrom(risk: RiskResult): string[] {
  const r: string[] = [];
  if (risk.trigger) r.push("keyword_trigger");
  for (const c of risk.components.matchedCategories ?? []) if (c !== "protective") r.push(`text:${c}`);
  if (risk.components.mood && risk.components.mood.weight > 0) r.push(`checkin:${risk.components.mood.mood}`);
  for (const s of risk.components.signals) r.push(s.code);
  return r;
}

/**
 * Crea una alerta si el nivel es alto/crítico, respetando un cooldown por estudiante
 * (salvo que el nivel suba). Notifica por bus interno y webhook del establecimiento.
 */
export function maybeRaiseAlert(
  db: DB,
  p: { studentId: string; sessionId: string | null; risk: RiskResult; excerpt?: string; now?: number; extraReasons?: string[]; force?: boolean },
): AlertRecord | null {
  const now = p.now ?? Date.now();
  if (RANK[p.risk.level] < RANK.alto) return null;

  const last = db
    .prepare(`SELECT level, created_at FROM alerts WHERE student_id = ? AND status != 'resolved' ORDER BY created_at DESC LIMIT 1`)
    .get(p.studentId) as { level: RiskLevel; created_at: number } | undefined;
  if (!p.force && last && RANK[p.risk.level] <= RANK[last.level] && now - last.created_at < config.alerts.cooldownMin * 60_000) {
    return null;
  }

  const reasons = [...(p.extraReasons ?? []), ...reasonsFrom(p.risk)];
  const excerpt = p.excerpt ? p.excerpt.slice(0, 160) : null;
  const expires = now + config.retention.textHours * 3_600_000;
  const info = db
    .prepare(`INSERT INTO alerts (student_id, session_id, level, score, reasons, excerpt, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(p.studentId, p.sessionId, p.risk.level, p.risk.score, JSON.stringify(reasons), excerpt, now, expires);

  const tutors = db
    .prepare(`SELECT t.id, t.name, t.role, t.contact FROM tutors t JOIN student_tutors st ON st.tutor_id = t.id WHERE st.student_id = ?`)
    .all(p.studentId) as AlertRecord["tutors"];

  const alert: AlertRecord = {
    id: Number(info.lastInsertRowid),
    studentId: p.studentId,
    sessionId: p.sessionId,
    level: p.risk.level,
    score: p.risk.score,
    reasons,
    excerpt,
    status: "open",
    createdAt: now,
    tutors,
  };
  alertBus.emit("alert", alert);
  void notifyWebhook(alert);
  return alert;
}

async function notifyWebhook(alert: AlertRecord) {
  if (!config.alertWebhookUrl) return;
  try {
    await fetch(config.alertWebhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "seeu.alert", alert }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    console.error("[alerts] webhook falló:", (err as Error).message);
  }
}
