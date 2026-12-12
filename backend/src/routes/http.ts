import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { DB } from "../db.js";
import { newId, newToken } from "../ids.js";
import { closeSession, openSession, recordCheckin } from "../monitor.js";
import { requireStaff, studentFromRequest } from "./auth.js";

const Mood = z.enum(["bien", "regular", "mal", "crisis"]);

export function registerHttp(app: FastifyInstance, db: DB) {
  app.get("/health", async () => ({ ok: true, service: "seeu" }));

  // ---------- Estudiante ----------
  app.post("/api/students/me/consent", async (req, reply) => {
    const st = studentFromRequest(db, req);
    if (!st) return reply.code(401).send({ error: "unauthorized" });
    const { accepted } = z.object({ accepted: z.boolean() }).parse(req.body);
    db.prepare(`UPDATE students SET consent_at = ? WHERE id = ?`).run(accepted ? Date.now() : null, st.id);
    return { consent: accepted };
  });

  app.post("/api/sessions", async (req, reply) => {
    const st = studentFromRequest(db, req);
    if (!st) return reply.code(401).send({ error: "unauthorized" });
    if (!st.consent_at) return reply.code(403).send({ error: "consent_required" });
    return openSession(db, st.id);
  });

  app.post<{ Params: { id: string } }>("/api/sessions/:id/close", async (req, reply) => {
    const st = studentFromRequest(db, req);
    if (!st) return reply.code(401).send({ error: "unauthorized" });
    closeSession(db, req.params.id);
    return { ok: true };
  });

  app.post("/api/checkins", async (req, reply) => {
    const st = studentFromRequest(db, req);
    if (!st) return reply.code(401).send({ error: "unauthorized" });
    const body = z.object({ mood: Mood, sessionId: z.string().optional() }).parse(req.body);
    const { risk } = recordCheckin(db, { studentId: st.id, sessionId: body.sessionId, mood: body.mood });
    // Al estudiante no se le expone el puntaje; solo si debe mostrarse apoyo.
    return { ok: true, showSupport: risk.level === "alto" || risk.level === "critico" };
  });

  // ---------- Establecimiento / staff ----------
  app.register(async (staff) => {
    staff.addHook("onRequest", requireStaff);

    staff.post("/api/institutions", async (req) => {
      const { name } = z.object({ name: z.string().min(1) }).parse(req.body);
      const id = newId();
      db.prepare(`INSERT INTO institutions (id, name, created_at) VALUES (?,?,?)`).run(id, name, Date.now());
      return { id, name };
    });

    staff.post("/api/tutors", async (req) => {
      const b = z
        .object({
          institutionId: z.string(),
          name: z.string().min(1),
          role: z.enum(["tutor", "orientador", "psicologo", "apoderado"]).default("tutor"),
          contact: z.string().optional(),
        })
        .parse(req.body);
      const id = newId();
      db.prepare(`INSERT INTO tutors (id, institution_id, name, role, contact, created_at) VALUES (?,?,?,?,?,?)`)
        .run(id, b.institutionId, b.name, b.role, b.contact ?? null, Date.now());
      return { id, ...b };
    });

    staff.post("/api/students", async (req) => {
      const b = z.object({ institutionId: z.string(), alias: z.string().min(1), tutorIds: z.array(z.string()).default([]) }).parse(req.body);
      const id = newId();
      const token = newToken();
      const link = db.prepare(`INSERT INTO student_tutors (student_id, tutor_id) VALUES (?,?)`);
      db.transaction(() => {
        db.prepare(`INSERT INTO students (id, institution_id, alias, token, created_at) VALUES (?,?,?,?,?)`).run(id, b.institutionId, b.alias, token, Date.now());
        for (const t of b.tutorIds) link.run(id, t);
      })();
      return { id, alias: b.alias, token };
    });

    staff.get("/api/dashboard", async (req) => {
      const { institutionId } = z.object({ institutionId: z.string().optional() }).parse(req.query);
      return db
        .prepare(
          `SELECT s.id, s.alias, s.institution_id AS institutionId,
                  r.score, r.level, r.created_at AS updatedAt,
                  (SELECT COUNT(*) FROM alerts a WHERE a.student_id = s.id AND a.status = 'open') AS openAlerts
           FROM students s
           LEFT JOIN risk_snapshots r ON r.id = (SELECT id FROM risk_snapshots WHERE student_id = s.id ORDER BY created_at DESC LIMIT 1)
           WHERE (? IS NULL OR s.institution_id = ?)
           ORDER BY COALESCE(r.score, 0) DESC`,
        )
        .all(institutionId ?? null, institutionId ?? null);
    });

    staff.get<{ Params: { id: string } }>("/api/students/:id/risk", async (req) => {
      const { days } = z.object({ days: z.coerce.number().min(1).max(90).default(7) }).parse(req.query);
      const since = Date.now() - days * 86_400_000;
      const rows = db
        .prepare(`SELECT score, level, components, session_id AS sessionId, created_at AS at FROM risk_snapshots WHERE student_id = ? AND created_at >= ? ORDER BY created_at`)
        .all(req.params.id, since) as Array<{ components: string } & Record<string, unknown>>;
      const checkins = db.prepare(`SELECT mood, created_at AS at FROM checkins WHERE student_id = ? AND created_at >= ? ORDER BY created_at`).all(req.params.id, since);
      const sessions = db
        .prepare(`SELECT id, started_at AS startedAt, ended_at AS endedAt, active_ms AS activeMs FROM sessions WHERE student_id = ? AND started_at >= ? ORDER BY started_at`)
        .all(req.params.id, since);
      return { history: rows.map((r) => ({ ...r, components: JSON.parse(r.components) })), checkins, sessions };
    });

    staff.get("/api/alerts", async (req) => {
      const { status } = z.object({ status: z.enum(["open", "acknowledged", "resolved"]).optional() }).parse(req.query);
      const rows = db
        .prepare(`SELECT a.*, s.alias FROM alerts a JOIN students s ON s.id = a.student_id WHERE (? IS NULL OR a.status = ?) ORDER BY a.created_at DESC LIMIT 200`)
        .all(status ?? null, status ?? null) as Array<{ reasons: string } & Record<string, unknown>>;
      return rows.map((r) => ({ ...r, reasons: JSON.parse(r.reasons) }));
    });

    staff.patch<{ Params: { id: string } }>("/api/alerts/:id", async (req, reply) => {
      const b = z.object({ status: z.enum(["acknowledged", "resolved"]), handledBy: z.string().optional() }).parse(req.body);
      const r = db.prepare(`UPDATE alerts SET status = ?, handled_by = COALESCE(?, handled_by) WHERE id = ?`).run(b.status, b.handledBy ?? null, req.params.id);
      if (!r.changes) return reply.code(404).send({ error: "not_found" });
      return { ok: true };
    });
  });
}
