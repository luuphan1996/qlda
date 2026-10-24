const fs = require("fs");
const { randomUUID } = require("crypto");
const { Pool } = require("../services/project-service/node_modules/pg");

async function main() {
  const jobPath = process.argv[2];
  if (!jobPath || !jobPath.startsWith(`${process.cwd()}/.native/restore-jobs/`)) {
    throw new Error("Restore audit job path is invalid");
  }
  const job = JSON.parse(fs.readFileSync(jobPath, "utf8"));
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query(
      `INSERT INTO audit_logs (
         id, actor_id, actor_name, actor_role, action, entity_type, entity_id,
         details, ip_address, created_at
       ) VALUES ($1,$2,$3,$4,'restore','system_backup',$5,$6::jsonb,$7,NOW())`,
      [
        randomUUID(),
        String(job.actorId || ""),
        String(job.actorName || ""),
        String(job.actorRole || ""),
        String(job.snapshot || ""),
        JSON.stringify({
          reason: String(job.reason || ""),
          safetySnapshot: String(process.env.RESTORE_SAFETY_SNAPSHOT || ""),
          source: "system-settings-ui",
        }),
        String(job.ipAddress || ""),
      ],
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
