import { PrismaClient } from "@prisma/client";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const prisma = new PrismaClient();

type TargetRow = {
  arsNumber: string;
  titleEn: string;
};

function resolveInputFilePath(fileArgValue?: string): string {
  if (fileArgValue) return resolve(fileArgValue);

  const candidates = [
    resolve(process.cwd(), "scripts", "wrong-import-standards.tsv"),
    resolve(process.cwd(), "..", "scripts", "wrong-import-standards.tsv"),
  ];

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }

  // Default for error message context.
  return candidates[0]!;
}

function normalizeCell(value: string): string {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function parseTargetsFromTsv(raw: string): TargetRow[] {
  const lines = raw
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) return [];

  // Skip header row when present.
  const rows = lines[0]!.toLowerCase().includes("ars number") ? lines.slice(1) : lines;

  const out: TargetRow[] = [];
  for (const line of rows) {
    // Accept TSV first; fallback to 2+ spaces.
    const parts = line.includes("\t") ? line.split("\t") : line.split(/\s{2,}/g);
    const arsNumber = normalizeCell(parts[0] ?? "");
    const titleEn = normalizeCell(parts[1] ?? "");

    if (!arsNumber && !titleEn) continue;
    if (!titleEn) {
      throw new Error(`Row is missing English title: "${line}"`);
    }
    out.push({ arsNumber, titleEn });
  }
  return out;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const fileArg = process.argv.find((x) => x.startsWith("--file="));
  const filePath = resolveInputFilePath(fileArg ? fileArg.slice("--file=".length) : undefined);

  if (!existsSync(filePath)) {
    throw new Error(
      `Input file not found: ${filePath}\n` +
        `Create it as TSV with at least 2 columns: "ARS number" and "English title".`,
    );
  }

  const raw = readFileSync(filePath, "utf8");
  const targets = parseTargetsFromTsv(raw);

  if (targets.length === 0) {
    throw new Error("No target rows found in input file.");
  }

  const arsNumbers = [...new Set(targets.map((t) => t.arsNumber).filter(Boolean))];
  const titles = [...new Set(targets.map((t) => t.titleEn).filter(Boolean))];

  const candidates = await prisma.standard.findMany({
    where: {
      status: "UNDER_DEVELOPMENT",
      OR: [
        arsNumbers.length > 0 ? { arsNumber: { in: arsNumbers } } : undefined,
        titles.length > 0 ? { titleEn: { in: titles } } : undefined,
      ].filter(Boolean) as any,
    },
    select: {
      id: true,
      arsNumber: true,
      titleEn: true,
      year: true,
      category: true,
      status: true,
      _count: { select: { hsMappings: true } },
    },
    orderBy: [{ arsNumber: "asc" }, { titleEn: "asc" }],
  });

  const wantedKeySet = new Set(targets.map((t) => `${t.arsNumber}|||${t.titleEn}`));
  const matchedExact = candidates.filter((s) => wantedKeySet.has(`${s.arsNumber}|||${s.titleEn}`));

  const matchedByTitleOnly = candidates.filter(
    (s) =>
      !matchedExact.some((x) => x.id === s.id) &&
      titles.includes(s.titleEn),
  );

  // eslint-disable-next-line no-console
  console.log(`Input rows: ${targets.length}`);
  // eslint-disable-next-line no-console
  console.log(`Unique ARS values: ${arsNumbers.length}`);
  // eslint-disable-next-line no-console
  console.log(`Unique English titles: ${titles.length}`);
  // eslint-disable-next-line no-console
  console.log(`Exact matches (ARS + title): ${matchedExact.length}`);
  // eslint-disable-next-line no-console
  console.log(`Additional title-only matches: ${matchedByTitleOnly.length}`);

  const toDelete = [...matchedExact, ...matchedByTitleOnly];
  if (toDelete.length === 0) {
    // eslint-disable-next-line no-console
    console.log("No standards matched. Nothing to delete.");
    return;
  }

  // eslint-disable-next-line no-console
  console.log("\nPreview:");
  for (const s of toDelete.slice(0, 30)) {
    // eslint-disable-next-line no-console
    console.log(
      `- ${s.arsNumber || "(blank ARS)"} | ${s.titleEn} | ${s.category} | ${s.year} | hsMappings=${s._count.hsMappings}`,
    );
  }
  if (toDelete.length > 30) {
    // eslint-disable-next-line no-console
    console.log(`... and ${toDelete.length - 30} more`);
  }

  if (!apply) {
    // eslint-disable-next-line no-console
    console.log("\nDry run only. Re-run with --apply to delete.");
    return;
  }

  const ids = toDelete.map((s) => s.id);
  const deleted = await prisma.standard.deleteMany({
    where: { id: { in: ids } },
  });

  // eslint-disable-next-line no-console
  console.log(`\nDeleted ${deleted.count} standards.`);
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

