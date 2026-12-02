/**
 * Initial administrator bootstrap.
 *
 * Creates the first administrator only when no active user exists. There is no
 * default password: ADMIN_EMAIL and ADMIN_PASSWORD must be supplied explicitly,
 * and the password must satisfy the shared password policy.
 *
 * Usage: npm run bootstrap:admin
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { passwordSchema } from "@infravault/shared";
import { z } from "zod";
import { hashPassword } from "../lib/password";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const existingUsers = await prisma.user.count({ where: { deletedAt: null } });
  if (existingUsers > 0) {
    console.log(`Infra Inventory System already has ${existingUsers} active user(s). Bootstrap is not required.`);
    return;
  }

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const firstName = process.env.ADMIN_FIRST_NAME?.trim() || "System";
  const lastName = process.env.ADMIN_LAST_NAME?.trim() || "Administrator";
  const mustChangePassword = process.env.ADMIN_MUST_CHANGE_PASSWORD !== "false";

  if (!email || !password) {
    console.error(
      [
        "Cannot bootstrap the administrator: ADMIN_EMAIL and ADMIN_PASSWORD must be set.",
        "",
        "Example:",
        "  ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='<strong password>' npm run bootstrap:admin",
        "",
        "The account is always created with a password change required on first sign-in.",
      ].join("\n"),
    );
    process.exitCode = 1;
    return;
  }

  if (!z.email().safeParse(email).success) {
    console.error("ADMIN_EMAIL is not a valid email address.");
    process.exitCode = 1;
    return;
  }

  const passwordCheck = passwordSchema.safeParse(password);
  if (!passwordCheck.success) {
    console.error("ADMIN_PASSWORD does not meet the password policy:");
    for (const issue of passwordCheck.error.issues) console.error(`  - ${issue.message}`);
    process.exitCode = 1;
    return;
  }

  const adminRole = await prisma.role.findUnique({ where: { slug: "administrator" } });
  if (!adminRole) {
    console.error("The administrator role is missing. Run `npm run db:seed` before bootstrapping.");
    process.exitCode = 1;
    return;
  }

  const passwordHash = await hashPassword(password);

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email,
        firstName,
        lastName,
        passwordHash,
        mustChangePassword,
        isActive: true,
        roles: { create: [{ roleId: adminRole.id }] },
      },
    });
    await tx.auditLog.create({
      data: {
        action: "user.bootstrap_admin",
        entityType: "user",
        entityId: created.id,
        actorEmail: "system",
        changes: { email: created.email, mustChangePassword },
      },
    });
    return created;
  });

  console.log(`Administrator created: ${user.email}`);
  console.log(
    mustChangePassword
      ? "A password change is required at first sign-in."
      : "Password change on first sign-in is disabled (ADMIN_MUST_CHANGE_PASSWORD=false).",
  );
  console.log("Remove ADMIN_PASSWORD from the environment once you have signed in.");
}

main()
  .catch((error) => {
    console.error("Bootstrap failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
