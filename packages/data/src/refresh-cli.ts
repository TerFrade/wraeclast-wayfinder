// Command line: refresh raw source snapshots and write change reports.
//   tsx src/refresh-cli.ts [<source-id|all>] [--dry-run]

import { pathToFileURL } from "node:url";
import { refreshSource } from "./refresh.js";
import { findSource, SOURCES, type SourceConfig } from "./sources.js";

function pick(id: string): SourceConfig[] {
  if (id === "all") return [...SOURCES];
  const s = findSource(id);
  if (!s) throw new Error(`Unknown source id "${id}". Known: ${SOURCES.map((x) => x.id).join(", ")}, all`);
  return [s];
}

export function main(argv: string[]): number {
  let id: string | undefined;
  let dryRun = false;
  for (const a of argv) {
    if (a === "--dry-run") dryRun = true;
    else if (a.startsWith("--")) throw new Error(`Unknown option "${a}"`);
    else if (id === undefined) id = a;
    else throw new Error(`Unexpected argument "${a}"`);
  }
  for (const s of pick(id ?? "all")) {
    const r = refreshSource(s, { dryRun, log: (m) => console.log(m) });
    const d = r.diff;
    const extra = d
      ? ` added=${d.added.length} removed=${d.removed.length} changed=${d.changed.length} unchanged=${d.unchangedCount}`
      : "";
    console.log(`${r.sourceId} ${r.status} old=${r.oldSha ?? "none"} new=${r.newSha}${extra}`);
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
