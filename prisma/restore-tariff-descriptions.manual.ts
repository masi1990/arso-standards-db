import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");

const DESCRIPTION_BY_HS: Record<string, string> = {
  "4416.00.00": "Casks, barrels, vats, tubs and other coopers' products and parts thereof, of wood, including staves.",
  "4802.55.00": "Uncoated paper and paperboard, of a kind used for writing, printing or other graphic purposes, in rolls, weighing 40 g/m2 or more but not more than 150 g/m2.",
  "4803.00.00": "Toilet or facial tissue stock, towel or napkin stock and similar paper of a kind used for household or sanitary purposes, cellulose wadding and webs of cellulose fibres, whether or not creped, crinkled, embossed, perforated, surface-coloured, surface-decorated or printed, in rolls or sheets.",
  "4804.00.00": "Uncoated kraft paper and paperboard, in rolls or sheets, other than that of heading 48.02 or 48.03.",
  "4805.00.00": "Other uncoated paper and paperboard, in rolls or sheets, not further worked or processed than as specified in Note 3 to this Chapter.",
  "4806.00.00": "Vegetable parchment, greaseproof papers, tracing papers and glassine and other glazed transparent or translucent papers, in rolls or sheets.",
  "4807.00.00": "Composite paper and paperboard (made by sticking flat layers of paper or paperboard together with an adhesive), not surface-coated or impregnated, whether or not internally reinforced, in rolls or sheets.",
  "4808.00.00": "Paper and paperboard, corrugated (with or without glued flat surface sheets), creped, crinkled, embossed or perforated, in rolls or sheets, other than paper of the kind described in heading 48.03.",
  "4809.00.00": "Carbon paper, self-copy paper and other copying or transfer papers (including coated or impregnated paper for duplicator stencils or offset plates), whether or not printed, in rolls or sheets.",
  "4810.00.00": "Paper and paperboard, coated on one or both sides with kaolin (China clay) or other inorganic substances, with or without a binder, and with no other coating, whether or not surface-coloured, surface-decorated or printed, in rolls or rectangular (including square) sheets, of any size.",
  "4811.00.00": "Paper, paperboard, cellulose wadding and webs of cellulose fibres, coated, impregnated, covered, surface-coloured, surface-decorated or printed, in rolls or rectangular (including square) sheets, of any size, other than goods of the kind described in heading 48.03, 48.09 or 48.10.",
  "4817.10.00": "Envelopes.",
  "4820.10.00": "Registers, account books, note books, order books, receipt books, letter pads, memorandum pads, diaries and similar articles.",
  "4820.30.00": "Binders (other than book covers), folders and file covers.",
  "4820.90.00": "Other.",
  "4909.00.00": "Printed or illustrated postcards; printed cards bearing personal greetings, messages or announcements, whether or not illustrated, with or without envelopes or trimmings.",
  "6101.00.00": "Men's or boys' overcoats, car-coats, capes, cloaks, anoraks (including ski-jackets), wind-cheaters, wind-jackets and similar articles, knitted or crocheted, other than those of heading 61.03.",
  "6102.00.00": "Women's or girls' overcoats, car-coats, capes, cloaks, anoraks (including ski-jackets), wind-cheaters, wind-jackets and similar articles, knitted or crocheted, other than those of heading 61.04.",
  "6103.00.00": "Men's or boys' suits, knitted or crocheted.",
  "6104.00.00": "Women's or girls' suits, knitted or crocheted.",
  "6105.00.00": "Men's or boys' shirts, knitted or crocheted.",
  "6106.00.00": "Women's or girls' blouses, shirts and shirt-blouses, knitted or crocheted.",
  "6107.00.00": "Men's or boys' underpants, briefs, nightshirts, pyjamas, bathrobes, dressing gowns and similar articles, knitted or crocheted.",
  "6108.00.00": "Women's or girls' slips, petticoats, briefs, panties, nightdresses, pyjamas, negligees, bathrobes, dressing gowns and similar articles, knitted or crocheted.",
  "6109.00.00": "T-shirts, singlets and other vests, knitted or crocheted.",
  "6110.00.00": "Jerseys, pullovers, cardigans, waistcoats and similar articles, knitted or crocheted.",
  "6111.00.00": "Babies' garments and clothing accessories, knitted or crocheted.",
  "6112.00.00": "Track suits, ski suits and swimwear, knitted or crocheted.",
  "6113.00.00": "Garments, made up of knitted or crocheted fabrics of heading 59.03, 59.06 or 59.07.",
  "6114.00.00": "Other garments, knitted or crocheted.",
  "6201.00.00": "Men's or boys' overcoats, car-coats, capes, cloaks, anoraks (including ski-jackets), wind-cheaters, wind-jackets and similar articles, other than those of heading 62.03.",
  "6202.00.00": "Women's or girls' overcoats, car-coats, capes, cloaks, anoraks (including ski-jackets), wind-cheaters, wind-jackets and similar articles, other than those of heading 62.04.",
  "6203.00.00": "Men's or boys' suits, ensembles, jackets, blazers, trousers, bib and brace overalls, breeches and shorts (other than swimwear).",
  "6204.00.00": "Women's or girls' suits, ensembles, jackets, blazers, dresses, skirts, divided skirts, trousers, bib and brace overalls, breeches and shorts (other than swimwear).",
  "6205.00.00": "Men's or boys' shirts.",
  "6206.00.00": "Women's or girls' blouses, shirts and shirt-blouses.",
  "6207.00.00": "Men's or boys' singlets and other vests, underpants, briefs, nightshirts, pyjamas, bathrobes, dressing gowns and similar articles.",
  "6208.00.00": "Women's or girls' singlets and other vests, slips, petticoats, briefs, panties, nightdresses, pyjamas, negligees, bathrobes, dressing gowns and similar articles.",
  "6209.00.00": "Babies' garments and clothing accessories.",
  "6210.00.00": "Garments made up of fabrics of heading 56.02, 56.03, 59.03, 59.06 or 59.07.",
  "6211.00.00": "Track suits, ski suits and swimwear; other garments.",
  "6212.00.00": "Brassieres, girdles, corsets, braces, suspenders, garters and similar articles and parts thereof, whether or not knitted or crocheted.",
  "6213.00.00": "Handkerchiefs.",
  "6214.00.00": "Shawls, scarves, mufflers, mantillas, veils and the like.",
  "6215.00.00": "Ties, bow ties and cravats.",
  "6216.00.00": "Gloves, mittens and mitts.",
  "6217.00.00": "Other made up clothing accessories; parts of garments or of clothing accessories.",
  "6305.10.00": "Sacks and bags, of a kind used for the packing of goods, of jute or of other textile bast fibres of heading 53.03.",
  "6305.20.00": "Sacks and bags, of a kind used for the packing of goods, of cotton.",
  "6401.00.00": "Waterproof footwear with outer soles and uppers of rubber or of plastics, the uppers of which are neither fixed to the sole nor assembled by stitching, riveting, nailing, screwing, plugging or similar processes.",
  "6402.00.00": "Other footwear with outer soles and uppers of rubber or plastics.",
  "6403.00.00": "Footwear with outer soles of rubber, plastics, leather or composition leather and uppers of leather.",
  "6404.00.00": "Footwear with outer soles of rubber, plastics, leather or composition leather and uppers of textile materials.",
  "6405.00.00": "Other footwear.",
  "7017.90.00": "Other laboratory, hygienic or pharmaceutical glassware.",
  "8423.81.00": "Weighing machinery having a maximum weighing capacity not exceeding 30 kg.",
  "8423.90.00": "Parts of weighing machinery.",
  "8474.90.00": "Parts of machinery for sorting, screening, separating, washing, crushing, grinding, mixing or kneading earth, stone, ores or other mineral substances, in solid (including powder or paste) form.",
  "9017.30.00": "Micrometers, callipers and gauges.",
  "9025.11.00": "Thermometers, liquid-filled, for direct reading.",
  "9025.19.00": "Other thermometers and pyrometers.",
  "9025.80.00": "Other instruments (hydrometers, etc.).",
  "9026.20.00": "Instruments and apparatus for measuring or checking pressure.",
  "9028.10.00": "Gas meters.",
  "9028.20.00": "Liquid meters.",
  "9028.30.00": "Electricity meters.",
  "9028.90.00": "Parts.",
  "9030.33.00": "Instruments for measuring or checking electrical quantities, without a recording device.",
  "9030.89.00": "Other instruments and apparatus for measuring or checking electrical quantities.",
  "9031.80.00": "Other measuring or checking instruments, appliances and machines, not specified or included elsewhere in this Chapter.",
};

async function main() {
  const hsCodes = Object.keys(DESCRIPTION_BY_HS);
  const existing = await prisma.tariffLine.findMany({
    where: { hsCode: { in: hsCodes } },
    select: { hsCode: true, description: true },
    orderBy: { hsCode: "asc" },
  });

  // eslint-disable-next-line no-console
  console.log(`Found ${existing.length}/${hsCodes.length} target HS codes in database.`);
  for (const row of existing.slice(0, 15)) {
    // eslint-disable-next-line no-console
    console.log(`- ${row.hsCode}: ${row.description ?? "null"}`);
  }

  if (!APPLY) {
    // eslint-disable-next-line no-console
    console.log("Dry run only. Re-run with --apply to write updates.");
    return;
  }

  let updated = 0;
  for (const hsCode of hsCodes) {
    const description = DESCRIPTION_BY_HS[hsCode];
    const result = await prisma.tariffLine.updateMany({
      where: { hsCode },
      data: { description },
    });
    updated += result.count;
  }

  // eslint-disable-next-line no-console
  console.log(`Updated descriptions on ${updated} tariff lines.`);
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

