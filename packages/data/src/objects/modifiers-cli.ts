// Command line: print the counts, the gap report and the word lookup of the phase 2C modifier objects.
//   tsx src/objects/modifiers-cli.ts [--allow-unverified] [--json] [--report] [--word "<word>"]

import { pathToFileURL } from "node:url";
import { loadModifiers, serializeModifiers } from "./modifiers.js";
import { lookupModifier } from "./modifier-lookup.js";
import { formatLookup, formatModifierReport } from "./modifier-report.js";

export function main(argv: string[]): number {
  const allowUnverified = argv.includes("--allow-unverified");
  const wordAt = argv.indexOf("--word");
  if (wordAt >= 0 && (argv[wordAt + 1] === undefined || argv[wordAt + 1]!.startsWith("--"))) {
    console.error("--word needs a word.");
    return 1;
  }
  const set = loadModifiers({ allowUnverified });
  if (wordAt >= 0) {
    process.stdout.write(formatLookup(lookupModifier(set, argv[wordAt + 1]!)));
    return 0;
  }
  if (argv.includes("--json")) {
    process.stdout.write(serializeModifiers(set));
    return 0;
  }
  if (argv.includes("--report")) {
    process.stdout.write(formatModifierReport(set));
    return 0;
  }
  const c = set.summary.counts;
  console.log(`schemaVersion ${set.schemaVersion}, name rule ${set.nameRule}, patch ${set.patch}${set.hasUnverifiedPatch ? " (UNVERIFIED)" : ""}`);
  for (const s of set.sources) console.log(`  ${s.sourceId} ${s.commit}`);
  console.log("counts:", JSON.stringify({ modifiers: c.modifiers, modifiersTaken: c.modifiersTaken, modifiersOnlyScoped: c.modifiersOnlyScoped, statEntries: c.statEntries, unreduced: c.unreduced, noTemplate: c.noTemplate }));
  console.log("stat IDs:", JSON.stringify(set.summary.statIds));
  console.log("Use --report for the gap report, --word for a lookup, --json for the objects.");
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
