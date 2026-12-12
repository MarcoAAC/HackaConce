import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";
import { SYSTEM_PROMPT } from "./prompts.js";

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic()); // ANTHROPIC_API_KEY desde el entorno

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

const SAFE_FALLBACK =
  "Te leo, y me importa lo que estás viviendo. Ahora mismo no puedo responderte bien, pero no estás solo/a: si estás en riesgo llama al *4141 (gratis, 24/7) o habla con un adulto de confianza.";

/**
 * Responde en streaming. `onDelta` recibe cada fragmento para enviarlo de inmediato por WS
 * (mínima latencia percibida). `operatorNote` es una instrucción de sistema a mitad de
 * conversación (modo contención/crisis) que no invalida el caché del prompt de sistema.
 */
export async function streamReply(
  history: ChatTurn[],
  onDelta: (text: string) => void,
  operatorNote?: string | null,
  signal?: AbortSignal,
): Promise<string> {
  const messages: Anthropic.Beta.BetaMessageParam[] = mergeTurns(history);
  if (operatorNote) messages.push({ role: "system", content: operatorNote });

  try {
    const stream = getClient().beta.messages.stream(
      {
        model: config.llm.model,
        max_tokens: config.llm.maxTokens,
        output_config: { effort: config.llm.effort },
        system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        messages,
      },
      { signal },
    );
    let full = "";
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        full += event.delta.text;
        onDelta(event.delta.text);
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal" || !full.trim()) {
      onDelta(SAFE_FALLBACK);
      return SAFE_FALLBACK;
    }
    return full;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) console.error("[llm] API key inválida o ausente");
    else if (err instanceof Anthropic.RateLimitError) console.error("[llm] rate limit");
    else if (err instanceof Anthropic.APIError) console.error("[llm] error de API:", err.status, err.message);
    else console.error("[llm] error:", (err as Error).message);
    onDelta(SAFE_FALLBACK);
    return SAFE_FALLBACK;
  }
}

/** La API exige alternancia user/assistant y empezar con user. */
function mergeTurns(history: ChatTurn[]): Anthropic.Beta.BetaMessageParam[] {
  const out: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const t of history) {
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content += `\n\n${t.text}`;
    else out.push({ role: t.role, content: t.text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}
