import { buildApp } from "./app.js";
import { config } from "./config.js";
import { openDb } from "./db.js";
import { startRetentionJob } from "./retention.js";

const db = openDb();
startRetentionJob(db);
const app = await buildApp(db, { logger: true });
await app.listen({ port: config.port, host: "0.0.0.0" });

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await app.close();
    db.close();
    process.exit(0);
  });
}
