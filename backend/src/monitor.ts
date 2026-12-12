import { config } from "./config.js";
import type { DB } from "./db.js";
import { newId } from "./ids.js";
import { maybeRaiseAlert, type AlertRecord } from "./alerts.js";
import { detectSignals, localHour, type ComposeTelemetry } from "./risk/behavior.js";
import { composeRisk, type Mood, type RiskResult } from "./risk/engine.js";
import { logitToProb, scoreText, updateSessionLogit } from "./risk/text.js";

/** Estado caliente por sesión en memoria: evita consultas en el camino crítico. */
interface SessionState {
  studentId: string;
  textLogit?: number;
  userTimes: number[];
  turns: Array<{ role: "user" | "assistant"; length: number }>;
  latestMood?: Mood;
  opensToday: number;
  lastRisk?: RiskResult;
}
const state = new Map<string, SessionState>();

const startOfLocalDay = (now: number) => {
  // Aproximación: retrocede hasta que la hora local cambie de día (precisión de 1 h, suficiente aquí).
  const hour = localHour(now);
  const d = new Date(now);
  d.setMinutes(0, 0, 0);
  return d.getTime() - hour * 3_600_000;
};

export function countOpensToday(db: DB, studentId: string, now = Date.now()): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM sessions WHERE student_id = ? AND started_at >= ?`)
    .get(studentId, startOfLocalDay(now)) as { n: number };
  return row.n;
}

export function openSession(db: DB, studentId: string, now = Date.now()) {
  const id = newId();
  db.prepare(`INSERT INTO sessions (id, student_id, started_at, last_activity_at) VALUES (?,?,?,?)`).run(id, studentId, now, now);
  const opensToday = countOpensToday(db, studentId, now);
  state.set(id, { studentId, userTimes: [], turns: [], opensToday });
  return { sessionId: id, opensToday };
}

function getState(db: DB, sessionId: string): SessionState {
  let s = state.get(sessionId);
  if (s) return s;
  // Rehidratación tras reinicio del servidor.
  const sess = db.prepare(`SELECT student_id FROM sessions WHERE id = ?`).get(sessionId) as { student_id: string } | undefined;
  if (!sess) throw new Error("session_not_found");
  const rows = db
    .prepare(`SELECT role, length, created_at, text_risk FROM messages WHERE session_id = ? ORDER BY created_at`)
    .all(sessionId) as Array<{ role: "user" | "assistant"; length: number; created_at: number; text_risk: number | null }>;
  s = { studentId: sess.student_id, userTimes: [], turns: [], opensToday: countOpensToday(db, sess.student_id) };
  for (const r of rows) {
    s.turns.push({ role: r.role, length: r.length });
    if (r.role === "user") {
      s.userTimes.push(r.created_at);
      if (r.text_risk != null) s.textLogit = updateSessionLogit(s.textLogit, Math.log(r.text_risk / (1 - r.text_risk)));
    }
  }
  const mood = db.prepare(`SELECT mood FROM checkins WHERE session_id = ? ORDER BY created_at DESC LIMIT 1`).get(sessionId) as { mood: Mood } | undefined;
  s.latestMood = mood?.mood;
  state.set(sessionId, s);
  return s;
}

/** Actualiza el tiempo activo continuo; una pausa larga reinicia la continuidad. */
function touchSession(db: DB, sessionId: string, now: number): number {
  const row = db.prepare(`SELECT last_activity_at, active_ms FROM sessions WHERE id = ?`).get(sessionId) as { last_activity_at: number; active_ms: number };
  const gap = now - row.last_activity_at;
  const active = gap <= config.signals.sessionIdleGapMin * 60_000 ? row.active_ms + gap : 0;
  db.prepare(`UPDATE sessions SET last_activity_at = ?, active_ms = ? WHERE id = ?`).run(now, active, sessionId);
  return active;
}

function recentUserLengths(db: DB, studentId: string): number[] {
  return (db.prepare(`SELECT length FROM messages WHERE student_id = ? AND role = 'user' ORDER BY created_at DESC LIMIT 30`).all(studentId) as Array<{ length: number }>).map((r) => r.length);
}

function snapshot(db: DB, studentId: string, sessionId: string | null, risk: RiskResult, now: number) {
  db.prepare(`INSERT INTO risk_snapshots (student_id, session_id, score, level, components, created_at) VALUES (?,?,?,?,?,?)`)
    .run(studentId, sessionId, risk.score, risk.level, JSON.stringify(risk.components), now);
}

export interface AnalysisResult {
  messageId: number;
  risk: RiskResult;
  alert: AlertRecord | null;
}

export function recordUserMessage(
  db: DB,
  p: { sessionId: string; text: string; compose?: ComposeTelemetry; now?: number },
): AnalysisResult {
  const now = p.now ?? Date.now();
  const s = getState(db, p.sessionId);
  const activeMs = touchSession(db, p.sessionId, now);
  const historyLengths = recentUserLengths(db, s.studentId);

  const text = scoreText(p.text);
  s.textLogit = updateSessionLogit(s.textLogit, text.logit);
  s.userTimes.push(now);
  if (s.userTimes.length > 50) s.userTimes.shift();
  s.turns.push({ role: "user", length: p.text.length });
  if (s.turns.length > 20) s.turns.shift();

  const signals = detectSignals({
    now,
    userMessageTimes: s.userTimes,
    sessionActiveMs: activeMs,
    historyLengths,
    currentLength: p.text.length,
    compose: p.compose,
    recentTurns: s.turns,
    opensToday: s.opensToday,
  });

  // Un trigger crítico se evalúa sobre el mensaje actual, no sobre el suavizado.
  const textProbability = Math.max(logitToProb(s.textLogit), text.trigger ? text.probability : 0);
  const risk = composeRisk({ textProbability, text, signals, latestMood: s.latestMood });
  s.lastRisk = risk;

  const info = db
    .prepare(`INSERT INTO messages (session_id, student_id, role, text, length, compose_ms, deletions, keystrokes, text_risk, created_at, expires_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(p.sessionId, s.studentId, "user", p.text, p.text.length, p.compose?.durationMs ?? null, p.compose?.deletions ?? null,
      p.compose?.keystrokes ?? null, text.probability, now, now + config.retention.textHours * 3_600_000);
  snapshot(db, s.studentId, p.sessionId, risk, now);
  const alert = maybeRaiseAlert(db, { studentId: s.studentId, sessionId: p.sessionId, risk, excerpt: p.text, now });
  return { messageId: Number(info.lastInsertRowid), risk, alert };
}

export function recordAssistantMessage(db: DB, p: { sessionId: string; text: string; now?: number }) {
  const now = p.now ?? Date.now();
  const s = getState(db, p.sessionId);
  s.turns.push({ role: "assistant", length: p.text.length });
  if (s.turns.length > 20) s.turns.shift();
  touchSession(db, p.sessionId, now);
  db.prepare(`INSERT INTO messages (session_id, student_id, role, text, length, created_at, expires_at) VALUES (?,?,?,?,?,?,?)`)
    .run(p.sessionId, s.studentId, "assistant", p.text, p.text.length, now, now + config.retention.textHours * 3_600_000);
}

export function recordCheckin(db: DB, p: { studentId: string; sessionId?: string; mood: Mood; now?: number }) {
  const now = p.now ?? Date.now();
  db.prepare(`INSERT INTO checkins (student_id, session_id, mood, created_at) VALUES (?,?,?,?)`).run(p.studentId, p.sessionId ?? null, p.mood, now);
  const s = p.sessionId ? getState(db, p.sessionId) : undefined;
  if (s) s.latestMood = p.mood;
  const risk = composeRisk({
    textProbability: s?.textLogit !== undefined ? logitToProb(s.textLogit) : 0,
    signals: [],
    latestMood: p.mood,
  });
  if (s) s.lastRisk = risk;
  snapshot(db, p.studentId, p.sessionId ?? null, risk, now);
  const alert = maybeRaiseAlert(db, { studentId: p.studentId, sessionId: p.sessionId ?? null, risk, now });
  return { risk, alert };
}

export function sessionHasCheckin(db: DB, sessionId: string): boolean {
  return !!db.prepare(`SELECT 1 FROM checkins WHERE session_id = ? LIMIT 1`).get(sessionId);
}

export function currentRisk(sessionId: string): RiskResult | undefined {
  return state.get(sessionId)?.lastRisk;
}

export function closeSession(db: DB, sessionId: string, now = Date.now()) {
  db.prepare(`UPDATE sessions SET ended_at = ? WHERE id = ? AND ended_at IS NULL`).run(now, sessionId);
  state.delete(sessionId);
}

/** Historial para el LLM: solo texto aún retenido (≤ 48 h). */
export function llmHistory(db: DB, studentId: string, limit = config.llm.historyTurns) {
  const rows = db
    .prepare(`SELECT role, text FROM messages WHERE student_id = ? AND text IS NOT NULL ORDER BY created_at DESC LIMIT ?`)
    .all(studentId, limit) as Array<{ role: "user" | "assistant"; text: string }>;
  return rows.reverse();
}
