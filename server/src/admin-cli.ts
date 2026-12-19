import { addAssignment, findRoleByKey } from "./db/access.ts";
import { appendAudit } from "./db/audit.ts";
import { createPool } from "./db/pool.ts";
import { findUserByEmail } from "./db/users.ts";
import { loadConfig } from "./config.ts";

/**
 * Break-glass recovery run on the server: node dist/admin-cli.js grant-admin someone@example.com
 * The person must have signed in at least once. There is no password back door.
 */
async function main() {
  const [command, email] = process.argv.slice(2);
  if (command !== "grant-admin" || !email) {
    console.error("Usage: admin-cli grant-admin <email>");
    process.exit(2);
  }
  const pool = createPool(loadConfig());
  try {
    const user = await findUserByEmail(pool, email);
    if (!user) {
      console.error(
        `No user with email ${email}. They must sign in once first.`,
      );
      process.exit(1);
    }
    const role = await findRoleByKey(pool, "org_admin");
    if (!role)
      throw new Error("Roles are not seeded. Run the migrate job first.");
    await addAssignment(
      pool,
      {
        subjectType: "user",
        subjectId: user.id,
        roleId: role.id,
        scope: { type: "org", id: null },
      },
      null,
    );
    await appendAudit(pool, {
      actorId: null,
      actorLabel: "admin-cli",
      action: "access.assign",
      targetType: "user",
      targetId: user.id,
      after: { role: "org_admin" },
    });
    console.log(`${email} is now an Org Admin.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
