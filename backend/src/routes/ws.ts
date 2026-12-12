import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { z } from "zod";
import { alertBus, type AlertRecord } from "../alerts.js";
import type { DB } from "../db.js";
import type { ChatTurn } from "../llm/assistant.js";
import { CRISIS_RESOURCES, modeInstruction } from "../llm/prompts.js";
import { llmHistory, recordAssistantMessage, recordCheckin, recordUserMessage, sessionHasCheckin } from "../monitor.js";
import { isStaff, studentFromRequest } from "./auth.js";

export type ReplyFn = (history: ChatTurn[], onDelta: (t: string) => void, note?: string | null, signal?: AbortSignal) => Promise<string>;

const CHECKIN_OPTIONS = [
  { mood: "bien", label: "Bien", icon: "🙂" },
  { mood: "regular", label: "Más o menos", icon: "😐" },
  { mood: "mal", label: "Mal", icon: "😔" },
  { mood: "crisis", label: "Muy mal / necesito ayuda", icon: "🆘" },
];
const MID_SESSION_CHECKIN_AFTER = 6; // mensajes del usuario

const ClientMsg = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("message"),
    text: z.string().min(1).max(4000),
    compose: z
      .object({ durationMs: z.number().nonnegative().optional(), deletions: z.number().int().nonnegative().optional(), keystrokes: z.number().int().nonnegative().optional() })
      .optional(),
  }),
  z.object({ type: z.literal("checkin"), mood: z.enum(["bien", "regular", "mal", "crisis"]) }),
  z.object({ type: z.literal("checkin_dismiss") }),
]);

const send = (ws: WebSocket, msg: unknown) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));

export function registerWs(app: FastifyInstance, db: DB, reply: ReplyFn) {
  // ---------- Chat del estudiante ----------
  app.get("/ws/chat", { websocket: true }, (ws, req) => {
    const st = studentFromRequest(db, req);
    const { sessionId } = req.query as { sessionId?: string };
    const owns = sessionId && st && db.prepare(`SELECT 1 FROM sessions WHERE id = ? AND student_id = ? AND ended_at IS NULL`).get(sessionId, st.id);
    if (!st || !st.consent_at || !owns) {
      send(ws, { type: "error", code: "unauthorized" });
      return ws.close(4401);
    }

    let userCount = 0;
    let checkinOffered = sessionHasCheckin(db, sessionId);
    let lastMood: string | undefined;
    let busy: AbortController | null = null;

    // Check-in voluntario al inicio
    if (!checkinOffered) {
      send(ws, { type: "checkin_prompt", question: "¿Cómo vienes hoy?", options: CHECKIN_OPTIONS, optional: true });
      checkinOffered = true;
    }

    ws.on("message", async (raw) => {
      let msg: z.infer<typeof ClientMsg>;
      try {
        msg = ClientMsg.parse(JSON.parse(raw.toString()));
      } catch {
        return send(ws, { type: "error", code: "bad_message" });
      }

      if (msg.type === "checkin_dismiss") return;

      if (msg.type === "checkin") {
        lastMood = msg.mood;
        const { risk } = recordCheckin(db, { studentId: st.id, sessionId, mood: msg.mood });
        send(ws, { type: "checkin_ack" });
        if (msg.mood === "crisis" || risk.level === "critico") send(ws, { type: "resources", items: CRISIS_RESOURCES });
        // Si marca malestar, el asistente toma la iniciativa con contención.
        if (msg.mood === "mal" || msg.mood === "crisis") {
          await respond(modeInstruction(risk.level, msg.mood) + "\nEl estudiante aún no ha escrito: inicia tú la conversación con una pregunta cálida.", true);
        }
        return;
      }

      // Mensaje de texto: análisis de riesgo síncrono (µs) antes de llamar al LLM.
      userCount++;
      const { risk } = recordUserMessage(db, { sessionId, text: msg.text, compose: msg.compose });
      if (risk.level === "critico") send(ws, { type: "resources", items: CRISIS_RESOURCES });
      await respond(modeInstruction(risk.level, lastMood));
      lastMood = undefined;

      if (userCount === MID_SESSION_CHECKIN_AFTER && !sessionHasCheckin(db, sessionId)) {
        send(ws, { type: "checkin_prompt", question: "¿Cómo te vas sintiendo?", options: CHECKIN_OPTIONS, optional: true });
      }
    });

    async function respond(note: string | null, botInitiated = false) {
      busy?.abort(); // si llega otro mensaje, se corta la respuesta anterior
      const ctrl = new AbortController();
      busy = ctrl;
      const history = llmHistory(db, st!.id);
      if (botInitiated && !history.length) history.push({ role: "user", text: "(El estudiante acaba de abrir el chat.)" });
      send(ws, { type: "assistant_start" });
      const text = await reply(history, (t) => !ctrl.signal.aborted && send(ws, { type: "delta", text: t }), note, ctrl.signal);
      if (ctrl.signal.aborted) return;
      recordAssistantMessage(db, { sessionId: sessionId!, text });
      send(ws, { type: "assistant_end" });
      busy = null;
    }

    ws.on("close", () => busy?.abort());
  });

  // ---------- Panel del establecimiento: alertas en tiempo real ----------
  app.get("/ws/staff", { websocket: true }, (ws, req) => {
    if (!isStaff(req)) {
      send(ws, { type: "error", code: "unauthorized" });
      return ws.close(4401);
    }
    const onAlert = (a: AlertRecord) => send(ws, { type: "alert", alert: a });
    alertBus.on("alert", onAlert);
    ws.on("close", () => alertBus.off("alert", onAlert));
  });
}
