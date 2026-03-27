import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const SUPER_ADMIN_EMAIL = "tarrifs@arso-oran.org";
const SUPER_ADMIN_PASSWORD = "Qwerty@123456";
const SALT_ROUNDS = 12;

async function main() {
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

main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error("Failed to create super admin:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
