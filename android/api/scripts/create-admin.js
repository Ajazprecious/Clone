import { pool } from "../src/db.js";
import { passwordHash } from "../src/auth.js";
import { id } from "../src/util.js";
// Environment only: no credentials in shell arguments or source. Remove ADMIN_PASSWORD after use.
const email = process.env.ADMIN_EMAIL?.toLowerCase(),
  password = process.env.ADMIN_PASSWORD;
try {
  if (!email || !password || password.length < 16)
    throw Error(
      "Set ADMIN_EMAIL and ADMIN_PASSWORD (16+ characters) for this command only",
    );
  await pool.query(
    "INSERT INTO users(id,email,password_hash,full_name,role,verified) VALUES($1,$2,$3,'Owner','admin',true) ON CONFLICT(email) DO NOTHING",
    [id(), email, await passwordHash(password)],
  );
  console.log("Admin creation complete; existing accounts were not changed.");
} finally {
  await pool.end();
}
