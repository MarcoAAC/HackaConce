import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { ZodError } from "zod";
import type { DB } from "./db.js";
import { streamReply } from "./llm/assistant.js";
import { registerHttp } from "./routes/http.js";
import { registerWs, type ReplyFn } from "./routes/ws.js";

export async function buildApp(db: DB, opts: { reply?: ReplyFn; logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false });
  await app.register(cors, { origin: true });
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "validation", issues: err.issues });
    app.log.error(err);
    return reply.code(500).send({ error: "internal" });
  });
  registerHttp(app, db);
  // Sirve el front (public/ del repo) en el mismo origen: un solo servidor, sin CORS.
  const publicDir = config.publicDir ?? fileURLToPath(new URL("../../public", import.meta.url));
  if (existsSync(publicDir)) await app.register(fastifyStatic, { root: publicDir });
  registerWs(app, db, opts.reply ?? streamReply);
  return app;
}
