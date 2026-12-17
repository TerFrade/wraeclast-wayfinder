// Command line: check raw snapshot files against the schemas.
//   tsx src/check-cli.ts [<source-id|all>] [--max-issues <n>] [--list-no-schema] [--record]
// Without --record it prints only and writes nothing. With --record it stores the validation summary in the sidecar record.
// Exit with code 1 if a snapshot cannot be read, a file fails validation, or the command throws.

import { pathToFileURL } from "node:url";
import { checkSources, formatReport, snapshotFailed } from "./check.js";
import { storeValidation } from "./recordops.js";
import { defaultSnapshotsDir } from "./snapshot.js";
import { findSource, SOURCES } from "./sources.js";

export function main(argv: string[], print: (line: string) => void = console.log, snapshotsDir?: string): number {
  let id = "all";
  let record = false;
  let maxIssues = 5;
  let listNoSchema = false;
  let idSet = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "check") continue; // allow "check all"
    if (a === "--max-issues") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) throw new Error("--max-issues needs a whole number of 1 or more");
      maxIssues = n;
    } else if (a === "--list-no-schema") listNoSchema = true;
    else if (a === "--record") record = true;
    else if (a.startsWith("--")) throw new Error(`Unknown option "${a}"`);
    else if (!idSet) {
      id = a;
      idSet = true;
    } else throw new Error(`Unexpected argument "${a}"`);
  }
  let ids: string[];
  if (id === "all") ids = SOURCES.map((s) => s.id);
  else if (findSource(id)) ids = [id];
  else throw new Error(`Unknown source id "${id}". Known: ${SOURCES.map((x) => x.id).join(", ")}, all`);

  const results = checkSources(ids, snapshotsDir, { maxIssues });
  if (results.length === 0) print("No snapshots found.");
  let failed = 0;
  for (const r of results) {
    if (snapshotFailed(r)) failed++;
    for (const line of formatReport(r, listNoSchema)) print(line);
    if (record) {
      if (r.error !== undefined) print(`  record not written: the snapshot cannot be read`);
      else {
        storeValidation(snapshotsDir ?? defaultSnapshotsDir(), r, new Date());
        print(`  record updated: validation summary stored`);
      }
    }
  }
  return failed > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
