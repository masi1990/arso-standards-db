// Resets DB contents (except Prisma migration history) and recreates the first SUPER_ADMIN.
// Usage: node scripts/reset-db-no-seed-superadmin.cjs

const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const dotenv = require("dotenv");

// Load env vars from .env (or DOTENV_CONFIG_PATH if set).
dotenv.config({
  path: process.env.DOTENV_CONFIG_PATH || ".env",
});

const prisma = new PrismaClient();

const SUPER_ADMIN_EMAIL = "tarrifs@arso-oran.org";
const SUPER_ADMIN_PASSWORD = "Qwerty@123456";
const SALT_ROUNDS = 12;

async function truncatePublicTablesExceptMigrations() {
  const tables = await prisma.$queryRawUnsafe(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY tablename"
  );

  // Truncate FK-safe in one pass; RESTART IDENTITY so IDs start fresh.
  for (const row of tables) {
    const table = String(row.tablename);
    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE "public"."${table}" RESTART IDENTITY CASCADE`
    );
  }

  // eslint-disable-next-line no-console
  console.log(
    `Truncated tables (${tables.length}): ${
      tables.map((t) => t.tablename).join(", ") || "(none)"
    }`
  );
}

async function ensureSuperAdmin() {
  const email = SUPER_ADMIN_EMAIL.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(SUPER_ADMIN_PASSWORD, SALT_ROUNDS);

  const admin = await prisma.adminUser.upsert({
    where: { email },
    update: {
      passwordHash,
      role: "SUPER_ADMIN",
      isActive: true,
      twoFactorEnabled: false,
      twoFactorSecretEncrypted: null,
      twoFactorRecoveryCodes: [],
    },
    create: {
      email,
      passwordHash,
      role: "SUPER_ADMIN",
      isActive: true,
      twoFactorEnabled: false,
      twoFactorSecretEncrypted: null,
      twoFactorRecoveryCodes: [],
    },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
    },
  });

  // eslint-disable-next-line no-console
  console.log("Super admin ready:");
  // eslint-disable-next-line no-console
  console.log(`- id: ${admin.id}`);
  // eslint-disable-next-line no-console
  console.log(`- email: ${admin.email}`);
  // eslint-disable-next-line no-console
  console.log(`- role: ${admin.role}`);
  // eslint-disable-next-line no-console
  console.log(`- active: ${admin.isActive}`);
}

async function main() {
  await truncatePublicTablesExceptMigrations();
  await ensureSuperAdmin();
}

main()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error("Reset failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

