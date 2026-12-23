import { beforeAll, describe, expect, it } from "vitest";
import type { SkillObject } from "../objects/schemas.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { AILMENT_DECISIONS, DAMAGE_DECISIONS } from "./ailment-decisions.js";
import type { RawSkillEntries } from "./ailments.js";
import { ailmentUseEvidence, empowerEvidence, gloryEvidence, nameEvidence } from "./candidates.js";
import { readSkillEntries } from "./load.js";
import { AILMENT_USES, EMPOWER_ENTRIES, GLORY_ENTRIES, NAME_ENTRIES, type TypeCondition } from "./reviewed-lists.js";

interface Row { skillId: string; name: string; target?: string; decision: string; reason: string }

let menu: SkillObject[];
let entries: RawSkillEntries;
let weaponTypes: Set<string>;
let candidates: Record<"names" | "uses" | "empowers" | "glory", string[]>;

beforeAll(() => {
  const { objects, offered } = loadToolData({ allowUnverified: true });
  menu = objects.skills.filter((skill) => offered.refusal(skill) === null);
  entries = readSkillEntries(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }));
  weaponTypes = new Set(objects.weaponTypes.map(({ id }) => id));
  const names = [...new Set(menu.map(({ displayName }) => displayName))];
  const found = (evidence: (skill: SkillObject, entries: RawSkillEntries) => unknown): string[] => menu.filter((skill) => evidence(skill, entries) !== null).map(({ id }) => id);
  candidates = {
    names: menu.flatMap((skill) => [...nameEvidence(skill, entries, names).keys()].map((target) => `${skill.id} > ${target}`)),
    uses: found(ailmentUseEvidence),
    empowers: found(empowerEvidence),
    glory: found(gloryEvidence),
  };
}, 60_000);

const keyOf = ({ skillId, target }: Row): string => (target === undefined ? skillId : `${skillId} > ${target}`);

/** The problems of one list against the candidates of the data. */
function problems(list: readonly Row[], wanted: readonly string[]): string[] {
  const keys = list.map(keyOf);
  const names = new Map(menu.map(({ id, displayName }) => [id, displayName]));
  return [
    ...wanted.filter((key) => !keys.includes(key)).map((key) => `no decision: ${key}`),
    ...keys.filter((key) => !wanted.includes(key)).map((key) => `not a candidate: ${key}`),
    ...keys.filter((key, n) => keys.indexOf(key) !== n).map((key) => `two times: ${key}`),
    ...list.filter(({ skillId }) => !names.has(skillId)).map((row) => `unknown ID: ${row.skillId}`),
    ...list.filter(({ skillId, name }) => names.has(skillId) && names.get(skillId) !== name).map((row) => `wrong name: ${row.skillId}`),
    ...list.filter(({ target }) => target !== undefined && !menu.some(({ displayName }) => displayName === target)).map((row) => `unknown name: ${row.target}`),
    ...list.filter(({ reason }) => reason.trim() === "").map((row) => `no reason: ${row.skillId}`),
  ];
}

describe("the reviewed lists", () => {
  it("have one decision for each candidate of the data, and no unknown or double ID", () => {
    expect(problems(NAME_ENTRIES, candidates.names)).toEqual([]);
    expect(problems(AILMENT_USES, candidates.uses)).toEqual([]);
    expect(problems(EMPOWER_ENTRIES, candidates.empowers)).toEqual([]);
    expect(problems(GLORY_ENTRIES, candidates.glory)).toEqual([]);
  });

  it("fail the check above for a missing, a double and an unknown entry", () => {
    const [first, ...rest] = GLORY_ENTRIES;
    expect(problems(rest, candidates.glory)).toEqual([`no decision: ${first!.skillId}`]);
    expect(problems([first!, ...GLORY_ENTRIES], candidates.glory)).toEqual([`two times: ${first!.skillId}`]);
    expect(problems([...GLORY_ENTRIES, { ...first!, skillId: "Metadata/Unknown" }], candidates.glory)).toEqual(["not a candidate: Metadata/Unknown", "unknown ID: Metadata/Unknown"]);
    expect(problems(NAME_ENTRIES.slice(1), candidates.names)).toEqual([`no decision: ${keyOf(NAME_ENTRIES[0]!)}`]);
  });

  it("are sorted", () => {
    for (const list of [NAME_ENTRIES, AILMENT_USES, EMPOWER_ENTRIES, GLORY_ENTRIES] as readonly (readonly Row[])[]) {
      const keys = list.map(({ skillId, target }) => `${skillId} ${target ?? ""}`);
      expect(keys).toEqual([...keys].sort());
    }
  });

  it("say what a skill needs exactly when the decision is a link", () => {
    for (const item of AILMENT_USES) {
      expect(item.ailments.length > 0, item.name).toBe(item.decision === "uses");
      if (item.decision !== "uses") expect([item.other, item.otherWays, item.condition], item.name).toEqual([null, null, null]);
    }
    for (const item of GLORY_ENTRIES) expect(item.action !== null, item.name).toBe(item.decision === "needs Glory");
    for (const item of EMPOWER_ENTRIES) if (item.decision !== "empowers") expect([item.other, item.otherWays, item.condition], item.name).toEqual([null, null, null]);
  });

  it("use only skill types and weapon types of the data", () => {
    const types = new Set(menu.flatMap(({ grantedSkills }) => grantedSkills.flatMap(({ activeSkillTypes }) => activeSkillTypes ?? [])));
    const conditions: TypeCondition[] = [...AILMENT_USES, ...EMPOWER_ENTRIES].flatMap(({ other }) => other ?? []);
    for (const { action } of GLORY_ENTRIES) if (action?.kind === "hit") conditions.push(action.types);
    expect(conditions.flatMap(({ all = [], any = [], none = [] }) => [...all, ...any, ...none]).filter((type) => !types.has(type))).toEqual([]);
    expect(conditions.flatMap(({ weapons = [] }) => weapons).filter((weapon) => !weaponTypes.has(weapon))).toEqual([]);
  });

  it("keep at most 25 skills 'not known'", () => {
    const unknown = new Set([...DAMAGE_DECISIONS, ...AILMENT_DECISIONS, ...NAME_ENTRIES, ...AILMENT_USES, ...EMPOWER_ENTRIES, ...GLORY_ENTRIES].filter(({ decision }) => decision === "not known").map(({ name }) => name));
    expect([...unknown]).toEqual(["Detonate Minion", "His Dark Horizon"]);
  });

  it("have the facts of the named skills", () => {
    const use = (name: string) => AILMENT_USES.filter((item) => item.name === name);
    expect(use("Herald of Thunder").map(({ ailments, other }) => [ailments, other?.all])).toEqual([[["Shock"], ["Attack", "Hit"]], [["Shock"], ["Attack", "Hit"]]]);
    expect(use("Shockchain Arrow").map(({ decision, ailments }) => [decision, ailments.includes("Shock")])).toEqual([["uses", true]]);
    expect(use("Herald of Thunder").map(({ otherWays }) => otherWays)).toEqual([null, null]);
    expect(use("Shockchain Arrow")[0]!.otherWays).toContain("Electrocute");
    // Freeze is only one of the ways to Immobilise (keyword Immobilised).
    for (const name of ["Remnants of Kalguur", "Engulf in Darkness", "Blade of Night", "Duplicity", "Null Trap", "Siege Cascade"]) {
      expect(use(name).length, name).toBeGreaterThan(0);
      expect(use(name).filter(({ decision }) => decision === "uses"), name).toEqual([]);
    }
    // This text names Frozen itself, with three other ways.
    expect(use("Assassin's Mark")).toMatchObject([{ decision: "uses", ailments: ["Freeze"], otherWays: expect.stringMatching(/Electrocute.*Stun.*Pin/) }]);
    // Bleeding causes Blood Loss (keyword BloodLoss). Other damage over time does this too, so an unmet need is not a "no".
    for (const name of ["Blood Hunt", "Bloodhound's Mark", "Rending Dash", "Blood of the Arena", "Herald of Blood", "Herald of the Royal Queen"]) {
      expect(use(name).length, name).toBeGreaterThan(0);
      for (const item of use(name)) expect(item, name).toMatchObject({ decision: "uses", ailments: ["Bleeding"], condition: expect.stringContaining("Blood Loss"), otherWays: expect.stringContaining("Blood Loss") });
    }
    for (const name of ["Ferocious Roar", "Arctic Howl"]) expect(EMPOWER_ENTRIES.filter((item) => item.name === name).map(({ condition }) => condition), name).toEqual([expect.stringMatching(/changes you into a (Bear|Werewolf)/)]);
    expect(NAME_ENTRIES.filter(({ name, decision }) => name === "Lightning Rod" && decision === "names").map(({ target }) => target)).toEqual(["Lightning Arrow"]);
    expect(EMPOWER_ENTRIES.filter(({ name }) => name === "Seismic Cry").map(({ decision, other }) => [decision, other?.all])).toEqual([["empowers", ["Slam"]]]);
    expect(GLORY_ENTRIES.filter(({ name }) => name === "War Banner").map(({ decision, action }) => [decision, action?.kind])).toEqual([["needs Glory", "hit"]]);
  });
});
