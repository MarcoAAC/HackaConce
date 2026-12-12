import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { config } from "../src/config.js";
import { openDb } from "../src/db.js";
import { purgeExpiredText } from "../src/retention.js";

const STAFF = { authorization: "Bearer dev-staff-token" };
config.demoMode = true;
const db = openDb(":memory:");
const notes: Array<string | null | undefined> = [];
const app = await buildApp(db, {
  reply: async (_h, onDelta, note) => {
    notes.push(note);
    onDelta("Te escucho.");
    return "Te escucho.";
  },
});

let token = "";
let studentId = "";
beforeAll(async () => {
  await app.ready();
  const inst = (await app.inject({ method: "POST", url: "/api/institutions", headers: STAFF, payload: { name: "Liceo Conce" } })).json();
  const tutor = (await app.inject({ method: "POST", url: "/api/tutors", headers: STAFF, payload: { institutionId: inst.id, name: "Orientadora", role: "orientador" } })).json();
  const st = (await app.inject({ method: "POST", url: "/api/students", headers: STAFF, payload: { institutionId: inst.id, alias: "E-01", tutorIds: [tutor.id] } })).json();
  token = st.token;
  studentId = st.id;
});
afterAll(() => app.close());

const auth = () => ({ authorization: `Bearer ${token}` });

function collect(ws: import("ws").WebSocket, msgs: any[]) {
  ws.on("message", (d) => msgs.push(JSON.parse(d.toString())));
}
const waitFor = async (pred: () => boolean, ms = 2000) => {
  const t = Date.now();
  while (!pred()) {
    if (Date.now() - t > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("flujo completo", () => {
  it("exige consentimiento", async () => {
    const r = await app.inject({ method: "POST", url: "/api/sessions", headers: auth() });
    expect(r.statusCode).toBe(403);
    await app.inject({ method: "POST", url: "/api/students/me/consent", headers: auth(), payload: { accepted: true } });
  });

  it("chat: check-in, mensaje crítico, alerta al staff", async () => {
    const { sessionId } = (await app.inject({ method: "POST", url: "/api/sessions", headers: auth() })).json();
    const staffMsgs: any[] = [];
    const msgs: any[] = [];
    const staff = await app.injectWS("/ws/staff?token=dev-staff-token", {}, { onInit: (w) => collect(w, staffMsgs) });
    const ws = await app.injectWS(`/ws/chat?sessionId=${sessionId}&token=${token}`, {}, { onInit: (w) => collect(w, msgs) });

    await waitFor(() => msgs.some((m) => m.type === "checkin_prompt"));

    ws.send(JSON.stringify({ type: "message", text: "hola, hoy fue un día normal" }));
    await waitFor(() => msgs.filter((m) => m.type === "assistant_end").length === 1);
    expect(notes.at(-1)).toMatch(/^Hora local de la persona: [^\n]+$/);

    ws.send(JSON.stringify({ type: "message", text: "ya no aguanto más, quiero morir", compose: { durationMs: 100000, deletions: 50, keystrokes: 80 } }));
    await waitFor(() => msgs.filter((m) => m.type === "assistant_end").length === 2);
    expect(msgs.some((m) => m.type === "resources")).toBe(true);
    expect(notes.at(-1)).toMatch(/Modo crisis/);

    await waitFor(() => staffMsgs.some((m) => m.type === "alert"));
    const alert = staffMsgs.find((m) => m.type === "alert").alert;
    expect(alert.level).toBe("critico");
    expect(alert.reasons).toContain("keyword_trigger");
    expect(alert.tutors[0].role).toBe("orientador");
    ws.terminate();
    staff.terminate();
  });

  it("panel muestra riesgo y alertas; se puede gestionar", async () => {
    const dash = (await app.inject({ url: "/api/dashboard", headers: STAFF })).json();
    expect(dash[0].level).toBe("critico");
    const alerts = (await app.inject({ url: "/api/alerts?status=open", headers: STAFF })).json();
    const r = await app.inject({ method: "PATCH", url: `/api/alerts/${alerts[0].id}`, headers: STAFF, payload: { status: "acknowledged", handledBy: "Orientadora" } });
    expect(r.statusCode).toBe(200);
    const risk = (await app.inject({ url: `/api/students/${studentId}/risk`, headers: STAFF })).json();
    expect(risk.history.length).toBeGreaterThan(0);
  });

  it("purga el texto a las 48 h pero conserva métricas", () => {
    const res = purgeExpiredText(db, Date.now() + 49 * 3_600_000);
    expect(res.messages).toBeGreaterThan(0);
    const left = db.prepare(`SELECT COUNT(*) n FROM messages WHERE text IS NOT NULL`).get() as { n: number };
    expect(left.n).toBe(0);
    const metrics = db.prepare(`SELECT COUNT(*) n FROM messages WHERE length > 0`).get() as { n: number };
    expect(metrics.n).toBeGreaterThan(0);
  });

  it("modo demo: estudiante sin login y aviso pedido por el estudiante", async () => {
    const { token: t } = (await app.inject({ method: "POST", url: "/api/demo/student" })).json();
    const h = { authorization: `Bearer ${t}` };
    expect((await app.inject({ url: "/api/students/me", headers: h })).json().consent).toBe(false);
    const r = (await app.inject({ method: "POST", url: "/api/students/me/help-request", headers: h, payload: {} })).json();
    expect(r.notified).toBe(1);
    const alerts = (await app.inject({ url: "/api/alerts?status=open", headers: STAFF })).json();
    expect(alerts[0].reasons).toContain("student_request");
  });

  it("sirve el front y el prompt compartido", async () => {
    expect((await app.inject({ url: "/" })).statusCode).toBe(200);
    expect((await app.inject({ url: "/system.md" })).body).toMatch(/Seeu/);
  });

  it("rechaza staff sin token", async () => {
    expect((await app.inject({ url: "/api/alerts" })).statusCode).toBe(401);
  });
});
