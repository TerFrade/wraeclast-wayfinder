// Source list for raw snapshots. One entry for each upstream repository.
// Community sources are not official. See docs/data/SOURCE_POLICY.md.

export interface SourceConfig {
  /** Stable id. It is the folder name in data/snapshots/. */
  readonly id: string;
  readonly name: string;
  readonly repoUrl: string;
  /** Repository path to copy. Use null to copy the whole repository (without .git). */
  readonly includePath: string | null;
  /**
   * Path of a file in the snapshot that holds the game patch. The code reads it for the sidecar record.
   * Not set means the source has no such file. The code never guesses a patch.
   */
  readonly patchFile?: string;
}

export const SOURCES: readonly SourceConfig[] = [
  {
    id: "ggg-skilltree",
    name: "GGG PoE2 passive skill tree export",
    repoUrl: "https://github.com/grindinggear/poe2-skilltree-export",
    includePath: null,
  },
  {
    id: "repoe-poe2",
    name: "RePoE fork for PoE2",
    repoUrl: "https://github.com/repoe-fork/poe2",
    includePath: null,
    patchFile: "version.txt",
  },
  {
    id: "pob-data-poe2",
    name: "PoB data for PoE2 (repoe-fork/pob-data)",
    repoUrl: "https://github.com/repoe-fork/pob-data",
    includePath: "pob-data/poe2/",
  },
];

export function findSource(id: string): SourceConfig | undefined {
  return SOURCES.find((s) => s.id === id);
}
