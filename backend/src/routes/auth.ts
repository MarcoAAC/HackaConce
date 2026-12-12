import type { FastifyReply, FastifyRequest } from "fastify";
import { timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import type { DB } from "../db.js";

const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function bearer(req: FastifyRequest): string | undefined {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) return h.slice(7);
  return (req.query as Record<string, string> | undefined)?.token;
}

export function isStaff(req: FastifyRequest) {
  const t = bearer(req);
  return !!t && safeEq(t, config.staffToken);
}

export function requireStaff(req: FastifyRequest, reply: FastifyReply, done: () => void) {
  if (!isStaff(req)) return void reply.code(401).send({ error: "unauthorized" });
  done();
}

export interface StudentRow {
  id: string;
  institution_id: string;
  alias: string;
  consent_at: number | null;
}

export function studentFromRequest(db: DB, req: FastifyRequest): StudentRow | undefined {
  const t = bearer(req);
  if (!t) return undefined;
  return db.prepare(`SELECT id, institution_id, alias, consent_at FROM students WHERE token = ?`).get(t) as StudentRow | undefined;
}
