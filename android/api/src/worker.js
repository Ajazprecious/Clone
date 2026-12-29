import "dotenv/config";
import { setTimeout } from "node:timers/promises";
import { pool } from "./db.js";
import { runOne, schedule, mailer } from "./jobs.js";
import { flutterwave } from "./providers.js";
let stop = false;
process.on("SIGTERM", () => {
  stop = true;
});
process.on("SIGINT", () => {
  stop = true;
});
const deps = {
  provider: flutterwave(process.env),
  sendMail: mailer(process.env),
};
let nextSchedule = 0;
try {
  while (!stop) {
    try {
      if (Date.now() >= nextSchedule) {
        await schedule(pool, process.env);
        nextSchedule = Date.now() + 60000;
      }
      if (!(await runOne(pool, deps))) await setTimeout(1000);
    } catch (e) {
      console.error(
        JSON.stringify({ worker_error: e.code || e.status || "internal" }),
      );
      await setTimeout(5000);
    }
  }
} finally {
  await pool.end();
}
