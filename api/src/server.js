import "dotenv/config";
import { pool } from "./db.js";
import { createApp } from "./app.js";
import { createRealtimeHub } from "./realtime.js";
if (!process.env.DATABASE_URL) throw Error("DATABASE_URL is required");
if (
  process.env.NODE_ENV === "production" &&
  (!process.env.PUBLIC_URL?.startsWith("https://") || !process.env.CORS_ORIGINS)
)
  throw Error("Production HTTPS PUBLIC_URL and CORS_ORIGINS required");
const realtime = createRealtimeHub();
const app = createApp({ db: pool, realtime });
realtime.start(pool);
const server = app.listen(Number(process.env.PORT || 8787), () =>
  console.log("FoodaNaija API ready"),
);
async function shutdown() {
  realtime.close();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
