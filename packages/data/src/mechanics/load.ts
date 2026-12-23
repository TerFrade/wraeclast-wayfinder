// Reads the pinned data for the ailment facts. The rules are in ailments.ts, so the page can use them without this file.
import type { SkillObject } from "../objects/schemas.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { AILMENTS, ailmentFacts, skillInput, type RawSkillEntries, type SkillAilments, type SkillFacts } from "./ailments.js";
import type { CombinationSkills } from "./combinations.js";
import { AILMENT_USES, EMPOWER_ENTRIES, GLORY_ENTRIES, NAME_ENTRIES } from "./reviewed-lists.js";

export function readSkillEntries(set: LoadedSnapshotSet): RawSkillEntries {
  return readSnapshotJson(set, "repoe-poe2", "data/skills.json") as RawSkillEntries;
}

type Skills = readonly Pick<SkillObject, "id" | "grantedSkills">[];

/** Skill record ID to the facts of the skill by itself. */
export function loadAilmentFacts(set: LoadedSnapshotSet, skills: Skills): ReadonlyMap<string, SkillFacts> {
  const entries = readSkillEntries(set);
  return new Map(skills.map((skill) => [skill.id, ailmentFacts(skillInput(skill, entries))]));
}

/** What an ailment preference reads (D-099, decision 8). Only a sure "yes" and only the decision "uses" count. A skill with neither has no entry. */
export function skillAilmentsOf(facts: ReadonlyMap<string, SkillFacts>, uses: typeof AILMENT_USES = AILMENT_USES): SkillAilments {
  return new Map([...facts].flatMap(([id, { ailments }]) => {
    const causes = AILMENTS.filter((ailment) => ailments[ailment].state === "yes");
    const used = uses.filter(({ skillId, decision }) => skillId === id && decision === "uses").flatMap((entry) => entry.ailments);
    return causes.length + used.length === 0 ? [] : [[id, { causes, uses: used }] as const];
  }));
}

export const loadSkillAilments = (set: LoadedSnapshotSet, skills: Skills): SkillAilments => skillAilmentsOf(loadAilmentFacts(set, skills));

/** Skill record ID to the input of combinationOf. An entry with the decision "no" has no effect there, so this leaves it out. */
export function combinationSkills(skills: readonly { id: string; displayName: string }[], facts: ReadonlyMap<string, SkillFacts>): CombinationSkills {
  const of = <T extends { skillId: string; decision: string }>(list: readonly T[]): ((id: string) => T[]) => {
    const byId = new Map<string, T[]>();
    for (const entry of list) if (entry.decision !== "no") byId.set(entry.skillId, [...(byId.get(entry.skillId) ?? []), entry]);
    return (id) => byId.get(id) ?? [];
  };
  const [names, uses, empowers, glory] = [of(NAME_ENTRIES), of(AILMENT_USES), of(EMPOWER_ENTRIES), of(GLORY_ENTRIES)];
  return new Map(skills.map(({ id, displayName }) => {
    const found = facts.get(id);
    if (found === undefined) throw new Error(`The skill ${id} has no ailment facts.`);
    return [id, { id, name: displayName, facts: found, names: names(id), uses: uses(id), empowers: empowers(id), glory: glory(id) }];
  }));
}
