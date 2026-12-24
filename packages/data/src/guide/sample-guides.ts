// Makes the sample guides of the page data from samples.ts, and checks them with the pinned data and the support rules.
// A sample with a problem stops the build of the page data, so that the page never shows it.
import type { ObjectSet, SkillObject, WeaponTypeObject } from "../objects/schemas.js";
import { skillLines } from "../objects/skill-effects.js";
import { weaponName } from "../rank/weapon-pairs.js";
import { isSupportPart, weaponAnswer, type WeaponData } from "../rank/weapons.js";
import { withoutLinkMarks } from "../preview/browser.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import type { RawSkillEntries } from "../mechanics/ailments.js";
import { readSupportTables, supportRecords, typedSkill } from "../mechanics/load-supports.js";
import { readSkillEntries } from "../mechanics/load.js";
import { ATTRIBUTES, RULES, canBeObtained, checkSetups, requirementTotals, type RuleName, type SkillSetup, type SupportRecord } from "../mechanics/supports.js";
import type { SampleAct, SampleGuide, SampleSkill, SampleSupport } from "./sample-guide-schema.js";
import { ACT_END_AREA_LEVELS, REVIEWED_SUPPORTS, SAMPLES, type ReviewedSupport, type SampleActInput, type SampleInput } from "./samples.js";

export interface SampleGuideData {
  objects: Pick<ObjectSet, "classes" | "skills" | "weaponTypes">;
  supports: readonly SupportRecord[];
  /** The entries of data/skills.json. */
  entries: RawSkillEntries;
  weaponData: WeaponData;
  /** The item level of the uncut gem of a gem level (data/base_items.json: drop_level). */
  itemLevels: { skill: ReadonlyMap<number, number>; support: ReadonlyMap<number, number> };
}

const UNCUT_GEM = /^Metadata\/Items\/Gems\/(Skill|Support)GemUncut(\d+)$/;

export function loadSampleGuideData(set: LoadedSnapshotSet, objects: SampleGuideData["objects"], weaponData: WeaponData): SampleGuideData {
  const items = readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, { drop_level?: unknown }>;
  const itemLevels = { skill: new Map<number, number>(), support: new Map<number, number>() };
  for (const [id, item] of Object.entries(items)) {
    const found = UNCUT_GEM.exec(id);
    if (found === null) continue;
    if (typeof item.drop_level !== "number") throw new Error(`Source data is not valid: data/base_items.json[${id}].drop_level is not a number`);
    itemLevels[found[1] === "Skill" ? "skill" : "support"].set(Number(found[2]), item.drop_level);
  }
  return { objects, supports: supportRecords(readSupportTables(set)), entries: readSkillEntries(set), weaponData, itemLevels };
}

/** The game text on one line. A line break of the game counts as a space. */
const plain = (text: string): string => withoutLinkMarks(text).replace(/\s+/g, " ").trim();
const list = new Intl.ListFormat("en-GB");
const SOCKETS = 2;
const NOT_SETTLED = "Attribute requirement" satisfies RuleName;

/** What a "yes" of each rule means, for the page. */
const RULE_TEXTS: Readonly<Record<Exclude<RuleName, typeof NOT_SETTLED>, string>> = {
  "Can support": "Each support can support its skill.",
  Category: "No skill has two supports of the same category.",
  Sockets: `No skill has more than ${SOCKETS} supports.`,
  "Lineage copy": "No lineage support is there more than one time.",
  "Global benefit copy": "No support gives the same global benefit from two skills.",
  "Kalguuran limit": "The number of Kalguuran supports is not above the limit.",
  "Can be obtained": "The game data shows that the player can obtain each support.",
};

const fail = (where: string, what: string): never => {
  throw new Error(`Sample guide "${where}": ${what}`);
};

/** The reviewed texts of a support. Each stat line must be in exactly one group, and each reviewed line must be in the game text. */
function supportTexts(record: SupportRecord, reviewed: readonly ReviewedSupport[], entries: RawSkillEntries, where: string): SampleSupport {
  const entry = reviewed.find(({ supportId }) => supportId === record.id);
  if (entry === undefined) return fail(where, `${record.name} is not in the reviewed list, so its lines are in no group.`);
  // The first text of the record is its description (load-supports.ts).
  const [description = "", ...statLines] = record.texts;
  const lines = [...entry.gains, ...entry.costs, ...entry.howItWorks];
  for (const line of lines) if (!statLines.includes(line) && !description.includes(line)) fail(where, `the line "${line}" is not in the game text of ${record.name}.`);
  for (const line of statLines) {
    const groups = lines.filter((other) => other === line).length;
    if (groups !== 1) fail(where, `the line "${line}" of ${record.name} is in ${groups === 0 ? "no group" : `${groups} groups`}.`);
  }
  const multiplier = (entries[record.partId] as { static?: { cost_multiplier?: unknown } } | undefined)?.static?.cost_multiplier;
  if (typeof multiplier !== "number") return fail(where, `the data gives no cost multiplier for ${record.name}.`);
  return {
    id: record.id,
    name: record.name,
    gains: [...entry.gains],
    costs: [...entry.costs, ...(multiplier > 100 ? [`Cost multiplier: ${multiplier}%`] : [])],
    howItWorks: [...entry.howItWorks],
  };
}

/** One skill of an act with its records. */
interface ActSkill {
  input: SampleActInput["skills"][number];
  skill: SkillObject;
  pairs: readonly (readonly [SupportRecord, SupportRecord])[];
}

/** Each set of supports that the choices of a skill permit. The first one has only first choices. */
const choicesOf = (pairs: ActSkill["pairs"]): SupportRecord[][] => pairs.reduce<SupportRecord[][]>((sets, pair) => sets.flatMap((set) => pair.map((one) => [...set, one])), [[]]);

/** The rules for each combination of the choices of the act. */
function actChecks(skills: readonly ActSkill[], weapon: string | null, entries: RawSkillEntries, where: string): SampleAct["checks"] {
  const combinations = skills.reduce<SkillSetup[][]>(
    (sets, { skill, pairs }) => sets.flatMap((set) => choicesOf(pairs).map((supports) => [...set, { skill: typedSkill(skill, entries), supports, sockets: SOCKETS, ...(weapon === null ? {} : { weapons: [weapon] }) }])),
    [[]],
  );
  for (const setups of combinations) {
    const wrong = checkSetups(setups).checks.find(({ rule, state }) => state !== (rule === NOT_SETTLED ? "not known" : "yes"));
    if (wrong === undefined) continue;
    const names = setups.map(({ skill, supports }) => `${skill.name} with ${list.format(supports.map(({ name }) => name))}`).join("; ");
    fail(where, `the rule "${wrong.rule}" gives "${wrong.state}" for ${names}. ${wrong.reason}`);
  }
  const totals = requirementTotals(combinations[0]!.flatMap(({ supports }) => supports));
  const needed = ATTRIBUTES.filter((attribute) => totals[attribute].total > 0 || totals[attribute].atLeast);
  const needs = needed.map((attribute) => `${totals[attribute].atLeast ? "at least " : ""}${totals[attribute].total} ${attribute}`);
  return RULES.map((rule) =>
    rule === NOT_SETTLED
      ? { rule, state: "not known", text: `The first choices need ${list.format(needs)} in total. The sample does not know the attributes of a character.` }
      : { rule, state: "yes", text: RULE_TEXTS[rule] });
}

export function buildSampleGuides(data: SampleGuideData, samples: readonly SampleInput[] = SAMPLES, reviewed: readonly ReviewedSupport[] = REVIEWED_SUPPORTS): SampleGuide[] {
  const { objects, entries, itemLevels, weaponData } = data;
  const find = <T extends { id: string }>(records: readonly T[], kind: string, id: string, where: string): T => records.find((one) => one.id === id) ?? fail(where, `no ${kind} has the ID "${id}".`);

  /** The item level of a gem that is available before the end of the act. */
  const itemLevelOf = (kind: keyof typeof itemLevels, level: number, name: string, where: string): number => itemLevels[kind].get(level) ?? fail(where, `the data gives no item level for ${name}, gem level ${level}.`);
  const checkLevel = (kind: keyof typeof itemLevels, level: number, name: string, areaLevel: number, where: string): void => {
    const itemLevel = itemLevelOf(kind, level, name, where);
    if (itemLevel > areaLevel) fail(where, `${name} is not available before the end of the act. Its gem level ${level} has item level ${itemLevel}, and the act ends at area level ${areaLevel}.`);
  };

  const buildAct = (sample: SampleInput, weapon: WeaponTypeObject | null, input: SampleActInput): { act: SampleAct; where: string } => {
    const where = `${sample.name}, Act ${input.act}`;
    const areaLevel = ACT_END_AREA_LEVELS[input.act] ?? fail(where, "the act has no area level.");
    const skills = input.skills.map((one): ActSkill => {
      const skill = find(objects.skills, "skill", one.id, where);
      checkLevel("skill", skill.craftingLevel, skill.displayName, areaLevel, where);
      // With no weapon in the sample, the skill must work with each weapon.
      for (const { id } of weapon === null ? objects.weaponTypes : [weapon]) {
        const { state } = weaponAnswer(skill, id, weaponData);
        if (state !== "usable") fail(where, `the weapon of the sample does not agree with ${skill.displayName}. The answer for ${weaponName(id)} is "${state}".`);
      }
      const pairs = one.supports.map((pair) => pair.map((id) => {
        const record = find(data.supports, "support", id, where);
        const obtained = canBeObtained(record);
        if (obtained.state !== "yes") fail(where, `${record.name} is not obtainable. The answer is "${obtained.state}". ${obtained.reason}`);
        checkLevel("support", record.craftingLevel, record.name, areaLevel, where);
        return record;
      }) as [SupportRecord, SupportRecord]);
      return { input: one, skill, pairs };
    });

    const temporaryText = (skill: SkillObject, id: string): string => {
      const next = find(objects.skills, "skill", id, where);
      const itemLevel = itemLevelOf("skill", next.craftingLevel, next.displayName, where);
      if (itemLevel <= areaLevel) fail(where, `${skill.displayName} is not temporary, because ${next.displayName} is available in this act.`);
      const nextAct = sample.acts.find((other) => other.act > input.act && other.skills[0].id === id) ?? fail(where, `${next.displayName} does not replace ${skill.displayName} in a later act.`);
      return `${skill.displayName} is a temporary main skill. ${next.displayName} needs gem level ${next.craftingLevel}, which has item level ${itemLevel}. Act ${input.act} ends at area level ${areaLevel} (COMMUNITY EVIDENCE, poe2db). ${next.displayName} replaces ${skill.displayName} in Act ${nextAct.act}, when gem level ${next.craftingLevel} is available.`;
    };

    const quotes = input.together.quotes.map(({ skillId, text }) => {
      const { skill } = skills.find((one) => one.skill.id === skillId) ?? fail(where, `the quote "${text}" is for a skill that is not in the act.`);
      const texts = skill.grantedSkills.flatMap(({ id, description }) => [description ?? "", ...skillLines(entries[id]).flatMap((line) => line.texts.map((one) => one.text))]);
      if (!texts.some((one) => plain(one).includes(text))) fail(where, `the quote "${text}" is not in the game text of ${skill.displayName}.`);
      return { skill: skill.displayName, text };
    });

    return {
      where,
      act: {
        act: input.act,
        skills: skills.map(({ input: { replacedBy }, skill, pairs }, place): SampleSkill => ({
          id: skill.id,
          name: skill.displayName,
          gemLevel: skill.craftingLevel,
          role: place === 0 ? "main" : "second",
          temporary: replacedBy === undefined ? null : temporaryText(skill, replacedBy),
          descriptions: [...new Set(skill.grantedSkills.filter(({ id }) => !isSupportPart(id)).flatMap(({ description }) => (description?.trim() ? [plain(description)] : [])))],
          supports: pairs.map(([first, alternative]) => ({ first: supportTexts(first, reviewed, entries, where), alternative: supportTexts(alternative, reviewed, entries, where) })),
        })),
        together: { text: input.together.text, quotes },
        changes: null,
        checks: actChecks(skills, sample.weapon, entries, where),
      },
    };
  };

  return samples.map((sample) => {
    if (!objects.classes.some(({ name }) => name === sample.characterClass)) fail(sample.name, `no class has the name "${sample.characterClass}".`);
    const weapon = sample.weapon === null ? null : find(objects.weaponTypes, "weapon type", sample.weapon, sample.name);
    const acts = sample.acts.map((input) => buildAct(sample, weapon, input).act);
    return {
      id: sample.id,
      name: sample.name,
      characterClass: sample.characterClass,
      weapon: weapon && weaponName(weapon.id),
      acts: acts.map((act, place) => (place === 0 ? act : { ...act, changes: changesFrom(acts[place - 1]!, act) })),
    };
  });
}

function changesFrom(before: SampleAct, after: SampleAct): NonNullable<SampleAct["changes"]> {
  const skills = (act: SampleAct): { id: string; name: string }[] => act.skills;
  const supports = (act: SampleAct): { id: string; name: string }[] => act.skills.flatMap((skill) => skill.supports.flatMap(({ first, alternative }) => [first, alternative]));
  const notIn = (some: readonly { id: string; name: string }[], others: readonly { id: string }[]): string[] => [...new Set(some.filter(({ id }) => !others.some((other) => other.id === id)).map(({ name }) => name))];
  return {
    newSkills: notIn(skills(after), skills(before)),
    removedSkills: notIn(skills(before), skills(after)),
    newSupports: notIn(supports(after), supports(before)),
    removedSupports: notIn(supports(before), supports(after)),
  };
}
