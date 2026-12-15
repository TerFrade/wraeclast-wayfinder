// The hand-written alias table for link marks (D-038, rule 4).
// A mark in the text names a keyword by a key that is not in keywords.json. The entry below maps it to the key that the text means.
// Each entry names its evidence. The status follows docs/data/SOURCE_4_LOOKUP_RULE.md.

export interface MarkAlias {
  /** The mark key as it appears in the text. */
  mark: string;
  /** The keyword key in keywords.json that the mark means. */
  key: string;
  /** Why the entry is right. */
  evidence: string;
  status: "unconfirmed datamine";
}

export const MARK_ALIASES: readonly MarkAlias[] = [
  {
    mark: "Blinded",
    key: "Blind",
    evidence: "The keyword EngulfedInDarkness uses the mark [Blind|Blinded]. The display text is Blinded and the key is Blind. Source: poe2db.tw (2026-12-15).",
    status: "unconfirmed datamine",
  },
  {
    mark: "EngulfInDarkness",
    key: "EngulfedInDarkness",
    evidence: "The Duplicity text names this mark, not the Engulf in Darkness gem. The keyword EngulfedInDarkness has the matching meaning. Source: poe2db.tw (2026-12-15).",
    status: "unconfirmed datamine",
  },
];
