import Database from "better-sqlite3";
import { config } from "./config.js";

export type DB = Database.Database;

export function openDb(path = config.dbPath): DB {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}

const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS institutions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tutors (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id),
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'tutor',     -- tutor | orientador | psicologo | apoderado
  contact TEXT,                           -- email/teléfono para notificaciones
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id),
  alias TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  consent_at INTEGER,                     -- sin consentimiento no se monitorea
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS student_tutors (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  tutor_id TEXT NOT NULL REFERENCES tutors(id) ON DELETE CASCADE,
  PRIMARY KEY (student_id, tutor_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  last_activity_at INTEGER NOT NULL,
  active_ms INTEGER NOT NULL DEFAULT 0,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sessions_student ON sessions(student_id, started_at);

-- Texto: se elimina a las 48 h (ver retention.ts). Las métricas numéricas sobreviven.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  role TEXT NOT NULL,                     -- user | assistant
  text TEXT,                              -- NULL tras la purga
  length INTEGER NOT NULL,
  compose_ms INTEGER,
  deletions INTEGER,
  keystrokes INTEGER,
  text_risk REAL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_expiry ON messages(expires_at) WHERE text IS NOT NULL;

CREATE TABLE IF NOT EXISTS checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  session_id TEXT,
  mood TEXT NOT NULL,                     -- bien | regular | mal | crisis
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS risk_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  session_id TEXT,
  score REAL NOT NULL,
  level TEXT NOT NULL,
  components TEXT NOT NULL,               -- JSON con el desglose (sin texto)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_risk_student ON risk_snapshots(student_id, created_at);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  session_id TEXT,
  level TEXT NOT NULL,
  score REAL NOT NULL,
  reasons TEXT NOT NULL,                  -- JSON: códigos de señales
  excerpt TEXT,                           -- fragmento breve; también se purga a las 48 h
  status TEXT NOT NULL DEFAULT 'open',    -- open | acknowledged | resolved
  handled_by TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status, created_at);
`;
