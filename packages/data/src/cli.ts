// Command line: pull and verify raw source snapshots.
//   tsx src/cli.ts pull <source-id|all> [--commit <sha>]
//   tsx src/cli.ts verify [<source-id|all>]
//   tsx src/cli.ts migrate [<source-id|all>] [--dry-run] [--remove-legacy]
//   tsx src/cli.ts prune [<source-id|all>] [--keep N] [--apply]    (list only without --apply)
//   tsx src/cli.ts repair-blob <sha256>
//   tsx src/cli.ts record <source-id> <commit> [--reviewer NAME]
//   tsx src/cli.ts records backfill [<source-id|all>]    (also: record backfill)
//   tsx src/cli.ts set [--allow-unverified]    (load the snapshot set file and print the patch rules)

import { pathToFileURL } from "node:url";
import { migrateSources, reportMigration } from "./migrate.js";
import { applyPrune, DEFAULT_KEEP, formatPlan, MIN_KEEP, planPrune } from "./prune.js";
import { backfillRecords, ensureRecord, setReviewer } from "./recordops.js";
import { defaultSetPath, inspectSnapshotSet, judgePatches, loadSnapshotSet, patchWarnings, readSnapshotSetFile } from "./set.js";
import { defaultSnapshotsDir, pullSource, repairBlob, verifySources } from "./snapshot.js";
import { findSource, SOURCES, type SourceConfig } from "./sources.js";

function pick(id: string): SourceConfig[] {
  if (id === "all") return [...SOURCES];
  const s = findSource(id);
  if (!s) throw new Error(`Unknown source id "${id}". Known: ${SOURCES.map((x) => x.id).join(", ")}, all`);
  return [s];
}

/** Load the set file and print, for each source, the commit, the patches and the result. Returns 0 when the set loads. */
function setCommand(rest: string[], snapshotsDir: string | undefined, setPath: string, print: (s: string) => void): number {
  let allowUnverified = false;
  for (const a of rest) {
    if (a === "--allow-unverified") allowUnverified = true;
    else throw new Error(`Unknown argument "${a}". Usage: set [--allow-unverified]`);
  }
  const config = readSnapshotSetFile(setPath);
  const opts = { snapshotsDir, allowUnverified };
  const { patch, sources } = inspectSnapshotSet(config, opts);
  const verdicts = judgePatches(patch, sources);
  print(`Declared patch: ${patch}. Allow unverified: ${allowUnverified ? "yes" : "no"}.`);
  for (const s of sources) {
    const v = verdicts.find((x) => x.sourceId === s.sourceId)!;
    let result: string;
    if (v.mismatches.length > 0) result = `refused (always): ${v.mismatches.join("; ")}`;
    else if (v.unverifiedReason !== null) {
      result = allowUnverified ? `loaded (unverified allowed): ${v.unverifiedReason}` : `refused: ${v.unverifiedReason}. Use --allow-unverified`;
    } else result = "loaded";
    print(
      `${s.sourceId}  commit=${s.commit}  recordPatch=${s.recordPatch ?? "null"}  manifestPatch=${s.manifestPatch ?? "null"}  patchVerified=${String(s.configVerified)}  result=${result}`,
    );
  }
  for (const w of patchWarnings(sources)) print(`WARNING: ${w}`);
  try {
    loadSnapshotSet(config, opts);
    print("Set: loaded.");
    return 0;
  } catch (e) {
    print(`Set: refused. ${(e as Error).message}`);
    return 1;
  }
}

export function main(argv: string[], snapshotsDir?: string, setPath: string = defaultSetPath()): number {
  const [cmd, ...rest] = argv;
  if (cmd === "set") return setCommand(rest, snapshotsDir, setPath, (m) => console.log(m));
  if (cmd === "pull") {
    let id: string | undefined;
    let commit: string | undefined;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]!;
      if (a === "--commit") {
        const v = rest[++i];
        if (v === undefined || v.startsWith("--")) throw new Error("--commit needs a value: a full 40-character SHA");
        commit = v;
      } else if (id === undefined) id = a;
      else throw new Error(`Unexpected argument "${a}"`);
    }
    if (id === undefined) throw new Error("Usage: pull <source-id|all> [--commit <sha>]");
    if (commit !== undefined && id === "all") throw new Error("--commit needs one source id, not all");
    for (const s of pick(id)) {
      const r = pullSource(s, { commit, log: (m) => console.log(m) });
      console.log(`${r.sourceId} ${r.commitSha} ${r.status} files=${r.files} bytes=${r.bytes}`);
    }
    return 0;
  }
  if (cmd === "verify") {
    const ids = pick(rest[0] ?? "all").map((s) => s.id);
    const results = verifySources(ids, snapshotsDir);
    let failed = 0;
    if (results.length === 0) {
      console.log("No snapshots found. Nothing was verified.");
      return 1;
    }
    for (const r of results) {
      if (r.problems.length === 0) console.log(`OK    ${r.sourceId}/${r.commitSha}`);
      else {
        failed++;
        console.log(`FAIL  ${r.sourceId}/${r.commitSha}`);
        for (const p of r.problems) console.log(`  ${p.kind.toUpperCase()} ${p.file}: ${p.detail}`);
      }
    }
    return failed > 0 ? 1 : 0;
  }
  if (cmd === "migrate") {
    let id: string | undefined;
    let dryRun = false;
    let removeLegacy = false;
    for (const a of rest) {
      if (a === "--dry-run") dryRun = true;
      else if (a === "--remove-legacy") removeLegacy = true;
      else if (a.startsWith("--")) throw new Error(`Unknown option "${a}"`);
      else if (id === undefined) id = a;
      else throw new Error(`Unexpected argument "${a}"`);
    }
    const ids = pick(id ?? "all").map((s) => s.id);
    const results = migrateSources(ids, {
      snapshotsDir: snapshotsDir ?? defaultSnapshotsDir(),
      dryRun,
      removeLegacy,
      log: (m) => console.log(m),
    });
    return reportMigration(results, dryRun, (s) => console.log(s));
  }
  if (cmd === "prune") {
    let id: string | undefined;
    let keep = DEFAULT_KEEP;
    let apply = false;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]!;
      if (a === "--apply") apply = true;
      else if (a === "--keep") {
        const raw = rest[++i];
        const n = Number(raw);
        if (raw === undefined || !/^\d+$/.test(raw) || n < MIN_KEEP) throw new Error(`--keep needs a whole number of ${MIN_KEEP} or more`);
        keep = n;
      } else if (a.startsWith("--")) throw new Error(`Unknown option "${a}"`);
      else if (id === undefined) id = a;
      else throw new Error(`Unexpected argument "${a}"`);
    }
    const dir = snapshotsDir ?? defaultSnapshotsDir();
    const opts = { snapshotsDir: dir, keep, allSourceIds: SOURCES.map((s) => s.id) };
    const chosen = pick(id ?? "all").map((s) => s.id);
    const plan = planPrune(chosen, opts);
    for (const line of formatPlan(plan)) console.log(line);
    if (!apply) return 0;
    if (plan.blockers.length > 0) return 1;
    const r = applyPrune(chosen, opts, (m) => console.log(m));
    console.log(`Removed ${r.removedSnapshots.length} snapshot(s) and ${r.removedBlobs} blob(s) (${r.removedBlobBytes} bytes).`);
    return 0;
  }
  if (cmd === "repair-blob") {
    if (rest.length !== 1) throw new Error("Usage: repair-blob <sha256>");
    const r = repairBlob(rest[0]!, SOURCES, { snapshotsDir, log: (m) => console.log(m) });
    console.log(`${r.status} ${r.sha256} (from ${r.sourceId}/${r.commitSha}: ${r.path})`);
    return 0;
  }
  if (cmd === "record" || cmd === "records") {
    const dir = snapshotsDir ?? defaultSnapshotsDir();
    if (rest[0] === "backfill") {
      const extra = rest.slice(1);
      if (extra.length > 1) throw new Error(`Unexpected argument "${extra[1]}"`);
      const ids = pick(extra[0] ?? "all").map((s) => s.id);
      const results = backfillRecords(ids, dir);
      if (results.length === 0) console.log("No snapshots found. No record made.");
      for (const r of results) console.log(`${r.status.toUpperCase().padEnd(7)} ${r.sourceId}/${r.commit} patch=${r.patch ?? "null"}`);
      return results.length === 0 ? 1 : 0;
    }
    if (cmd === "records") throw new Error("Usage: records backfill [<source-id|all>]");
    let id: string | undefined;
    let commit: string | undefined;
    let reviewer: string | undefined;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]!;
      if (a === "--reviewer") {
        const v = rest[++i];
        if (v === undefined || v.startsWith("--")) throw new Error("--reviewer needs a name");
        reviewer = v;
      } else if (a.startsWith("--")) throw new Error(`Unknown option "${a}"`);
      else if (id === undefined) id = a;
      else if (commit === undefined) commit = a;
      else throw new Error(`Unexpected argument "${a}"`);
    }
    if (id === undefined || commit === undefined) throw new Error("Usage: record <source-id> <commit> [--reviewer NAME] | record backfill [<source-id|all>]");
    const src = pick(id);
    if (src.length !== 1 || id === "all") throw new Error("record needs one source id, not all");
    const rec =
      reviewer === undefined ? ensureRecord(dir, id, commit).record : setReviewer(dir, id, commit, reviewer, new Date());
    console.log(JSON.stringify(rec, null, 2));
    return 0;
  }
  throw new Error(
    "Usage: pull <source-id|all> [--commit <sha>] | verify [<source-id|all>] | migrate [<source-id|all>] [--dry-run] [--remove-legacy] | prune [<source-id|all>] [--keep N] [--apply] | repair-blob <sha256> | record <source-id> <commit> [--reviewer NAME] | records backfill [<source-id|all>] | set [--allow-unverified]",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
