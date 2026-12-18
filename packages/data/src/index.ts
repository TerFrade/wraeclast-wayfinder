// Public API of the data package.
import { z } from "zod";

export const DATA_VERSION = "0.0.0";
export const versionSchema = z.string();

export {
  defaultSetPath,
  loadSnapshotSet,
  patchMatchesLabel,
  parseSnapshotSetConfig,
  readSnapshotFile,
  readSnapshotJson,
  readSnapshotSetFile,
  SnapshotSetError,
  snapshotSetConfig,
} from "./set.js";
export type { LoadedSnapshotSet, LoadedSource, LoadSetOptions, SnapshotSetConfig, SourcePatchVerdict } from "./set.js";

export { isQuarantined, QUARANTINE, quarantineReason } from "./quarantine.js";
export type { QuarantineEntry } from "./quarantine.js";

export type { Manifest, ManifestFile, Problem } from "./snapshot.js";

// Phase 2A object layer.
export * from "./objects/index.js";

// Phase 2B Build Intent layer.
export * from "./intent/index.js";

export * from "./skill-sources.js";
