// The synonym table of the Build Intent mapper (D-039).
// A synonym maps a word that a player uses to one 2A object or to one build tag (build-tags/definitions.ts). The mapper uses it last, after the exact name,
// the case-insensitive match and the link-mark rules.
// Each entry needs evidence text and an evidence level (see docs/data/SOURCE_4_LOOKUP_RULE.md).
// Add an entry only when the 2A data or a source proves it.
// Tag display names (for example Chaining to Chain) are not here. The mapper rule tag-display covers them (D-041).

import { BUILD_TAGS } from "../build-tags/definitions.js";
import type { ObjectSet } from "../objects/index.js";

export const SYNONYM_TARGET_TYPES = ["class", "ascendancy", "weaponType", "skill", "keyword", "buildTag"] as const;
export type SynonymTargetType = (typeof SYNONYM_TARGET_TYPES)[number];

export const EVIDENCE_LEVELS = ["main-source", "unconfirmed-datamine", "confirmed-in-game", "owner-statement"] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

export interface Synonym {
  /** The word that the player uses. The mapper matches it ignoring case. */
  from: string;
  /** The type of the target. A field takes only a synonym of its own type. A field for a mechanic takes a keyword and a build tag. */
  toType: SynonymTargetType;
  /** The ID of the 2A object: a class metadata ID, an ascendancy key, a weapon type key, a gem key, a keyword key or a build tag ID. */
  toId: string;
  /** Why the entry is right. Name the source and the date. */
  evidence: string;
  evidenceLevel: EvidenceLevel;
}

export const SYNONYMS: readonly Synonym[] = [
  {
    from: "Quarterstaff",
    toType: "weaponType",
    toId: "Warstaff",
    evidence:
      'item_classes.json (main source, 2A snapshot of 2026-12-15): the key Warstaff has category [Quarterstaff] and name "Quarterstaves". The player word is the singular of that name.',
    evidenceLevel: "main-source",
  },
  {
    from: "Area",
    toType: "keyword",
    toId: "AoESkill",
    evidence:
      'gem_tags.json (main source, 2A snapshot of 2026-12-16): the tag key is area and its value is the mark [AoESkill|AoE]. The player word is the tag key. The tag area links to the keyword AoESkill.',
    evidenceLevel: "main-source",
  },
  {
    from: "Trap",
    toType: "weaponType",
    toId: "TrapTool",
    evidence:
      'item_classes.json (main source, 2A snapshot of 2026-12-16): the key TrapTool has category [Trap] and name "Traps". The player word is the singular of that name. The keyword MartialWeapon lists Trap.',
    evidenceLevel: "main-source",
  },
  {
    from: "Crit",
    toType: "keyword",
    toId: "Critical",
    evidence: "docs/phases/build-tags-brief.md, decision 3, approved by the owner on 2026-12-25 (D-126): players write Crit for the keyword Critical, which has the term Critical Hits.",
    evidenceLevel: "owner-statement",
  },
  {
    from: "Bleed",
    toType: "keyword",
    toId: "Bleeding",
    evidence: "docs/phases/build-tags-brief.md, decision 3, approved by the owner on 2026-12-25 (D-126): players write Bleed for the keyword Bleeding.",
    evidenceLevel: "owner-statement",
  },
  {
    from: "Channel",
    toType: "keyword",
    toId: "Channelling",
    evidence: "docs/phases/build-tags-brief.md, decision 3, approved by the owner on 2026-12-25 (D-126): players write Channel for the keyword Channelling. The skill type of the data is also Channel.",
    evidenceLevel: "owner-statement",
  },
  {
    from: "Ice",
    toType: "keyword",
    toId: "Cold",
    evidence: "docs/phases/build-tags-brief.md, decision 3, approved by the owner on 2026-12-25 (D-126): players write Ice for the keyword Cold.",
    evidenceLevel: "owner-statement",
  },
  {
    from: "Ambush",
    toType: "keyword",
    toId: "Ambushing",
    evidence: "docs/phases/build-tags-brief.md, decision 3, approved by the owner on 2026-12-25 (D-126): players write Ambush for the keyword Ambushing.",
    evidenceLevel: "owner-statement",
  },
  {
    from: "Blink",
    toType: "buildTag",
    toId: "build:teleport",
    evidence: "docs/phases/build-tags-brief.md, decision 3, approved by the owner on 2026-12-25 (D-126): players write Blink for a teleport. The data has the stat blink_travel_distance for it. Blink is also the name of a skill, and a field for a skill does not use this entry.",
    evidenceLevel: "owner-statement",
  },
  {
    from: "Jump",
    toType: "buildTag",
    toId: "build:leap",
    evidence: "docs/phases/build-tags-brief.md, decision 3, approved by the owner on 2026-12-25 (D-126): players write Jump for a leap. The skill type of the data is Jumping.",
    evidenceLevel: "owner-statement",
  },
];

/**
 * Names that stay unresolved on purpose. They name a stat, and 2A has no stat layer (D-041).
 * The mapper adds the text to the reason of an unresolved mechanic name. It never resolves them.
 */
export const KNOWN_UNRESOLVED: readonly { from: string; reason: string }[] = [
  { from: "Attack speed", reason: "No stat layer in 2A. Attack speed is a stat, not a keyword." },
  { from: "Area damage", reason: "No stat layer in 2A. Area damage is a stat, not a keyword." },
];

/** The IDs of the objects of one type. */
export function objectIds(objects: ObjectSet, type: SynonymTargetType): Set<string> {
  switch (type) {
    case "class":
      return new Set(objects.classes.map((x) => x.id));
    case "ascendancy":
      return new Set(objects.ascendancies.map((x) => x.id));
    case "weaponType":
      return new Set(objects.weaponTypes.map((x) => x.id));
    case "skill":
      return new Set(objects.skills.map((x) => x.id));
    case "keyword":
      return new Set(objects.keywords.map((x) => x.id));
    case "buildTag":
      return new Set(BUILD_TAGS.map((x) => x.id));
  }
}

/** Problems of a synonym table. An empty list means the table is fine. */
export function checkSynonyms(table: readonly Synonym[], objects: ObjectSet): string[] {
  const problems: string[] = [];
  const ids = new Map<SynonymTargetType, Set<string>>(SYNONYM_TARGET_TYPES.map((t) => [t, objectIds(objects, t)]));
  const targetOf = new Map<string, string>();
  table.forEach((s, i) => {
    const at = `Synonym ${i} ("${s.from}")`;
    if (s.from.trim() === "") problems.push(`${at}: the word "from" is blank.`);
    if (s.evidence.trim() === "") problems.push(`${at}: the evidence text is blank.`);
    if (!(SYNONYM_TARGET_TYPES as readonly string[]).includes(s.toType)) problems.push(`${at}: unknown target type "${s.toType}".`);
    else if (!ids.get(s.toType)!.has(s.toId)) problems.push(`${at}: no ${s.toType} object has the ID "${s.toId}".`);
    if (!(EVIDENCE_LEVELS as readonly string[]).includes(s.evidenceLevel)) problems.push(`${at}: unknown evidence level "${s.evidenceLevel}".`);
    const key = `${s.toType}\u0000${s.from.toLowerCase()}`;
    const prior = targetOf.get(key);
    if (prior !== undefined && prior !== s.toId) problems.push(`${at}: the same word has two targets of type ${s.toType}.`);
    targetOf.set(key, s.toId);
  });
  return problems;
}
