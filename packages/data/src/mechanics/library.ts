// The mechanics library (D-099, D-100): one checked entry for each game rule that the engine uses.
// Other code imports the value or names the entry. It does not copy the rule.
// checkLibrary compares each entry with the pinned data. A patch note is not in Git, so a person must check it by hand.
// A new rule comes with the first phase that uses it.

import { withoutLinkMarks } from "../preview/browser.js";
import type { RawSkillEntries } from "./ailments.js";
import { statValues } from "./ailments.js";

export type RuleSource =
  /** quote: a part of the keyword text without link marks. */
  | { kind: "keyword"; id: string; quote: string }
  /** The stat must be in this granted skill. value: its highest value. */
  | { kind: "stat"; statId: string; grantedSkillId: string; value?: number }
  /** The active skill type must be in this granted skill. */
  | { kind: "type"; typeId: string; grantedSkillId: string }
  | { kind: "patch notes"; line: number; quote: string; check: "by hand" };

export interface RuleValue {
  name: string;
  value: number;
  unit: "%" | " seconds" | " Glory" | " per type";
  /** The quote of each source must have the value. The first source is the best one. */
  sources: readonly RuleSource[];
}

export interface MechanicRule {
  id: string;
  title: string;
  rule: string;
  values: readonly RuleValue[];
  sources: readonly RuleSource[];
  /** The patch label of the snapshot set. */
  patch: string;
  /** VERIFIED DATA is for the named snapshot and the patch notes. The live game was not checked. */
  evidence: "VERIFIED DATA";
  usedBy: readonly string[];
  /** Two sources disagree. The rule uses the better source. "lower" is the text that the rule does not use. */
  conflict: { note: string; lower: RuleSource } | null;
}

/** The commit of the snapshot that all keyword, stat and type sources name. */
export const LIBRARY_SNAPSHOT = { sourceId: "repoe-poe2", commit: "70f3cab9de23ffec9f1f514741074f02380405ab", keywords: "data/keywords.json", skills: "data/skills.json" } as const;

const PATCH = "1.0.0";
const keyword = (id: string, quote: string): RuleSource => ({ kind: "keyword", id, quote });
const notes = (line: number, quote: string): RuleSource => ({ kind: "patch notes", line, quote, check: "by hand" });
const entry = (rule: Omit<MechanicRule, "patch" | "evidence" | "conflict"> & Partial<Pick<MechanicRule, "conflict">>): MechanicRule => ({ patch: PATCH, evidence: "VERIFIED DATA", conflict: null, ...rule });

const CAN_CAUSE = "Mechanics library: what a skill can cause";
const LINKS = "Mechanics library: combinations";

export const MECHANIC_RULES: readonly MechanicRule[] = [
  entry({
    id: "shock",
    title: "Shock",
    rule: "Lightning damage from hits can Shock. More damage gives a higher chance. A Shocked target takes more damage from all sources.",
    values: [{ name: "increased damage taken", value: 20, unit: "%", sources: [keyword("Shock", "causes targets to take 20% increased damage")] }],
    sources: [keyword("Shock", "Lightning damage from Hits Contributes to chance to Shock enemies. The higher the Lightning damage dealt, the higher the chance.")],
    usedBy: [CAN_CAUSE, LINKS],
  }),
  entry({
    id: "ignite",
    title: "Ignite",
    rule: "Fire damage from hits gives Flammability. Flammability gives hits the chance to Ignite. Ignite deals Fire damage over time.",
    values: [
      { name: "duration", value: 5, unit: " seconds", sources: [notes(1096, "The base duration of Ignite is now 5 seconds"), keyword("Ignite", "lasts for 5 seconds by default")] },
      { name: "part of the Fire damage of the hit, per second", value: 20, unit: "%", sources: [keyword("Ignite", "Fire damage per second equal to 20% of the Fire damage dealt by the Hit")] },
    ],
    sources: [
      keyword("Ignite", "The chance for a Hit to Ignite a target is determined by the total Magnitude of Flammability on the target"),
      keyword("Flammability", "Fire damage from Hits Contributes to the Magnitude of Flammability"),
    ],
    usedBy: [CAN_CAUSE, LINKS],
  }),
  entry({
    id: "freeze",
    title: "Freeze",
    rule: "Cold damage from hits builds up Freeze until the enemy is Frozen.",
    values: [],
    sources: [keyword("Freeze", "Cold damage from Hits Contributes to Freeze Buildup on enemies until they become Frozen.")],
    usedBy: [CAN_CAUSE, LINKS],
  }),
  entry({
    id: "chill",
    title: "Chill",
    rule: "Cold damage from hits can Chill. No chance is necessary. A Chill below the minimum has no effect.",
    values: [{ name: "minimum Magnitude", value: 30, unit: "%", sources: [keyword("Chill", "Chills smaller than 30% will be ignored"), keyword("Chill", "with a minimum of 30%")] }],
    sources: [keyword("Chill", "Cold damage from Hits can Chill by default, and does not require a chance to inflict Chill.")],
    usedBy: [CAN_CAUSE, LINKS],
  }),
  entry({
    id: "poison",
    title: "Poison",
    rule: "Poison needs a source of Poison chance. Physical or Chaos damage alone does not Poison.",
    values: [
      { name: "duration", value: 4, unit: " seconds", sources: [notes(1086, "Poison now has a base duration of 4 seconds"), keyword("Poison", "lasts 4 seconds by default")] },
      { name: "part of the Physical and Chaos damage of the hit, per second", value: 20, unit: "%", sources: [keyword("Poison", "Chaos damage per second equal to 20% of the Pre-mitigation Physical and Chaos damage")] },
    ],
    sources: [keyword("Poison", "it cannot be inflicted without an explicit source of Poison chance")],
    usedBy: [CAN_CAUSE, LINKS],
  }),
  entry({
    id: "bleeding",
    title: "Bleeding",
    rule: "Bleeding needs a source of Bleeding chance. Physical damage alone does not cause it.",
    values: [
      { name: "duration on Monsters", value: 8, unit: " seconds", sources: [notes(1094, "Bleeding now has a base duration of 8 seconds on Monsters"), keyword("Bleeding", "8 seconds on non-players")] },
      { name: "duration on players", value: 5, unit: " seconds", sources: [keyword("Bleeding", "Bleeding lasts 5 seconds on players")] },
      {
        name: "part of the Physical damage of the hit, per second",
        value: 30,
        unit: "%",
        sources: [notes(1092, "Physical damage per second equal to 30% of the Pre-mitigation Physical damage of the Hit"), keyword("Bleeding", "Physical damage per second equal to 30% of the Pre-mitigation Physical damage of the Hit")],
      },
    ],
    sources: [keyword("Bleeding", "Physical damage does not inherently inflict Bleeding — inflicting it requires a source of Bleeding chance.")],
    usedBy: [CAN_CAUSE, LINKS],
    conflict: {
      note: "The keyword gives 8 seconds for all non-players. The patch notes, line 1094, give 8 seconds for Monsters and say \"Players and Minions are not affected by this change\". Thus Minions keep the old 5 seconds. The rule uses the patch notes.",
      lower: keyword("Bleeding", "8 seconds on non-players"),
    },
  }),
  entry({
    id: "ailment-stop",
    title: "Ailment stop",
    rule: "A stat such as never_shock stops the ailment for its part of the skill. The other parts of the skill can still cause it.",
    values: [],
    sources: [
      { kind: "stat", statId: "never_shock", grantedSkillId: "ShockchainArrowPlayer" },
      { kind: "stat", statId: "never_shock", grantedSkillId: "ChargedSlashPlayer" },
    ],
    usedBy: [CAN_CAUSE],
  }),
  entry({
    id: "damage-conversion",
    title: "Damage conversion",
    rule: "Converted damage has only the new type. It scales with the new type and causes the ailments of the new type, not of the old type. There are two steps: first the skill itself, then all other sources. Damage over time cannot be converted.",
    values: [],
    sources: [
      keyword("Conversion", "Fire damage converted to Lightning now scales with Lightning damage modifiers and causes Shock, but no longer scales with Fire damage modifiers or causes Ignite."),
      keyword("Conversion", "Conversion inherent to Skills occurs first, then Conversion from all other sources. Damage over time cannot be converted."),
      { kind: "stat", statId: "active_skill_base_physical_damage_%_to_convert_to_lightning", grantedSkillId: "LightningArrowPlayer", value: 100 },
    ],
    usedBy: [CAN_CAUSE],
  }),
  entry({
    id: "damage-gained-as-extra",
    title: "Damage gained as extra",
    rule: "It adds damage of a new type and keeps the first damage. The extra damage scales only with the new type. It has the same two steps as conversion. Damage over time cannot benefit from it.",
    values: [],
    sources: [
      keyword("Gain", "Damage gained as a specific damage type only scales with modifiers to the new type"),
      keyword("Gain", "Damage Gain occurs in the same two step process as Damage Conversion. Damage over time cannot benefit from damage Gain."),
      { kind: "stat", statId: "active_skill_base_all_damage_%_to_gain_as_cold", grantedSkillId: "ArcticCyclonePlayer" },
    ],
    usedBy: [CAN_CAUSE],
  }),
  entry({
    id: "skill-part-types",
    title: "Attack, spell, Melee and Slam",
    rule: "The active skill types of a part of a skill say if this part is an Attack, a Spell, Melee or a Slam. An Attack is not a Spell. A Slam is Melee.",
    values: [],
    sources: [
      keyword("Attack", "Spells are not Attacks."),
      keyword("Slam", "Slams are Melee Attacks that cause damaging areas of effect"),
      { kind: "type", typeId: "Attack", grantedSkillId: "LightningArrowPlayer" },
      { kind: "type", typeId: "Spell", grantedSkillId: "SparkPlayer" },
      { kind: "type", typeId: "Melee", grantedSkillId: "EarthquakePlayer" },
      { kind: "type", typeId: "Slam", grantedSkillId: "EarthquakePlayer" },
    ],
    usedBy: [LINKS],
  }),
  entry({
    id: "empower",
    title: "Empower",
    rule: "A skill that empowers names the type of skill that it empowers. The text of the skill is above the general text about Warcries.",
    values: [],
    sources: [
      keyword("Empowered", "Empowered Skills do not have any inherent bonuses"),
      keyword("Warcry", "Empower your subsequent Melee Attacks"),
      { kind: "type", typeId: "EmpowersOtherSkill", grantedSkillId: "SeismicCryPlayer" },
    ],
    usedBy: [LINKS],
  }),
  entry({
    id: "glory",
    title: "Glory",
    rule: "Each skill that needs Glory has its own way to get it. The text of the skill gives the way.",
    values: [],
    sources: [keyword("Glory", "These Skills each have a method of generating Glory"), { kind: "type", typeId: "CanGainGlory", grantedSkillId: "WarBannerPlayer" }],
    usedBy: [LINKS],
  }),
  entry({
    id: "banners",
    title: "Banners",
    rule: "A Banner Skill gets Glory when you attack enemies. You can place one Banner of each type at the same time.",
    values: [
      { name: "Glory to place a Banner", value: 100, unit: " Glory", sources: [notes(2041, "They now require 100 Glory to use (previously 200)")] },
      { name: "limit of placed Banners", value: 1, unit: " per type", sources: [notes(2041, "Banner Skills no longer have a shared global limit and are now limited to 1 per type of Banner.")] },
    ],
    sources: [
      notes(1224, "It no longer grants There is no Limit to the number of Banners you can place, as this is now standard behaviour."),
      keyword("Banner", "Banner Skills generate Glory when you attack a Monster"),
    ],
    usedBy: [LINKS],
    conflict: {
      note: "The keyword says that one Banner is the normal limit. The patch notes, line 2041, say one for each type. The rule uses the patch notes. When the keyword text changes, look at both sources again and remove this note.",
      lower: keyword("Banner", "Normally you have a limit of a single Banner placed at one time."),
    },
  }),
];

export function mechanicRule(id: string): MechanicRule {
  const rule = MECHANIC_RULES.find((item) => item.id === id);
  if (rule === undefined) throw new Error(`The mechanics library has no rule "${id}".`);
  return rule;
}

export interface LibraryData {
  keywords: Readonly<Record<string, { definition: string } | undefined>>;
  skills: RawSkillEntries;
}

const plain = (text: string): string => withoutLinkMarks(text).replace(/\s+/g, " ").trim();

/** The problem with one source, or null. checkLibrary cannot read the patch notes. */
function sourceProblem(source: RuleSource, data: LibraryData): string | null {
  if (source.kind === "patch notes") return null;
  if (source.kind === "keyword") {
    const found = data.keywords[source.id];
    if (found === undefined) return `the keyword ${source.id} is not in the data`;
    return plain(found.definition).includes(source.quote) ? null : `the keyword ${source.id} does not have the text "${source.quote}"`;
  }
  const skill = data.skills[source.grantedSkillId];
  if (skill === undefined) return `the skill ${source.grantedSkillId} is not in the data`;
  if (source.kind === "type") return skill.active_skill?.types?.includes(source.typeId) ? null : `the skill ${source.grantedSkillId} does not have the type ${source.typeId}`;
  const values = (skill.stat_sets ?? []).flatMap((statSet) => statValues(statSet).get(source.statId) ?? []);
  if (values.length === 0) return `the skill ${source.grantedSkillId} does not have the stat ${source.statId}`;
  const highest = Math.max(...values);
  return source.value === undefined || source.value === highest ? null : `the stat ${source.statId} of ${source.grantedSkillId} is ${highest}, not ${source.value}`;
}

/** The value with its unit must be in the quote, for example "20%" or "5 seconds". */
function quoteHasValue(quote: string, { value, unit }: RuleValue): boolean {
  return new RegExp(`(?<![\\d.])${String(value).replace(".", "\\.")}${unit}(?!\\w)`).test(quote);
}

/** Each problem of the library, with the title of its rule. An empty list means that the library agrees with the pinned data. */
export function checkLibrary(rules: readonly MechanicRule[], data: LibraryData): string[] {
  return rules.flatMap((rule) => {
    const all = [...rule.sources, ...rule.values.flatMap(({ sources }) => sources), ...(rule.conflict === null ? [] : [rule.conflict.lower])];
    const values = rule.values.flatMap((value) =>
      value.sources.flatMap((source) => ("quote" in source && !quoteHasValue(source.quote, value) ? [`the ${source.kind} text for "${value.name}" does not give ${value.value}${value.unit}`] : [])),
    );
    return [...new Set([...all.flatMap((source) => sourceProblem(source, data) ?? []), ...values])].map((problem) => `Rule "${rule.title}": ${problem}.`);
  });
}
