// Configuración central. Todos los umbrales son ajustables por variables de entorno.
const num = (k: string, d: number) => (process.env[k] ? Number(process.env[k]) : d);

export const config = {
  port: num("PORT", 3000),
  dbPath: process.env.DB_PATH ?? "seeu.db",
  timezone: process.env.TZ_LOCAL ?? "America/Santiago",
  staffToken: process.env.STAFF_TOKEN ?? "dev-staff-token",
  alertWebhookUrl: process.env.ALERT_WEBHOOK_URL, // opcional: integración con el establecimiento
  /** Crea un estudiante de demostración desde el navegador (solo hackathon / desarrollo). */
  demoMode: process.env.DEMO_MODE === "1",
  /** Carpeta del front que sirve el backend (por defecto ../public del repo). */
  publicDir: process.env.PUBLIC_DIR,

  llm: {
    model: process.env.LLM_MODEL ?? process.env.MODEL ?? "claude-sonnet-5-5",
    effort: (process.env.LLM_EFFORT ?? "low") as "low" | "medium" | "high",
    maxTokens: num("LLM_MAX_TOKENS", 1024),
    historyTurns: num("LLM_HISTORY_TURNS", 20),
  },

  retention: {
    textHours: num("RETENTION_TEXT_HOURS", 48), // retención de caracteres: 2 días
    purgeEveryMin: num("PURGE_EVERY_MIN", 10),
  },

  signals: {
    nightStartHour: num("NIGHT_START_HOUR", 0),
    nightEndHour: num("NIGHT_END_HOUR", 5),
    burstCount: num("BURST_COUNT", 5), // N mensajes...
    burstWindowSec: num("BURST_WINDOW_SEC", 30), // ...dentro de esta ventana
    longSessionMin: num("LONG_SESSION_MIN", 40), // umbral 30–45 min
    sessionIdleGapMin: num("SESSION_IDLE_GAP_MIN", 10), // pausa que corta la continuidad
    retryShortBotChars: num("RETRY_SHORT_BOT_CHARS", 80),
    retryCount: num("RETRY_COUNT", 3),
    composeLongMs: num("COMPOSE_LONG_MS", 90_000),
    deletionRatio: num("DELETION_RATIO", 0.5),
    lengthSpikeZ: num("LENGTH_SPIKE_Z", 2.5),
    dailyOpens: num("DAILY_OPENS", 6),
  },

  alerts: {
    cooldownMin: num("ALERT_COOLDOWN_MIN", 30), // evita spam de alertas repetidas
  },
};
