import { ABSOLUTIST, FIRST_PERSON, LEXICON, NEGATORS, type Category } from "./lexicon.js";

export function normalize(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // tildes
    .replace(/[.,;:!?¿¡]+/g, " . ") // la puntuación corta frases (y la negación)
    .replace(/[^a-z0-9ñ.\s]/g, " ")
    .replace(/([a-z])\1{2,}/g, "$1") // "nooooo" -> "no"
    .replace(/\s+/g, " ")
    .replace(/^[ .]+|[ .]+$/g, "");
}

export interface TextScore {
  probability: number; // 0..1
  logit: number;
  trigger: boolean; // palabra clave crítica detectada
  categories: Partial<Record<Category, number>>;
  matched: string[];
  absolutistRatio: number;
  firstPersonRatio: number;
}

const BIAS = -3.2;
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

// Pre-compilar regex una vez (latencia).
const COMPILED = LEXICON.map((t) => ({ ...t, re: new RegExp(`(?:^| )${t.pattern}(?= |$)`, "g") }));

/**
 * Puntaje probabilístico por mensaje: regresión logística sobre rasgos léxicos.
 * Corre en microsegundos, así que se ejecuta en cada mensaje en tiempo real.
 */
export function scoreText(raw: string): TextScore {
  const text = normalize(raw);
  const tokens = text ? text.split(" ").filter((t) => t !== ".") : [];
  let logit = BIAS;
  let trigger = false;
  const categories: Partial<Record<Category, number>> = {};
  const matched: string[] = [];

  for (const term of COMPILED) {
    term.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    let hits = 0;
    while ((m = term.re.exec(text))) {
      // Negación: "no quiero morir" no debe contar como "quiero morir".
      // Solo la palabra inmediatamente anterior, dentro de la misma frase.
      const prev = text.slice(0, m.index).trim().split(" ").at(-1) ?? "";
      const negated = !term.pattern.startsWith("no ") && NEGATORS.has(prev);
      if (!negated) hits++;
    }
    if (!hits) continue;
    const contribution = term.weight * Math.min(hits, 2);
    logit += contribution;
    categories[term.category] = (categories[term.category] ?? 0) + contribution;
    matched.push(term.pattern);
    if (term.trigger) trigger = true;
  }

  const n = Math.max(tokens.length, 1);
  const absolutistRatio = tokens.filter((t) => ABSOLUTIST.has(t)).length / n;
  const firstPersonRatio = tokens.filter((t) => FIRST_PERSON.has(t)).length / n;
  // Lenguaje absolutista y foco en primera persona se asocian a malestar; peso moderado
  // y solo si el mensaje tiene longitud suficiente para que el ratio sea significativo.
  if (n >= 5) logit += 4 * absolutistRatio + 2.5 * firstPersonRatio;

  return {
    probability: sigmoid(logit),
    logit,
    trigger,
    categories,
    matched,
    absolutistRatio,
    firstPersonRatio,
  };
}

/**
 * Actualización bayesiana del riesgo textual de la sesión: suavizado exponencial en
 * espacio log-odds, para que un mensaje aislado no domine pero una tendencia sí.
 */
export function updateSessionLogit(prev: number | undefined, current: number, alpha = 0.45): number {
  if (prev === undefined) return current;
  // Si el mensaje actual es más grave, se adopta más rápido (asimetría prudente).
  const a = current > prev ? Math.max(alpha, 0.7) : alpha;
  return (1 - a) * prev + a * current;
}
export const logitToProb = sigmoid;
