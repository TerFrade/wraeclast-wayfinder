// Schemas of the phase 2C modifier objects.
// The output is a pure function of the snapshot set. It has no timestamps.

import { z } from "zod";
import { sourceRef } from "./schemas.js";
import { TRIGGERS } from "./modifier-name.js";

/** Version of the modifier object layer. Change it when a field or a rule changes. The 2A objects keep their own version. */
export const MODIFIERS_SCHEMA_VERSION = "2c.5";

export const STAT_KINDS = ["INC", "MORE", "FLAT", "CHANCE"] as const;
/** global: no extra words. local: no extra words and the stat ID starts with "local_". scoped: the template has extra words (the qualifier). */
export const STAT_SCOPES = ["global", "local", "scoped"] as const;
/**
 * Where the English template came from.
 * pob-main: PoB StatDescriptions/stat_descriptions.json.
 * pob-other: another PoB StatDescriptions file (not a Specific_Skill_Stat_Descriptions file).
 * pob-skill-specific: a PoB Specific_Skill_Stat_Descriptions file.
 * skill-stat-text: the stat_text of repoe skills.json. This text has the numbers of one skill level, so the layer turns each number into a slot.
 */
/**
 * How the layer picked the template inside the source.
 * index-entry: the entry that the file index names for the stat ID.
 * first-entry-with-text: the index entry of the stat ID has no text. The layer used the first entry of the same file (lowest entry number) that lists the stat ID and has a text.
 * skill-stat-text: the stat_text of repoe skills.json.
 */
export const TEXT_PICKS = ["index-entry", "first-entry-with-text", "skill-stat-text"] as const;
export type TextPick = (typeof TEXT_PICKS)[number];

export const TEXT_SOURCES = ["pob-main", "pob-other", "pob-skill-specific", "skill-stat-text"] as const;
export type TextSource = (typeof TEXT_SOURCES)[number];

/**
 * The level of the template text. It follows the 2B levels. The text comes from pinned data, so it is always main-source.
 */
export const MODIFIER_EVIDENCE = ["main-source"] as const;
/**
 * The level of the grouping (the name core). The name rule makes the core from the template words. The owner did not check it in the game.
 * So the grouping is always inferred.
 */
export const MODIFIER_GROUPING_EVIDENCE = ["inferred"] as const;
/**
 * The direction of the template wording. increase: "increased", "more", "to", "additional", "chance to". decrease: "reduced", "less".
 * The stat ID never gives it.
 */
export const DIRECTIONS = ["increase", "decrease"] as const;

export const modifierStat = z.strictObject({
  statId: z.string(),
  kind: z.enum(STAT_KINDS),
  /** The direction of the template wording. A positive range of the value gives the variant of the template. */
  direction: z.enum(DIRECTIONS),
  scope: z.enum(STAT_SCOPES),
  /** The extra words of a scoped stat. Several parts are joined with "; ". null when the scope is not "scoped". */
  qualifier: z.string().nullable(),
  /** The English template, with no markup and the value slots in place. For skill-stat-text it holds the numbers as slots. */
  template: z.string(),
  textSource: z.enum(TEXT_SOURCES),
  /** How the template was picked inside the source file. */
  textPick: z.enum(TEXT_PICKS),
  /** The rule that made the name core and the kind. */
  rule: z.enum(["quantifier", "chain-count", "chance-to"]),
  /** The event of the text ("on Hit", "when Hit", "on Kill" ...). "unspecified" when the text has no trigger clause after the name core. Never guessed. */
  trigger: z.enum(TRIGGERS),
  /** Plain lower-case words of the trigger clause and the other extra clauses, for example ["crit"] or ["attack"]. [] when the trigger is "unspecified". */
  conditions: z.array(z.string()),
  /** The name core in the template, before a core alias. Present only when the stat used an alias. The template keeps its original text. */
  aliasFrom: z.string().optional(),
  /** The level of the template text. */
  evidenceLevel: z.enum(MODIFIER_EVIDENCE),
  /** The level of the grouping under the name core. */
  groupingEvidence: z.enum(MODIFIER_GROUPING_EVIDENCE),
  /** The number of mod records in repoe mods.json that list this stat ID. */
  usedByMods: z.number().int().nonnegative(),
  /** The number of skill entries in repoe skills.json that list this stat ID (static stats or stat_text). */
  usedBySkills: z.number().int().nonnegative(),
  source: sourceRef,
});
export type ModifierStat = z.infer<typeof modifierStat>;

export const modifierObject = z.strictObject({
  /** "modifier:" and the name core, for example "modifier:attack speed". */
  id: z.string(),
  /** The name core with the case of the template. */
  name: z.string(),
  /** The name core, folded. */
  core: z.string(),
  /** true for a defence core ("area damage taken"). The offence core "area damage" is a different object. */
  taken: z.boolean(),
  /** The version of the name rule. */
  nameRule: z.string(),
  /** The level of the template texts of the object. */
  evidenceLevel: z.enum(MODIFIER_EVIDENCE),
  /** The level of the grouping: the name core of the object. */
  groupingEvidence: z.enum(MODIFIER_GROUPING_EVIDENCE),
  /** All stat IDs of the family, sorted by stat ID. */
  stats: z.array(modifierStat),
  /** The files that gave the templates of this object, sorted. */
  sourceFiles: z.array(z.strictObject({ sourceId: z.string(), file: z.string() })),
});
export type ModifierObject = z.infer<typeof modifierObject>;

/** A stat ID that has a template, but the name rule cannot cut the template to a name core. */
export const unreducedStat = z.strictObject({
  statId: z.string(),
  failure: z.enum(["multi-stat", "no-slot", "multi-slot", "other-form"]),
  template: z.string(),
  textSource: z.enum(TEXT_SOURCES),
  file: z.string(),
});
export type UnreducedStat = z.infer<typeof unreducedStat>;

/** A stat ID with no template in any source. Its name stays unknown. */
export const noTemplateStat = z.strictObject({
  statId: z.string(),
  inMods: z.boolean(),
  inSkills: z.boolean(),
  /** true when a PoB StatDescriptions index lists this stat ID (an entry with no text). */
  inPobIndex: z.boolean(),
  /** true when a single-stat mod record that lists this stat ID has a text (a fallback that this layer does not use). */
  modTextAvailable: z.boolean(),
});
export type NoTemplateStat = z.infer<typeof noTemplateStat>;

const count = z.number().int().nonnegative();
const countPair = z.strictObject({ value: z.string(), count });

export const modifierSummary = z.strictObject({
  counts: z.strictObject({
    modifiers: count,
    modifiersTaken: count,
    modifiersOnlyScoped: count,
    statEntries: count,
    statEntriesByKind: z.array(countPair),
    /** The stat entries by kind and direction, for example "INC decrease". */
    statEntriesByDirection: z.array(countPair),
    statEntriesByScope: z.array(countPair),
    statEntriesByTextSource: z.array(countPair),
    unreduced: count,
    noTemplate: count,
  }),
  /** Distinct stat IDs by source, and how many have a template. */
  statIds: z.strictObject({
    mods: count,
    skills: count,
    pobIndexMain: count,
    pobIndexAllFiles: count,
    union: count,
    modsWithPobTemplate: count,
    modsWithPobMainTemplate: count,
    skillsWithPobTemplate: count,
    skillsWithPobMainTemplate: count,
    skillsWithSkillTextOnly: count,
    unionWithPobTemplate: count,
    unionWithSkillTextOnly: count,
    unionWithNoTemplate: count,
    noTemplateModsOnly: count,
    noTemplateSkillsOnly: count,
    noTemplateBoth: count,
    noTemplateModTextAvailable: count,
    skillStatEntriesWithoutId: count,
  }),
  /** The mod stat IDs by mod domain. A stat ID counts once in each domain that lists it. */
  modDomains: z.array(z.strictObject({ domain: z.string(), statIds: count, withTemplate: count, withoutTemplate: count })),
  pobFiles: z.array(
    z.strictObject({
      file: z.string(),
      tier: z.enum(["main", "other", "skill-specific"]),
      parent: z.string().nullable(),
      indexIds: count,
      entries: count,
      idsAlsoInMain: count,
      idsNotInMain: count,
      sameTemplateAsMain: count,
      differentTemplateFromMain: count,
    }),
  ),
  pobFileTotals: z.strictObject({ files: count, main: count, other: count, skillSpecific: count, idsInOtherFilesNotInMain: count }),
  /** Stat IDs that more than one entry of one PoB file lists. */
  idsInSeveralEntries: z.array(z.strictObject({ file: z.string(), statId: z.string(), entries: z.array(z.string()) })),
  /** Stat IDs with templates in two or more PoB files that give different name cores. */
  coreConflicts: count,
  reduction: z.strictObject({
    templates: count,
    reduced: count,
    failures: z.array(countPair),
    byRule: z.array(countPair),
    /** Templates that the rule does not cut and that have the words "chance to", by failure class. */
    chanceToNotReduced: z.array(countPair),
    /** "other-form" templates with the word "chance" and no "chance to" right after the slot (for example "chance for", "chance when"). */
    otherFormOtherChance: count,
  }),
  ambiguity: z.strictObject({
    coresWithLocalAndGlobal: count,
    coresWithLocalAndGlobalDifferentText: z.array(z.string()),
    coresWithSeveralUnscopedIdsOfOneKind: count,
    coresWithSeveralKinds: count,
    /** Cores that have an INC stat and a CHANCE stat. They are two entries of one object, because they are two different stat kinds. */
    coresWithIncAndChance: z.array(z.string()),
    takenCoresWithOffenceTwin: z.array(z.string()),
    takenCores: count,
  }),
  /** The core aliases of the name rule, and how many stat entries each one changed. */
  aliases: z.array(
    z.strictObject({
      from: z.string(),
      to: z.string(),
      evidenceLevel: z.enum(["owner-direction"]),
      verifiedInGame: z.literal(false),
      decision: z.string(),
      statEntries: count,
      /** The stat IDs of the entries that used the alias, sorted. */
      statIds: z.array(z.string()),
    }),
  ),
  /** The triggers of the stat entries. */
  triggers: z.strictObject({
    byTrigger: z.array(countPair),
    /** Entries with the trigger "unspecified", by kind. Unknown is not "on-hit". */
    unspecifiedByKind: z.array(countPair),
    /** CHANCE entries that have no qualifier (global or local) and the trigger "unspecified". */
    chanceUnscopedUnspecified: count,
    /** CHANCE entries that have no qualifier and the trigger "on-hit". */
    chanceUnscopedOnHit: count,
    /** Entries that the plain "on Hit" form made unscoped, by kind (without that rule, they are scoped). */
    plainOnHitByKind: z.array(countPair),
    /** Cores that have a CHANCE stat with the trigger on-hit and another CHANCE stat with the trigger unspecified, in any scope. The layer does not merge them. */
    coresWithOnHitAndUnspecified: z.array(z.string()),
    /** The same, but both stats are unscoped (global or local). A plain word reaches both. */
    coresWithOnHitAndUnspecifiedUnscoped: z.array(z.string()),
  }),
  /** How the layer read the PoB texts. */
  textRead: z.strictObject({
    /** Stat IDs with no text through any index entry, and a text in another entry of the same file. The first such entry gave the template. */
    idsFixedByFirstEntryWithText: count,
    /** Of these: IDs that had no template before the rule. */
    fixedPreviouslyNoTemplate: count,
    /** Of these: IDs that had only a skill stat_text before the rule. */
    fixedPreviouslySkillTextOnly: count,
    /** Of the IDs fixed: how many the rule cuts to a stat entry. */
    fixedReduced: count,
    /** Stat IDs with different template texts in two or more PoB files (the first file in the order main, other, skill-specific wins). */
    idsWithDifferentTextsInFiles: count,
  }),
  skillStatMapCheck: z.strictObject({
    file: z.string(),
    statIds: count,
    statIdsWithOurEntry: count,
    statIdsWithoutOurEntry: count,
    /** Stat IDs with our entry and an SkillStatMap type of INC, MORE or BASE. The name and kind counts below cover only these. */
    comparable: count,
    /** Stat IDs with our entry and another SkillStatMap type (LIST, FLAG and so on). */
    notComparable: count,
    nameAgree: count,
    nameDisagree: count,
    kindAgree: count,
    kindDisagree: count,
    idsWithSeveralMods: count,
    disagreements: z.array(
      z.strictObject({ statId: z.string(), core: z.string(), kind: z.enum(STAT_KINDS), ssmName: z.string(), ssmType: z.string(), ssmFlags: z.number(), nameAgree: z.boolean(), kindAgree: z.boolean() }),
    ),
  }),
  skillTreeCheck: z.strictObject({
    file: z.string(),
    measured: z.boolean(),
    lines: count,
    matched: count,
    unmatchedSample: z.array(z.string()),
  }),
  strictJson: z.array(z.strictObject({ sourceId: z.string(), file: z.string(), parses: z.boolean(), entries: count, entriesWithEnglish: count })),
});
export type ModifierSummary = z.infer<typeof modifierSummary>;

export const modifierSet = z.strictObject({
  schemaVersion: z.literal(MODIFIERS_SCHEMA_VERSION),
  patch: z.string(),
  hasUnverifiedPatch: z.boolean(),
  sources: z.array(z.strictObject({ sourceId: z.string(), commit: z.string() })),
  nameRule: z.string(),
  modifiers: z.array(modifierObject),
  unreduced: z.array(unreducedStat),
  noTemplate: z.array(noTemplateStat),
  summary: modifierSummary,
});
export type ModifierSet = z.infer<typeof modifierSet>;
