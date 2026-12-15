// Schemas of the phase 2A objects: classes, ascendancies, weapon types, skills, supports (T2), tags and keywords (T3).
// The output is a pure function of the snapshot set. It has no timestamps.

import { z } from "zod";

/** Version of the object layer. Change it when a field or a rule changes. */
export const OBJECTS_SCHEMA_VERSION = "2a.5";

/** One place in a snapshot that gave data to an object. */
export const sourceRef = z.strictObject({
  sourceId: z.string(),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  file: z.string(),
  /** The key or name of the entry in the file. */
  key: z.string(),
});
export type SourceRef = z.infer<typeof sourceRef>;

const attributeRequirementPercent = z.strictObject({
  dexterity: z.number(),
  intelligence: z.number(),
  strength: z.number(),
});

export const classObject = z.strictObject({
  /** The metadata id, for example Metadata/Characters/Int/IntFour. */
  id: z.string(),
  integerId: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  baseStats: z.strictObject({
    strength: z.number(),
    dexterity: z.number(),
    intelligence: z.number(),
    life: z.number(),
    mana: z.number(),
  }),
  /** The ids of the kept ascendancies of this class, sorted. */
  ascendancyIds: z.array(z.string()),
  /** true when the passive tree export (ggg-skilltree) has a class with this name. */
  inTreeExport: z.boolean(),
  sources: z.array(sourceRef),
});
export type ClassObject = z.infer<typeof classObject>;

export const ascendancyObject = z.strictObject({
  /** The key in ascendancies.json, for example Witch1. */
  id: z.string(),
  name: z.string(),
  classId: z.string(),
  className: z.string(),
  classNumber: z.number().int(),
  /** The id of the ascendancy that this one replaces (Witch3b replaces Witch3). null for most. */
  overridesAscendancyId: z.string().nullable(),
  /** true when the passive tree export lists this id with the same name. */
  inTreeExport: z.boolean(),
  flavourText: z.string(),
  sources: z.array(sourceRef),
});
export type AscendancyObject = z.infer<typeof ascendancyObject>;

/** Whether a weapon type is in the live game. A hand-written flag. It never removes the type from the objects (D-043). */
export const IN_GAME_STATES = ["in-game", "not-in-game", "unknown"] as const;
export const inGameFlag = z.strictObject({
  state: z.enum(IN_GAME_STATES),
  /** The reason for the state, in words. */
  evidence: z.string(),
  /** Where the evidence comes from. */
  source: z.string(),
});
export type InGameFlag = z.infer<typeof inGameFlag>;

export const weaponTypeObject = z.strictObject({
  /** The key in item_classes.json, for example "One Hand Sword" or "Warstaff". */
  id: z.string(),
  /** The display name. When the source name is empty, the term of the keyword that the category mark names. null when neither exists. */
  name: z.string().nullable(),
  /** The name in item_classes.json, as is. It can be an empty string. */
  rawName: z.string(),
  /** The keyword that the category link mark resolves to, for example Unarmed. null when the category is not one link mark that resolves. */
  keywordId: z.string().nullable(),
  category: z.string().nullable(),
  categoryId: z.string().nullable(),
  /** The in-game flag, from the hand-written table in weapon-flags.ts. */
  inGame: inGameFlag,
  sources: z.array(sourceRef),
});
export type WeaponTypeObject = z.infer<typeof weaponTypeObject>;

/** One skill that a gem grants, joined to skills.json by exact key. */
export const grantedSkill = z.strictObject({
  id: z.string(),
  /** false means skills.json has no entry with this key. */
  found: z.boolean(),
  displayName: z.string().nullable(),
  description: z.string().nullable(),
  /** The raw active_skill.types values. null when skills.json has no active_skill for this key. */
  activeSkillTypes: z.array(z.string()).nullable(),
  isSupport: z.boolean().nullable(),
});
export type GrantedSkill = z.infer<typeof grantedSkill>;

/** Where a link mark was found. stat-text is stat_text and label in skills.json. quality-text is quality_stats and alt_quality_stats. tag is the keyword of a gem tag. */
export const KEYWORD_PLACES = ["description", "support-text", "stat-text", "quality-text", "tag"] as const;
export const keywordUse = z.strictObject({
  /** The keyword id (the exact key in keywords.json). */
  id: z.string(),
  found: z.array(z.enum(KEYWORD_PLACES)),
});
export type KeywordUse = z.infer<typeof keywordUse>;

/** A passive node that a link mark names by its string ID. It is not a keyword link. */
export const passiveLink = z.strictObject({
  /** The numeric node ID (the skill field in the ggg-skilltree export). */
  nodeId: z.number().int(),
  name: z.string(),
  /** The mark key as it appears in the text. */
  mark: z.string(),
});
export type PassiveLink = z.infer<typeof passiveLink>;

/** One quality entry as in repoe-poe2 skills.json: the text template and the raw numbers. The numbers are not scaled. */
export const qualityStat = z.strictObject({
  text: z.string(),
  stats: z.record(z.string(), z.number()),
});
export type QualityStat = z.infer<typeof qualityStat>;

/** The quality lists of one stat set of one granted skill. null means the key is missing in the source (unknown). [] means the list is empty in the source. */
export const qualitySet = z.strictObject({
  skillId: z.string(),
  statSetId: z.string(),
  base: z.array(qualityStat).nullable(),
  /** The alt_quality_stats list. The owner says it is the second effect of the node Advanced Thaumaturgy (D-040). Owner-confirmed for Arc. poe2db labels it Advanced Thaumaturgy for the skills it lists. Unverified in game for other skills. null when the key is missing. */
  alternate: z.array(qualityStat).nullable(),
});
export type QualitySet = z.infer<typeof qualitySet>;

/** One entry of qualityStats in pob-data-poe2 Skills/*.json: [statId, value, indexes]. The unit of the value is unverified. */
export const pobQualityStat = z.strictObject({
  statId: z.string(),
  value: z.number(),
  indexes: z.array(z.number()),
});
export type PobQualityStat = z.infer<typeof pobQualityStat>;

/** The PoB record of one granted skill. A list is null when the key is missing in the entry. */
export const pobSkillQuality = z.strictObject({
  skillId: z.string(),
  file: z.string(),
  qualityStats: z.array(pobQualityStat).nullable(),
  altQualityStats: z.array(pobQualityStat).nullable(),
});
export type PobSkillQuality = z.infer<typeof pobSkillQuality>;

export const QUALITY_STATES = ["known", "none-in-source", "unknown"] as const;
export type QualityState = (typeof QUALITY_STATES)[number];

export const qualityObject = z.strictObject({
  state: z.enum(QUALITY_STATES),
  /** One entry for each stat set of each granted skill that has an entry in skills.json, in source order. */
  statSets: z.array(qualitySet),
  /** The PoB records of the granted skills that have an entry in pob-data-poe2 Skills. null when none has. Kept for comparison. */
  pobQualityStats: z.array(pobSkillQuality).nullable(),
  /** Unit of the repoe-poe2 numbers: effect = number x quality% / 1000. PoB numbers are about 1000 times smaller (Arc: 100 in repoe-poe2, 0.1 in PoB). The owner checked the rule in game for Arc only (D-040). Other skills are unverified. */
  unitStatus: z.literal("owner-verified in game for Arc only; other skills unverified"),
  /**
   * The maximum quality of a gem. defaultPercent comes from the text of the keyword MaximumQuality (and agrees with the keyword Quality).
   * It is null (state unknown) when the text does not parse. gemOverride is always unknown: no source says if a gem can have more.
   */
  maxQuality: z.strictObject({
    state: z.enum(["known", "unknown"]),
    defaultPercent: z.number().nullable(),
    source: z.literal("keywords.json MaximumQuality"),
    gemOverride: z.literal("unknown"),
  }),
  /** Whether alt_quality_stats is the additional effect of the node Advanced Thaumaturgy. Owner-confirmed for Arc (D-040). poe2db (unconfirmed datamine) labels it so for the skills it lists. Unverified in game for other skills. */
  altMeaning: z.literal("owner-confirmed for Arc; poe2db labels it Advanced Thaumaturgy for the skills it lists; unverified in game for other skills"),
  sources: z.array(z.strictObject({ source: z.string(), commit: z.string().regex(/^[0-9a-f]{40}$/), file: z.string(), key: z.string() })),
});
export type QualityObject = z.infer<typeof qualityObject>;

const gemCommon = {
  /** The exact gem key in skill_gems.json. */
  id: z.string(),
  displayName: z.string(),
  /** Raw tags of the gem. Each one is the id of a tag object, or a gap names it. */
  tags: z.array(z.string()),
  color: z.string(),
  attributeRequirementPercent,
  craftingLevel: z.number(),
  /** Raw. The meaning is unknown. Do not use it as a rule. null means the source has null. */
  craftingTypes: z.array(z.string()).nullable(),
  /** The skills that the gem grants, in source order. No entry is the main one. */
  grantsSkills: z.array(z.string()),
  grantedSkills: z.array(grantedSkill),
  /** Keywords named by link marks in the gem text. Sorted by id. Each entry says where the mark was found. */
  keywords: z.array(keywordUse),
  /** Passive nodes named by link marks in the gem text. Sorted by node ID. */
  passiveLinks: z.array(passiveLink),
  /** true when the gem key marks a unique gem (UniqueSkillGem* or SkillGemUnique*). */
  isUnique: z.boolean(),
  releaseState: z.string(),
  /** Quality data. See QualityObject. */
  quality: qualityObject,
  sources: z.array(sourceRef),
};

export const skillObject = z.strictObject({
  ...gemCommon,
  kind: z.enum(["active", "spirit"]),
  /** The gem ids from recommended_supports. No duplicates. Source order kept. */
  recommendedSupports: z.array(z.string()),
});
export type SkillObject = z.infer<typeof skillObject>;

export const supportObject = z.strictObject({
  ...gemCommon,
  supportText: z.string().nullable(),
  isLineage: z.boolean(),
});
export type SupportObject = z.infer<typeof supportObject>;

export const TAG_CLASSES = ["mechanic", "attribute", "internal", "kind-marker"] as const;
export const KEYWORD_CLASSES = ["mechanic", "non-mechanic", "empty"] as const;

export const tagObject = z.strictObject({
  /** The tag key in gem_tags.json (lower case, as in skill_gems.json). */
  id: z.string(),
  /** The display text. A mark gives its display text, or its key when it has no display text. null when gem_tags.json has null. */
  display: z.string().nullable(),
  /** The keyword id when the display value is a mark whose key is in keywords.json. Else null. */
  keywordId: z.string().nullable(),
  /** From the hand-written map. null when the map has no entry (the gap report names it). */
  class: z.enum(TAG_CLASSES).nullable(),
  /** The number of skill and support objects that carry this tag. */
  gemCount: z.number().int(),
  sources: z.array(sourceRef),
});
export type TagObject = z.infer<typeof tagObject>;

export const keywordObject = z.strictObject({
  /** The exact key in keywords.json (PascalCase, case-sensitive). */
  id: z.string(),
  term: z.string(),
  /** The definition without formatting codes. Line breaks are "\n". */
  definition: z.string(),
  /** The definition as in the source. */
  rawDefinition: z.string(),
  /** Sorted, unique ids of keywords that the definition names by link mark. The keyword itself is left out. */
  links: z.array(z.string()),
  /** Passive nodes that the definition names by link mark. Sorted by node ID. They are not keyword links. */
  passiveLinks: z.array(passiveLink),
  class: z.enum(KEYWORD_CLASSES),
  /** The rule that gave the class, for example "pattern:monster-modifier" or "default-mechanic". */
  classRule: z.string(),
  sources: z.array(sourceRef),
});
export type KeywordObject = z.infer<typeof keywordObject>;

export const excludedEntry = z.strictObject({
  type: z.enum(["skill", "support", "ascendancy", "weaponType"]),
  id: z.string(),
  reason: z.string(),
});
export type ExcludedEntry = z.infer<typeof excludedEntry>;

export const GAP_KINDS = [
  "gem-without-skill-entry",
  "dangling-grants-skill",
  "dangling-recommended-support",
  "duplicate-display-name",
  "ascendancy-source-disagreement",
  "class-source-disagreement",
  "weapon-type-missing",
  "tag-without-class",
  "unresolved-link-mark",
  "keyword-empty",
  "keyword-class-uncertain",
  "gem-without-keywords",
  "recommended-support-is-dnt",
  "class-without-ascendancy",
  "weapon-type-name-missing",
  "quality-source-disagreement",
  "quality-missing",
  "quality-missing-support",
] as const;

export const gapEntry = z.strictObject({
  kind: z.enum(GAP_KINDS),
  id: z.string(),
  reason: z.string(),
});
export type GapEntry = z.infer<typeof gapEntry>;

const countList = z.array(z.strictObject({ value: z.string(), count: z.number().int() }));

export const objectSummary = z.strictObject({
  counts: z.strictObject({
    classes: z.number().int(),
    ascendancies: z.number().int(),
    weaponTypes: z.number().int(),
    skills: z.number().int(),
    skillsActive: z.number().int(),
    skillsSpirit: z.number().int(),
    supports: z.number().int(),
    tags: z.number().int(),
    keywords: z.number().int(),
    excluded: z.number().int(),
  }),
  /** Counts in the source files, before the exclusions. */
  sourceCounts: z.strictObject({
    classes: z.number().int(),
    ascendanciesRepoe: z.number().int(),
    ascendanciesTreeExport: z.number().int(),
    itemClasses: z.number().int(),
    gems: z.number().int(),
    gemsActive: z.number().int(),
    gemsSupport: z.number().int(),
    gemsSpirit: z.number().int(),
    skillsJsonKeys: z.number().int(),
    gemTags: z.number().int(),
    keywords: z.number().int(),
  }),
  gapCounts: z.record(z.string(), z.number().int()),
  uniqueGemIds: z.array(z.string()),
  tagClasses: countList,
  keywordClasses: countList,
  /** Link marks whose key is not in keywords.json, by key and place. The place is description, support-text, stat-text, keyword-definition or tag-display. */
  unresolvedMarks: z.array(z.strictObject({ key: z.string(), place: z.string(), count: z.number().int() })),
  /** Link marks that rules 2 to 5 of D-038 fixed. They are information, not gaps. */
  resolvedMarks: z.array(z.strictObject({ rule: z.enum(["case-insensitive", "plural-s", "alias", "passive"]), mark: z.string(), place: z.string(), key: z.string(), count: z.number().int() })),
  /** The marks fixed by each rule (rules 2 to 5). */
  resolvedByRule: countList,
  /** The number of skill objects and support objects with no keyword. */
  skillsWithoutKeywords: z.number().int(),
  supportsWithoutKeywords: z.number().int(),
  /** The number of skill objects and support objects for each quality state. */
  qualityStates: z.strictObject({
    skills: z.strictObject({ known: z.number().int(), noneInSource: z.number().int(), unknown: z.number().int() }),
    supports: z.strictObject({ known: z.number().int(), noneInSource: z.number().int(), unknown: z.number().int() }),
  }),
  /** Raw facts. Not rules. */
  rawFacts: z.strictObject({
    activeSkillTypes: countList,
    craftingTypes: countList,
    skillsWithoutRecommendedSupports: z.number().int(),
    duplicateRecommendedSupportsRemoved: z.number().int(),
  }),
});
export type ObjectSummary = z.infer<typeof objectSummary>;

export const objectSet = z.strictObject({
  schemaVersion: z.literal(OBJECTS_SCHEMA_VERSION),
  /** The patch label of the snapshot set file. */
  patch: z.string(),
  /** true when at least one source has an unverified patch. */
  hasUnverifiedPatch: z.boolean(),
  sources: z.array(z.strictObject({ sourceId: z.string(), commit: z.string() })),
  classes: z.array(classObject),
  ascendancies: z.array(ascendancyObject),
  weaponTypes: z.array(weaponTypeObject),
  skills: z.array(skillObject),
  supports: z.array(supportObject),
  tags: z.array(tagObject),
  keywords: z.array(keywordObject),
  excluded: z.array(excludedEntry),
  gaps: z.array(gapEntry),
  summary: objectSummary,
});
export type ObjectSet = z.infer<typeof objectSet>;
