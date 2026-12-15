// Quarantine list. A quarantined file is in a snapshot, but the data package must not read it.
// The files here hold Path of Exile 1 data. The evidence is in docs/data/DATA_COVERAGE_MATRIX.md.
// The list holds only files with enough evidence. Unknown files stay out of it.

export interface QuarantineEntry {
  /** Snapshot source id. */
  readonly sourceId: string;
  /** Path relative to the snapshot files folder. It uses the same form as the manifest. */
  readonly path: string;
  readonly reason: string;
}

const POB = "pob-data-poe2";
const BASE = "pob-data/poe2/";
const POE1 = "Path of Exile 1 data (INFERRED from PoE1 fields and names)";

export const QUARANTINE: readonly QuarantineEntry[] = [
  { sourceId: POB, path: `${BASE}Crucible.json`, reason: POE1 },
  { sourceId: POB, path: `${BASE}ClusterJewels.json`, reason: POE1 },
  { sourceId: POB, path: `${BASE}Pantheons.json`, reason: POE1 },
  { sourceId: POB, path: `${BASE}ModNecropolis.json`, reason: POE1 },
  { sourceId: POB, path: `${BASE}TattooPassives.json`, reason: POE1 },
  { sourceId: POB, path: `${BASE}TimelessJewelData/LegionPassives.json`, reason: POE1 },
  { sourceId: POB, path: `${BASE}TimelessJewelData/LegionTradeIds.json`, reason: POE1 },
  { sourceId: POB, path: `${BASE}TimelessJewelData/NodeIndexMapping.json`, reason: POE1 },
  { sourceId: POB, path: `${BASE}EnchantmentHelmet.json`, reason: POE1 },
];

const INDEX: ReadonlyMap<string, QuarantineEntry> = new Map(QUARANTINE.map((e) => [`${e.sourceId}\u0000${e.path}`, e]));

/** Return true when the data package must not read this file. */
export function isQuarantined(sourceId: string, path: string): boolean {
  return INDEX.has(`${sourceId}\u0000${path}`);
}

/** Return the reason for a quarantined file, or undefined when the file is not quarantined. */
export function quarantineReason(sourceId: string, path: string): string | undefined {
  return INDEX.get(`${sourceId}\u0000${path}`)?.reason;
}
