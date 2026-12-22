// Reads the local preview data for the tests. The tests fail, and do not skip, when the file is missing or old.
import { existsSync, readFileSync } from "node:fs";
import { readPreviewData, type PreviewData } from "../../data/src/preview/browser.js";
import { readSnapshotSetFile } from "../../data/src/set.js";

export const PREVIEW_DATA_PATH = "packages/web/public/build/preview-data.json";
const previewDataFile = new URL("../public/build/preview-data.json", import.meta.url);

export type SnapshotCommit = { sourceId: string; commit: string };

export function pinnedCommits(): SnapshotCommit[] {
  return Object.entries(readSnapshotSetFile().sources).map(([sourceId, { commit }]) => ({ sourceId, commit }));
}

function howToMake(pinned: readonly SnapshotCommit[]): string {
  return [
    "Run this command in the repository root:",
    "  pnpm build:data --allow-unverified",
    "If it reports a missing snapshot, run these commands first:",
    ...pinned.map(({ sourceId, commit }) => `  pnpm data:pull ${sourceId} --commit ${commit}`),
  ].join("\n");
}

/** Throws when the data is not from the pinned snapshot commits. */
export function checkPreviewCommits(sources: readonly SnapshotCommit[], pinned: readonly SnapshotCommit[]): void {
  const found = new Map(sources.map((source) => [source.sourceId, source.commit]));
  const wanted = new Map(pinned.map((source) => [source.sourceId, source.commit]));
  const differences = [...new Set([...wanted.keys(), ...found.keys()])]
    .filter((id) => found.get(id) !== wanted.get(id))
    .map(
      (id) =>
        `  ${id}: the file has ${found.get(id) ?? "no commit"}, data/snapshot-set.json has ${wanted.get(id) ?? "no commit"}`,
    );
  if (differences.length > 0)
    throw new Error(
      [`${PREVIEW_DATA_PATH} is not from the pinned snapshots.`, ...differences, howToMake(pinned)].join("\n"),
    );
}

export function loadLocalPreviewData(
  file: URL | string = previewDataFile,
  pinned: readonly SnapshotCommit[] = pinnedCommits(),
): PreviewData {
  if (!existsSync(file)) throw new Error(`${PREVIEW_DATA_PATH} is missing.\n${howToMake(pinned)}`);
  const raw = JSON.parse(readFileSync(file, "utf8")) as { objects?: { sources?: SnapshotCommit[] } };
  // Check the commits before the schema, so that old data gives this message.
  checkPreviewCommits(raw.objects?.sources ?? [], pinned);
  return readPreviewData(raw);
}
