// Seen-commits note: data/seen/<source-id>.json.
// It lists upstream commits that the code fetched and that gave the same content as an existing snapshot.
// Refresh reads it, so refresh does not fetch the same commit twice.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { assertPlainDir, stagingParent } from "./store.js";

const sha40 = z.string().regex(/^[0-9a-f]{40}$/);

export const seenSchema = z
  .object({
    sourceId: z.string().min(1),
    entries: z.array(
      z
        .object({
          /** The upstream commit that the code fetched. */
          commit: sha40,
          /** The snapshot that has the same content. */
          matchedSnapshot: sha40,
          /** The date of the fetch (ISO 8601). */
          date: z.string().min(1),
          /** The included path of the source config at the time of the fetch (null: whole repository). Old notes have none. */
          includedPath: z.string().nullable().optional(),
          /** The excluded paths of the source config at the time of the fetch. Not set means nothing was excluded. */
          excludedPaths: z.array(z.string()).optional(),
        })
        .strict(),
    ),
  })
  .strict();

export type SeenNote = z.infer<typeof seenSchema>;
export type SeenEntry = SeenNote["entries"][number];

export function seenPath(snapshotsDir: string, sourceId: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(sourceId) || sourceId === "." || sourceId === "..") {
    throw new Error(`Source id is not allowed: ${sourceId}`);
  }
  return join(stagingParent(snapshotsDir), "seen", `${sourceId}.json`);
}

/** Read the note. A missing note gives an empty list. A note that is not valid throws. */
export function readSeen(snapshotsDir: string, sourceId: string): SeenNote {
  const p = seenPath(snapshotsDir, sourceId);
  assertPlainDir(dirname(p), "The seen folder");
  if (!existsSync(p)) return { sourceId, entries: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    throw new Error(`Seen note cannot be parsed: ${p}: ${(e as Error).message}`);
  }
  const r = seenSchema.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new Error(`Seen note is not valid: ${p}: ${first?.path.join(".") ?? "(root)"}: ${first?.message ?? "unknown"}`);
  }
  return r.data;
}

/**
 * Add one commit. An entry with the same commit and the same included and excluded paths is not added again.
 * An entry with the same commit and other paths is replaced.
 */
export function addSeen(snapshotsDir: string, sourceId: string, entry: SeenEntry): void {
  const note = readSeen(snapshotsDir, sourceId);
  const old = note.entries.find((e) => e.commit === entry.commit);
  // The lists are in the fixed form of normaliseExcluded, so a text comparison is sufficient.
  const sameExcluded = JSON.stringify(old?.excludedPaths ?? []) === JSON.stringify(entry.excludedPaths ?? []);
  if (old !== undefined && old.includedPath !== undefined && old.includedPath === entry.includedPath && sameExcluded) return;
  note.entries = note.entries.filter((e) => e.commit !== entry.commit);
  note.entries.push(entry);
  const p = seenPath(snapshotsDir, sourceId);
  assertPlainDir(dirname(p), "The seen folder");
  mkdirSync(dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, JSON.stringify(seenSchema.parse(note), null, 2) + "\n");
  renameSync(tmp, p);
}

/** The entry for a commit, or undefined. */
export function findSeen(snapshotsDir: string, sourceId: string, commit: string): SeenEntry | undefined {
  return readSeen(snapshotsDir, sourceId).entries.find((e) => e.commit === commit);
}
