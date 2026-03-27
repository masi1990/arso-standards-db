const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function main() {
  const thc = await prisma.tHC.count();
  const tc = await prisma.technicalCommittee.count();
  const tcRows = await prisma.technicalCommittee.findMany({ select: { thcId: true } });
  const linked = tcRows.filter((r) => Boolean(r.thcId)).length;
  console.log(JSON.stringify({ thc, tc, linked }, null, 2));
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });

