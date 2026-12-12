import type { Signal } from "./behavior.js";
import type { TextScore } from "./text.js";

export type Mood = "bien" | "regular" | "mal" | "crisis";
export type RiskLevel = "bajo" | "moderado" | "alto" | "critico";

export const MOOD_WEIGHT: Record<Mood, number> = { bien: 0, regular: 0.05, mal: 0.3, crisis: 0.7 };

export interface RiskInput {
  /** probabilidad textual acumulada de la sesión */
  textProbability: number;
  text?: TextScore; // mensaje actual (para trigger)
  signals: Signal[];
  latestMood?: Mood;
}

export interface RiskResult {
  score: number;
  level: RiskLevel;
  trigger: boolean;
  components: {
    text: number;
    mood?: { mood: Mood; weight: number };
    signals: Array<{ code: string; weight: number }>;
    matchedCategories?: string[];
  };
}

export function levelFor(score: number): RiskLevel {
  if (score >= 0.8) return "critico";
  if (score >= 0.55) return "alto";
  if (score >= 0.3) return "moderado";
  return "bajo";
}

/**
 * Composición del puntaje: noisy-OR sobre fuentes independientes de evidencia.
 * P(riesgo) = 1 - (1 - p_texto) · (1 - p_ánimo) · Π(1 - p_señal)
 * Las señales conductuales por sí solas no pueden llevar a "crítico": solo el texto,
 * un trigger o el check-in de crisis pueden hacerlo.
 */
export function composeRisk(input: RiskInput): RiskResult {
  let notRisk = 1 - input.textProbability;
  const moodW = input.latestMood ? MOOD_WEIGHT[input.latestMood] : 0;
  notRisk *= 1 - moodW;

  let behaviorNot = 1;
  for (const s of input.signals) behaviorNot *= 1 - s.weight;
  const behavior = Math.min(1 - behaviorNot, 0.5); // techo para señales conductuales
  notRisk *= 1 - behavior;

  let score = 1 - notRisk;
  const trigger = !!input.text?.trigger;
  if (trigger) score = Math.max(score, 0.9);
  if (input.latestMood === "crisis") score = Math.max(score, 0.8);

  score = Math.round(score * 1000) / 1000;
  return {
    score,
    level: levelFor(score),
    trigger,
    components: {
      text: Math.round(input.textProbability * 1000) / 1000,
      mood: input.latestMood ? { mood: input.latestMood, weight: moodW } : undefined,
      signals: input.signals.map((s) => ({ code: s.code, weight: s.weight })),
      matchedCategories: input.text ? Object.keys(input.text.categories) : undefined,
    },
  };
}
