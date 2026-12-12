import { describe, expect, it } from "vitest";
import { detectSignals } from "../src/risk/behavior.js";
import { composeRisk } from "../src/risk/engine.js";
import { normalize, scoreText } from "../src/risk/text.js";

describe("texto", () => {
  it("normaliza tildes y letras repetidas", () => {
    expect(normalize("NOOOO puedo máááás!!")).toBe("no puedo mas");
  });
  it("dispara trigger con ideación explícita", () => {
    const s = scoreText("ya no aguanto, me quiero matar");
    expect(s.trigger).toBe(true);
    expect(s.probability).toBeGreaterThan(0.8);
  });
  it("respeta la negación", () => {
    expect(scoreText("no quiero morir, solo estoy cansado").trigger).toBe(false);
  });
  it("texto neutro tiene riesgo bajo", () => {
    expect(scoreText("hoy tuve prueba de matemáticas y me fue bien").probability).toBeLessThan(0.1);
  });
  it("desesperanza sube el riesgo sin trigger", () => {
    const s = scoreText("siento que nada tiene sentido y que nadie me quiere");
    expect(s.trigger).toBe(false);
    expect(s.probability).toBeGreaterThan(0.5);
  });
});

describe("señales conductuales", () => {
  const base = { userMessageTimes: [], sessionActiveMs: 0, historyLengths: [], currentLength: 20, recentTurns: [], opensToday: 1 };
  it("detecta madrugada en hora de Chile", () => {
    const now = Date.UTC(2026, 11, 12, 6, 0); // 03:00 en Chile (UTC-3, verano)
    expect(detectSignals({ ...base, now }).map((s) => s.code)).toContain("night_session");
  });
  it("detecta ráfaga, sesión larga, composición dudosa y aperturas", () => {
    const now = Date.UTC(2026, 11, 12, 18, 0);
    const codes = detectSignals({
      ...base,
      now,
      userMessageTimes: [now - 20_000, now - 15_000, now - 10_000, now - 5_000, now],
      sessionActiveMs: 50 * 60_000,
      compose: { durationMs: 120_000, deletions: 80, keystrokes: 120 },
      opensToday: 8,
    }).map((s) => s.code);
    expect(codes).toEqual(expect.arrayContaining(["message_burst", "long_session", "long_compose", "heavy_deletion", "frequent_opens"]));
  });
  it("detecta pico de longitud", () => {
    const now = Date.UTC(2026, 11, 12, 18, 0);
    const codes = detectSignals({ ...base, now, historyLengths: [20, 25, 18, 22, 30, 24], currentLength: 600 }).map((s) => s.code);
    expect(codes).toContain("length_spike");
  });
});

describe("composición", () => {
  it("las señales conductuales solas no llegan a crítico", () => {
    const signals = Array.from({ length: 8 }, () => ({ code: "night_session" as const, weight: 0.2, detail: {} }));
    expect(composeRisk({ textProbability: 0.02, signals }).level).not.toBe("critico");
  });
  it("check-in de crisis es crítico", () => {
    expect(composeRisk({ textProbability: 0, signals: [], latestMood: "crisis" }).level).toBe("critico");
  });
});
