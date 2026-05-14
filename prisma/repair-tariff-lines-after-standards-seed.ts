import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const APPLY = process.argv.includes("--apply");
const DRY_RUN = !APPLY;
const DESCRIPTION_PREFIX = "Tariff line for ARS";

function dottedHeadingFromDigits4(input: string): string {
  return `${input.slice(0, 2)}.${input.slice(2, 4)}`;
}

async function main() {
  const affected = await prisma.tariffLine.findMany({
    where: {
      description: {
        startsWith: DESCRIPTION_PREFIX,
      },
    },
    select: {
      hsCode: true,
      heading: true,
      description: true,
      unit: true,
    },
    orderBy: { hsCode: "asc" },
  });

  // eslint-disable-next-line no-console
  console.log(`Found ${affected.length} affected tariff lines.`);
  if (affected.length === 0) return;

  // eslint-disable-next-line no-console
  console.log("Preview (first 20):");
  for (const row of affected.slice(0, 20)) {
    // eslint-disable-next-line no-console
    console.log(`- ${row.hsCode} | heading=${row.heading ?? "null"} | unit=${row.unit ?? "null"} | desc=${row.description ?? "null"}`);
  }

  if (DRY_RUN) {
    // eslint-disable-next-line no-console
    console.log("Dry run only. Re-run with --apply to perform updates.");
    return;
  }

  let headingFixedCount = 0;
  for (const row of affected) {
    const nextHeading =
      row.heading && /^\d{4}$/.test(row.heading) ? dottedHeadingFromDigits4(row.heading) : row.heading;

    if (nextHeading !== row.heading) headingFixedCount += 1;

    await prisma.tariffLine.update({
      where: { hsCode: row.hsCode },
      data: {
        description: null,
        heading: nextHeading,
      },
    });
  }

  // eslint-disable-next-line no-console
  console.log(`Applied fixes to ${affected.length} rows.`);
  // eslint-disable-next-line no-console
  console.log(`Normalized heading format on ${headingFixedCount} rows.`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });

