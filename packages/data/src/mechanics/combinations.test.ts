import { beforeAll, describe, expect, it } from "vitest";
import { makeFilters } from "../blueprint/filters.js";
import type { SkillObject } from "../objects/schemas.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { weaponAnswer } from "../rank/weapons.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { AILMENTS, DAMAGE_TYPES, type Ailment, type AilmentFact, type DamageType, type SkillFacts, type State } from "./ailments.js";
import { combinationOf, TYPE_WORDS, type Combination, type CombinationSkill, type WeaponLookup } from "./combinations.js";
import { combinationSkills, loadAilmentFacts } from "./load.js";
import { AILMENT_USES, EMPOWER_ENTRIES, GLORY_ENTRIES, type AilmentUse, type EmpowerEntry, type GloryAction } from "./reviewed-lists.js";

type Known = { state: State; conditions?: string[]; parts?: string[] };
interface Made { parts?: Record<string, string[]>; causes?: Partial<Record<Ailment, Known>>; hits?: Partial<Record<DamageType, Known>>; names?: string[]; uses?: Partial<AilmentUse>[]; empowers?: Partial<EmpowerEntry>[]; glory?: GloryAction[] }

const fromKeys = <K extends string, V>(keys: readonly K[], value: (key: K) => V): Record<K, V> => Object.fromEntries(keys.map((key) => [key, value(key)])) as Record<K, V>;
/** A made-up skill. Its parts have the types, and all parts have the same hits. */
function made(name: string, { parts = { [name]: ["Attack", "Hit"] }, causes = {}, hits = { Physical: { state: "yes" } }, names = [], uses = [], empowers = [], glory = [] }: Made = {}): CombinationSkill {
  const fact = (ailment: Ailment): AilmentFact => {
    const { state, conditions = [], parts: from = Object.keys(parts) } = causes[ailment] ?? { state: "no" };
    return { state, basis: "damage", parts: state === "yes" ? from : [], conditions, note: null };
  };
  const facts: SkillFacts = {
    ailments: fromKeys(AILMENTS, fact),
    parts: Object.entries(parts).map(([id, types]) => ({ id, types, hits: fromKeys(DAMAGE_TYPES, (type) => ({ state: hits[type]?.state ?? "no", conditions: hits[type]?.conditions ?? [] })) })),
  };
  const row = { skillId: name, name, reason: `${name} reason.` };
  return {
    id: name, name, facts,
    names: names.map((target) => ({ ...row, target, decision: "names" })),
    uses: uses.map((item) => ({ ...row, decision: "uses", ailments: ["Shock"], other: null, condition: null, otherWays: null, ...item })),
    empowers: empowers.map((item) => ({ ...row, decision: "empowers", other: { all: ["Slam"] }, condition: null, otherWays: null, ...item })),
    glory: glory.map((action) => ({ ...row, decision: "needs Glory", action })),
  };
}
const noWeapon: WeaponLookup = () => { throw new Error("This test does not need a weapon."); };
const combine = (main: CombinationSkill, other: CombinationSkill, weapon = noWeapon): Combination => combinationOf(main, other, weapon);
const shocker = made("Bolt", { parts: { Bolt: ["Spell", "Hit"] }, causes: { Shock: { state: "yes" } }, hits: { Lightning: { state: "yes" } } });
const plain = made("Plain");
const UNKNOWN = { result: "not known" };

describe("the four link rules", () => {
  it("L1: names the other skill, in both directions", () => {
    const rod = made("Rod", { names: ["Plain"] });
    const link = { rule: "L1", reason: "Rod reason.", fact: null, conditions: [] };
    expect(combine(plain, rod)).toEqual({ result: "works well", links: [{ ...link, owner: "other" }] });
    expect(combine(rod, plain)).toEqual({ result: "works well", links: [{ ...link, owner: "main" }] });
    expect(combine(shocker, rod)).toEqual(UNKNOWN);
    expect(combine(plain, { ...rod, names: rod.names.map((entry) => ({ ...entry, decision: "no" })) })).toEqual(UNKNOWN);
  });

  it("L2: uses an ailment that the other skill can cause, in both directions", () => {
    const user = made("User", { uses: [{ condition: "You must kill it." }] });
    const link = { rule: "L2", reason: "User reason.", fact: "Bolt can cause Shock.", conditions: ["You must kill it."] };
    expect(combine(shocker, user)).toEqual({ result: "works well", links: [{ ...link, owner: "other" }] });
    expect(combine(user, shocker)).toEqual({ result: "works well", links: [{ ...link, owner: "main" }] });
    expect(combine(plain, user)).toEqual({ result: "no direct link", unmet: [{ rule: "L2", reason: "User reason.", fact: "Plain cannot cause Shock by itself." }] });
    // Only the needs of the other skill can give "no direct link".
    expect(combine(user, plain)).toEqual(UNKNOWN);
  });

  it("L3: empowers the type of the other skill, in both directions", () => {
    const cry = made("Cry", { parts: { Cry: ["Buff"] }, empowers: [{}] });
    const slam = made("Smash", { parts: { Smash: ["Attack", "Hit", "Slam"] } });
    const link = { rule: "L3", reason: "Cry reason.", fact: "Smash is a Slam.", conditions: [] };
    expect(combine(slam, cry)).toEqual({ result: "works well", links: [{ ...link, owner: "other" }] });
    expect(combine(cry, slam)).toEqual({ result: "works well", links: [{ ...link, owner: "main" }] });
    expect(combine(plain, cry)).toMatchObject({ result: "no direct link", unmet: [{ rule: "L3", fact: "Plain is not a Slam." }] });
  });

  it("L4: does the action that gives Glory, in both directions", () => {
    const banner = made("Banner", { parts: { Banner: ["Buff"] }, glory: [{ kind: "hit", types: { all: ["Attack", "Hit"] } }] });
    const link = { rule: "L4", reason: "Banner reason.", fact: "Plain is an Attack.", conditions: [] };
    expect(combine(plain, banner)).toEqual({ result: "works well", links: [{ ...link, owner: "other" }] });
    expect(combine(banner, plain)).toEqual({ result: "works well", links: [{ ...link, owner: "main" }] });
    expect(combine(shocker, banner)).toMatchObject({ result: "no direct link", unmet: [{ rule: "L4", fact: "Bolt is a Spell, not an Attack." }] });
  });

  it("gives all links in the order of the rules, and one link is sufficient", () => {
    const both = made("Both", { empowers: [{}], uses: [{}], names: ["Bolt"] });
    const result = combine(shocker, both);
    expect(result.result === "works well" && result.links.map(({ rule }) => rule)).toEqual(["L1", "L2"]);
    const twoWays = combine(made("Bolt", { causes: { Shock: { state: "yes" } }, uses: [{ ailments: ["Freeze"] }] }), made("Ice", { causes: { Freeze: { state: "yes" } }, uses: [{}] }));
    expect(twoWays.result === "works well" && twoWays.links.map(({ rule, owner }) => [rule, owner])).toEqual([["L2", "other"], ["L2", "main"]]);
  });

  it("gives each unmet need", () => {
    expect(combine(plain, made("Two", { uses: [{ ailments: ["Freeze", "Chill"] }], empowers: [{ other: { any: ["Strike", "Slam"] } }] }))).toMatchObject({
      result: "no direct link",
      unmet: [{ rule: "L2", fact: "Plain cannot cause Freeze or Chill by itself." }, { rule: "L3", fact: "Plain is not a Strike or a Slam." }],
    });
  });
});

describe("a failed condition", () => {
  const herald = made("Herald", { uses: [{ other: { all: ["Attack", "Hit"], none: ["Herald"] } }] });
  it("needs the types and the ailment on the same part", () => {
    const parts = { arrow: ["Attack", "Hit"], burst: ["Spell", "Hit"] };
    const from = (part: string) => made("Mix", { parts, causes: { Shock: { state: "yes", parts: [part] } } });
    expect(combine(from("arrow"), herald).result).toBe("works well");
    expect(combine(from("burst"), herald)).toMatchObject({ result: "no direct link", unmet: [{ fact: "The part of Mix that can cause Shock is not an Attack." }] });
    expect(combine(shocker, herald)).toMatchObject({ unmet: [{ fact: "Bolt is a Spell, not an Attack." }] });
    expect(combine(made("Other Herald", { parts: { a: ["Attack", "Hit", "Herald"] }, causes: { Shock: { state: "yes" } } }), herald)).toMatchObject({ unmet: [{ fact: "Other Herald is a Herald." }] });
  });
  it("needs all types of an empower condition on the same part", () => {
    const cry = made("Cry", { empowers: [{ other: { all: ["Attack", "Slam"] } }] });
    expect(combine(made("Mix", { parts: { a: ["Attack"], b: ["Slam"] } }), cry)).toMatchObject({ unmet: [{ fact: "No part of Mix is all of this at the same time: an Attack and a Slam." }] });
  });
  it("asks for a part that deals damage, and does not hide an unknown damage", () => {
    const fate = made("Fate", { empowers: [{ other: { all: ["Spell"], any: ["Hit", "DamageOverTime"], none: ["Buff"] } }] });
    const curse = { curse: ["Spell"], burst: ["Attack", "Hit", "Triggered"] };
    for (const type of ["Hit", "DamageOverTime"]) expect(combine(made("Bolt", { parts: { a: ["Spell", type] } }), fate)).toMatchObject({ links: [{ fact: "Bolt is a Spell that deals damage." }] });
    expect(combine(made("Curse", { parts: curse }), fate)).toMatchObject({ unmet: [{ fact: "Curse is a Spell that deals no damage itself." }] });
    expect(combine(made("Shield", { parts: { a: ["Spell", "Buff"] } }), fate)).toMatchObject({ unmet: [{ fact: "Shield is a Buff skill." }] });
    const unclear = made("Curse", { parts: curse });
    const fact: AilmentFact = { state: "not known", basis: "reviewed", parts: [], conditions: [], note: "Unclear." };
    expect(combine({ ...unclear, facts: { ...unclear.facts, ailments: { ...unclear.facts.ailments, Freeze: fact } } }, fate)).toEqual(UNKNOWN);
  });
  it("uses the known weapon need", () => {
    const mantra = made("Mantra", { empowers: [{ other: { all: ["Attack"], weapons: ["One Hand Sword", "Two Hand Sword"] } }] });
    const weapon = (one: string, two: string): WeaponLookup => (_id, type) => (type === "One Hand Sword" ? one : two) as ReturnType<WeaponLookup>;
    expect(combine(plain, mantra, weapon("unknown", "usable"))).toMatchObject({ links: [{ fact: "Plain is an Attack, and it can use a Two Hand Sword." }] });
    expect(combine(plain, mantra, weapon("not-usable", "unknown"))).toEqual(UNKNOWN);
    expect(combine(plain, mantra, weapon("not-usable", "not-usable"))).toMatchObject({ unmet: [{ fact: "Plain cannot use a One Hand Sword or a Two Hand Sword." }] });
  });
});

describe("an unknown fact", () => {
  it("gives 'not known' for a skill with no need, also when it needs only Charges", () => {
    expect(combine(plain, shocker)).toEqual(UNKNOWN);
    expect(combine(plain, made("Charges", { uses: [{ decision: "no", ailments: [] }] }))).toEqual(UNKNOWN);
  });
  it("gives 'not known' for an unknown ailment and for a Minion", () => {
    const user = made("User", { uses: [{}] });
    const banner = made("Banner", { glory: [{ kind: "hit", types: { all: ["Attack", "Hit"] } }] });
    const minion = made("Minion", { parts: { Minion: ["Spell", "CreatesMinion"] }, causes: { Shock: { state: "not known" } } });
    expect(combine(made("Unclear", { causes: { Shock: { state: "not known" } } }), user)).toEqual(UNKNOWN);
    expect(combine(minion, user)).toEqual(UNKNOWN);
    expect(combine(minion, banner)).toEqual(UNKNOWN);
    // The types of the skill that the player uses are known.
    expect(combine(minion, made("Cry", { empowers: [{}] })).result).toBe("no direct link");
    // A known "yes" of one part does not hide an unknown hit of a part with the correct types.
    const mix = made("Mix", { parts: { a: ["Spell", "Hit"], b: ["Attack", "Hit"] }, causes: { Shock: { state: "yes", parts: ["a"] } }, hits: { Lightning: { state: "not known" } } });
    expect(combine(mix, made("Herald", { uses: [{ other: { all: ["Attack"] } }] }))).toEqual(UNKNOWN);
  });
  it("gives 'not known' when one of two needs is unknown, but not when the other need is met", () => {
    const two = made("Two", { uses: [{}], empowers: [{ decision: "not known", other: null }] });
    expect(combine(plain, two)).toEqual(UNKNOWN);
    expect(combine(shocker, two).result).toBe("works well");
  });
  it("gives 'not known' for an unmet need with another way", () => {
    for (const other of [made("User", { uses: [{ otherWays: "Electrocute also gives this effect." }] }), made("Cry", { empowers: [{ otherWays: "Another way." }] })]) expect(combine(plain, other)).toEqual(UNKNOWN);
    expect(combine(shocker, made("User", { uses: [{ otherWays: "Electrocute also gives this effect." }] })).result).toBe("works well");
  });
  it("does not empower a Triggered or a Persistent part, and does not say 'no' for it", () => {
    const cry = made("Cry", { empowers: [{ other: { all: ["Attack"] } }] });
    for (const type of ["Triggered", "Persistent"]) {
      expect(combine(made("Auto", { parts: { a: ["Attack", type] } }), cry)).toEqual(UNKNOWN);
      expect(combine(made("Auto", { parts: { a: ["Attack", type], b: ["Attack"] } }), cry).result).toBe("works well");
      expect(combine(made("Auto", { parts: { a: ["Spell", type] } }), cry).result).toBe("no direct link");
    }
  });
  it("gives 'not known' for a source of Glory with no rule, and for a hit with no damage", () => {
    expect(combine(plain, made("Hammer", { glory: [{ kind: "other", text: "Heavy Stun" }] }))).toEqual(UNKNOWN);
    expect(combine(made("Shot", { hits: {} }), made("Banner", { glory: [{ kind: "hit", types: { all: ["Attack"] } }] }))).toEqual(UNKNOWN);
  });
});

describe("the conditions and the texts of a link", () => {
  const gas = made("Gas", { causes: { Ignite: { state: "yes", conditions: ["A Detonator Skill must make the gas explode."] }, Poison: { state: "yes" } }, hits: { Fire: { state: "yes", conditions: ["A Detonator Skill must make the gas explode."] } } });
  it("has the condition of the fact", () => {
    expect(combine(gas, made("User", { uses: [{ ailments: ["Ignite"], condition: "You must kill it." }] }))).toMatchObject({ links: [{ conditions: ["You must kill it.", "A Detonator Skill must make the gas explode."] }] });
    expect(combine(gas, made("User", { uses: [{ ailments: ["Ignite", "Poison"] }] }))).toMatchObject({ links: [{ fact: "Gas can cause Poison.", conditions: [] }] });
    expect(combine(gas, made("Glory", { glory: [{ kind: "damage", damage: ["Lightning", "Fire"], overTime: false }] }))).toMatchObject({ links: [{ rule: "L4", fact: "Gas can hit with Fire damage.", conditions: ["A Detonator Skill must make the gas explode."] }] });
  });
  it("shows one need of L2 and L4 one time", () => {
    const cry = made("Cry", { uses: [{}], glory: [{ kind: "ailment", ailments: ["Shock"] }] });
    expect(combine(shocker, cry)).toMatchObject({ links: [{ rule: "L2" }] });
    expect(combine(plain, cry)).toMatchObject({ unmet: [{ rule: "L2" }] });
    const other = made("Cry", { uses: [{}], glory: [{ kind: "ailment", ailments: ["Freeze"] }] });
    expect(combine(plain, other)).toMatchObject({ unmet: [{ rule: "L2" }, { rule: "L4" }] });
  });
  it("counts Poison as Chaos damage over time, and does not say 'no' for a Chaos part", () => {
    const archon = made("Archon", { glory: [{ kind: "damage", damage: ["Chaos"], overTime: true }] });
    expect(combine(made("Venom", { causes: { Poison: { state: "yes" } } }), archon)).toMatchObject({ links: [{ fact: "Venom can cause Poison, which is Chaos damage over time." }] });
    expect(combine(made("Cloud", { parts: { a: ["Spell", "Chaos"] }, hits: {} }), archon)).toEqual(UNKNOWN);
    expect(combine(plain, archon)).toMatchObject({ unmet: [{ fact: "Plain does not deal Chaos damage by itself." }] });
  });
});

describe("the skills of the menus", () => {
  let menu: SkillObject[];
  let all: ReadonlyMap<string, CombinationSkill>;
  let weapon: WeaponLookup;
  beforeAll(() => {
    const { objects, rules, offered } = loadToolData({ allowUnverified: true });
    menu = objects.skills.filter((skill) => offered.refusal(skill) === null);
    all = combinationSkills(menu, loadAilmentFacts(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }), menu));
    const { weaponData } = makeFilters(objects, rules);
    const byId = new Map(menu.map((skill) => [skill.id, skill]));
    weapon = (id, type) => weaponAnswer(byId.get(id)!, type, weaponData).state;
  }, 60_000);
  const named = (name: string): CombinationSkill[] => menu.filter(({ displayName }) => displayName === name).map(({ id }) => all.get(id)!);
  /** One result for each record with the name. */
  const results = (main: string, other: string): Combination[] => named(main).flatMap((a) => named(other).map((b) => combinationOf(a, b, weapon)));

  it("Lightning Arrow works well with Herald of Thunder, Lightning Rod, Shockchain Arrow and War Banner", () => {
    const thunder = results("Lightning Arrow", "Herald of Thunder");
    expect(thunder.length).toBe(2);
    for (const result of thunder) expect(result).toMatchObject({ result: "works well", links: [{ rule: "L2", owner: "other", fact: "Lightning Arrow can cause Shock.", conditions: ["An attack hit that is not from a Herald must kill a Shocked enemy."] }] });
    expect(results("Lightning Arrow", "Lightning Rod")).toMatchObject([{ result: "works well", links: [{ rule: "L1", owner: "other" }] }]);
    expect(results("Lightning Arrow", "Shockchain Arrow")).toMatchObject([{ result: "works well", links: [{ rule: "L2", owner: "other", fact: "Lightning Arrow can cause Shock." }] }]);
    expect(results("Lightning Arrow", "War Banner")).toMatchObject([{ result: "works well", links: [{ rule: "L4", owner: "other", fact: "Lightning Arrow is an Attack." }] }]);
  });
  it("Lightning Arrow has no direct link with Seismic Cry", () => {
    expect(results("Lightning Arrow", "Seismic Cry")).toMatchObject([{ result: "no direct link", unmet: [{ rule: "L3", fact: "Lightning Arrow is not a Slam." }] }]);
  });
  it("Spark has no direct link with Herald of Thunder and War Banner, because it is a Spell", () => {
    for (const [other, count] of [["Herald of Thunder", 4], ["War Banner", 2]] as const) {
      const found = results("Spark", other);
      expect(found.length).toBe(count);
      // The other Spark record starts when you kill a Shocked enemy. That is a need of the main skill, so it gives no link here.
      for (const result of found) expect(result).toMatchObject({ result: "no direct link", unmet: [{ fact: "Spark is a Spell, not an Attack." }] });
    }
  });
  it("Combat Frenzy is not known for a skill that cannot Freeze, because Electrocute and Pin also give the effect", () => {
    expect(results("Lightning Arrow", "Combat Frenzy")).toEqual([UNKNOWN]);
  });
  it("a Spell that deals no damage has no direct link with Align Fate and Mana Tempest", () => {
    for (const other of ["Align Fate", "Mana Tempest", "Mana Battery"]) {
      for (const main of ["Despair", "Repulsion"]) expect(results(main, other), main).toMatchObject([{ result: "no direct link", unmet: [{ fact: `${main} is a Spell that deals no damage itself.` }] }]);
      expect(results("Arc", other)).toMatchObject([{ result: "works well", links: [{ rule: "L3", fact: "Arc is a Spell that deals damage." }] }]);
    }
  });
  it("Emergency Reload works well with each skill that fires Crossbow Ammunition, and not with Summon Companion", () => {
    const loads = (skill: SkillObject): boolean => skill.grantedSkills.some(({ activeSkillTypes }) => activeSkillTypes?.includes("CrossbowAmmoSkill"));
    const works = new Set(menu.filter(loads).map(({ displayName }) => displayName).filter((name) => results(name, "Emergency Reload").every(({ result }) => result === "works well")));
    expect(menu.filter(loads).map(({ displayName }) => displayName).filter((name) => !works.has(name))).toEqual(["Summon Companion"]);
    expect(works.size).toBeGreaterThan(10);
  });
  it("Arctic Howl can Freeze only an enemy that another skill brings to Primed for Freeze", () => {
    expect(results("Arctic Howl", "Cast on Freeze")).toMatchObject([{ result: "works well", links: [{ conditions: ["A hit must inflict the ailment.", expect.stringContaining("Primed for Freeze")] }] }]);
    expect(results("Ice Nova", "Arctic Howl")).toMatchObject([{ links: [{ rule: "L2", conditions: ["The skill changes you into a Werewolf."] }] }]);
  });
  it("a skill that needs only Charges is not known", () => {
    expect(named("Falling Thunder").length).toBeGreaterThan(0);
    for (const result of results("Lightning Arrow", "Falling Thunder")) expect(result).toEqual(UNKNOWN);
  });

  it("has words for each type and weapon type that a list uses", () => {
    const conditions = [...AILMENT_USES, ...EMPOWER_ENTRIES].flatMap(({ other }) => other ?? []);
    for (const { action } of GLORY_ENTRIES) if (action?.kind === "hit") conditions.push(action.types);
    expect(conditions.flatMap((item) => Object.values(item).flat()).filter((type: string) => TYPE_WORDS[type] === undefined)).toEqual([]);
  });

  it("gives 'no direct link' only when each need of the other skill has a reason", () => {
    const main = named("Lightning Arrow")[0]!;
    const seen = new Set<string>();
    for (const other of all.values()) {
      if (other === main) continue;
      const result = combinationOf(main, other, weapon);
      seen.add(result.result);
      if (result.result === "works well") expect(result.links.length, other.name).toBeGreaterThan(0);
      if (result.result !== "no direct link") continue;
      expect(result.unmet.every(({ reason, fact }) => reason !== "" && fact.startsWith("Lightning Arrow ")), other.name).toBe(true);
      expect([...other.uses, ...other.empowers].filter(({ otherWays }) => otherWays !== null), other.name).toEqual([]);
    }
    expect(seen.size).toBe(3);
  });
});
