// Command line: print the counts, the gaps and the report of the phase 2A objects.
//   tsx src/objects/objects-cli.ts [--allow-unverified] [--json] [--gaps [real]] [--report] [--skill <name or id>]

import { pathToFileURL } from "node:url";
import { loadObjects, serializeObjects } from "./build.js";
import { formatReport, formatSkillQuery, realGaps } from "./report.js";

export function main(argv: string[]): number {
  const allowUnverified = argv.includes("--allow-unverified");
  const skillAt = argv.indexOf("--skill");
  if (skillAt >= 0 && (argv[skillAt + 1] === undefined || argv[skillAt + 1]!.startsWith("--"))) {
    console.error("--skill needs a name or an id.");
    return 1;
  }
  const set = loadObjects({ allowUnverified });
  if (skillAt >= 0) {
    process.stdout.write(formatSkillQuery(set, argv[skillAt + 1]!));
    return 0;
  }
  if (argv.includes("--json")) {
    process.stdout.write(serializeObjects(set));
    return 0;
  }
  if (argv.includes("--report")) {
    process.stdout.write(formatReport(set));
    return 0;
  }
  console.log(`schemaVersion ${set.schemaVersion}, patch ${set.patch}${set.hasUnverifiedPatch ? " (UNVERIFIED)" : ""}`);
  for (const s of set.sources) console.log(`  ${s.sourceId} ${s.commit}`);
  console.log("counts:", JSON.stringify(set.summary.counts));
  console.log("source counts:", JSON.stringify(set.summary.sourceCounts));
  console.log("gap counts:", JSON.stringify(set.summary.gapCounts));
  console.log("excluded:", set.excluded.length);
  const gapsAt = argv.indexOf("--gaps");
  if (gapsAt >= 0) {
    const onlyReal = argv[gapsAt + 1] === "real";
    for (const g of onlyReal ? realGaps(set) : set.gaps) console.log(`  ${g.kind} ${g.id}: ${g.reason}`);
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
