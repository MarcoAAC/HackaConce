import { config } from "./config.js";
import type { DB } from "./db.js";

/**
 * Retención de caracteres por 2 días: borra el texto (mensajes y extractos de alertas)
 * pero conserva las métricas numéricas para el seguimiento longitudinal.
 */
export function purgeExpiredText(db: DB, now = Date.now()) {
  const m = db.prepare(`UPDATE messages SET text = NULL WHERE text IS NOT NULL AND expires_at <= ?`).run(now);
  const a = db.prepare(`UPDATE alerts SET excerpt = NULL WHERE excerpt IS NOT NULL AND expires_at <= ?`).run(now);
  return { messages: m.changes, alerts: a.changes };
}

export function startRetentionJob(db: DB) {
  purgeExpiredText(db);
  const t = setInterval(() => purgeExpiredText(db), config.retention.purgeEveryMin * 60_000);
  t.unref();
  return () => clearInterval(t);
}
