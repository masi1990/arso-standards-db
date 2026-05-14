import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function guessTcCode(thcCode: string | null | undefined, text: string): string | null {
  const t = text.toLowerCase();
  if (!thcCode) return null;

  if (thcCode === "SHS 02") {
    if (t.includes("cassava")) return "ARSO/PC 02";
    if (t.includes("insect")) return "ARSO/PC 03";
    if (t.includes("coffee") || t.includes("cocoa") || t.includes("tea")) return "ARSO/TC 06";
    if (t.includes("milk")) return "ARSO/TC 04";
    if (t.includes("fish") || t.includes("aquaculture")) return "ARSO/TC 03";
    if (t.includes("poultry") || t.includes("meat") || t.includes("egg")) return "ARSO/TC 07";
    if (t.includes("food safety") || t.includes("hygiene")) return "ARSO/TC 10";
    if (t.includes("cereal") || t.includes("pulse")) return "ARSO/TC 12";
    if (t.includes("veterinary")) return "ARSO/TC 79";
  }

  if (thcCode === "SHS 06") {
    if (t.includes("information technology") || t.includes("ict")) return "ARSO/TC 46";
    if (t.includes("cable")) return "ARSO/TC 49";
    if (t.includes("lamp") || t.includes("illumination")) return "ARSO/TC 52";
  }

  if (thcCode === "SHS 12") {
    if (t.includes("tourism")) return "ARSO/TC 76";
    if (t.includes("financial")) return "ARSO/TC 73";
    if (t.includes("healthcare")) return "ARSO/TC 74";
    if (t.includes("risk")) return "ARSO/TC 84";
  }

  return null;
}

async function main() {
  const standards = await prisma.standard.findMany({
    select: {
      id: true,
      titleEn: true,
      arsNumber: true,
      thc: { select: { code: true } },
      tcId: true,
    },
  });

  const tcs = await prisma.technicalCommittee.findMany({
    select: { id: true, code: true, thc: { select: { code: true } } },
  });
  const tcByCode = new Map(tcs.map((x) => [x.code, x]));
  const tcByThc = new Map<string, Array<(typeof tcs)[number]>>();
  for (const tc of tcs) {
    const key = tc.thc.code;
    const list = tcByThc.get(key) ?? [];
    list.push(tc);
    tcByThc.set(key, list);
  }

  let assigned = 0;
  let unchanged = 0;
  let manual = 0;

  for (const s of standards) {
    if (s.tcId) {
      unchanged += 1;
      continue;
    }

    const thcCode = s.thc.code;
    const text = `${s.arsNumber} ${s.titleEn}`;
    const guessed = guessTcCode(thcCode, text);

    let targetTcId: string | null = null;
    if (guessed && tcByCode.get(guessed)?.thc.code === thcCode) {
      targetTcId = tcByCode.get(guessed)!.id;
    } else {
      const sameThc = tcByThc.get(thcCode) ?? [];
      if (sameThc.length === 1) {
        targetTcId = sameThc[0]!.id;
      }
    }

    if (!targetTcId) {
      manual += 1;
      continue;
    }

    await prisma.standard.update({
      where: { id: s.id },
      data: { tcId: targetTcId },
    });
    assigned += 1;
  }

  // eslint-disable-next-line no-console
  console.log("Backfill complete:");
  // eslint-disable-next-line no-console
  console.log(`- Assigned tcId: ${assigned}`);
  // eslint-disable-next-line no-console
  console.log(`- Already assigned: ${unchanged}`);
  // eslint-disable-next-line no-console
  console.log(`- Needs manual assignment: ${manual}`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });

