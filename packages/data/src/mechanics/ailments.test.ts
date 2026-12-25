import { beforeAll, describe, expect, it } from "vitest";
import type { SkillObject } from "../objects/schemas.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { AILMENT_DECISIONS, DAMAGE_DECISIONS } from "./ailment-decisions.js";
import {
  AILMENTS, DAMAGE_TYPES, ailmentFacts, skillInput,
  type Ailment, type DamageChange, type DamageType, type RawSkillEntries, type RawSkillEntry, type ReviewedCauses, type SkillChange, type SkillFacts, type SkillInput,
} from "./ailments.js";
import { causeEvidence } from "./candidates.js";
import { loadAilmentFacts, readSkillEntries } from "./load.js";

const NOTHING_REVIEWED: ReviewedCauses = { damage: [], ailments: [] };
const TO_COLD = "active_skill_base_physical_damage_%_to_convert_to_cold";
const TO_LIGHTNING = "active_skill_base_physical_damage_%_to_convert_to_lightning";
const LIGHTNING = "spell_minimum_base_lightning_damage";

/** One stat set. An attack gets its Physical weapon damage from the damage multiplier. */
const statSet = (stats: Record<string, number>, multiplier?: number) => ({
  static: { stats: Object.entries(stats).map(([id, value]) => ({ id, value })) },
  per_level: { "1": multiplier === undefined ? {} : { damage_multiplier: multiplier } },
});
const part = (id: string, types: string[], ...sets: ReturnType<typeof statSet>[]): { id: string; entry: RawSkillEntry } => ({ id, entry: { active_skill: { types }, stat_sets: sets } });
const made = (...parts: { id: string; entry: RawSkillEntry }[]): SkillInput => ({ id: "made-up", parts });
const states = ({ ailments }: SkillFacts): Partial<Record<Ailment, string>> => Object.fromEntries(AILMENTS.filter((a) => ailments[a].state !== "no").map((a) => [a, ailments[a].state]));
/** The damage types that the first part deals. */
const hits = ({ parts }: SkillFacts): string[] => DAMAGE_TYPES.filter((type) => parts[0]!.hits[type].state === "yes");
const facts = (skill: SkillInput, changes: SkillChange[] = [], reviewed = NOTHING_REVIEWED): SkillFacts => ailmentFacts(skill, changes, reviewed);
const change = (over: Partial<DamageChange>): DamageChange => ({ from: "Lightning", to: "Cold", percent: 100, kind: "convert", step: "other", condition: null, ...over });

const bolt = made(part("bolt", ["Spell", "Hit", "Lightning"], statSet({ [LIGHTNING]: 5 })));

describe("the ailment rule", () => {
  it("needs the damage type and a number for the damage", () => {
    expect(states(facts(bolt))).toEqual({ Shock: "yes" });
    expect(facts(bolt).ailments.Shock).toMatchObject({ basis: "damage", parts: ["bolt"], conditions: [] });
    const arrow = made(part("arrow", ["Attack", "Hit", "Cold"], statSet({ [TO_COLD]: 40 }, 100)));
    expect(states(facts(arrow))).toEqual({ Freeze: "yes", Chill: "yes" });
    expect(hits(facts(arrow))).toEqual(["Physical", "Cold"]);
  });

  it("gives 'not known' for a type without a number and for a number without a type", () => {
    const noNumber = made(part("a", ["Attack", "Hit", "Lightning"], statSet({}, 100)));
    const noType = made(part("a", ["Spell", "Hit"], statSet({ [LIGHTNING]: 5 })));
    const unread = made(part("a", ["Attack", "Hit"], statSet({ "twister_gain_%_fire_damage": 50 }, 100)));
    for (const skill of [noNumber, noType]) {
      expect(states(facts(skill))).toEqual({ Shock: "not known" });
      expect(facts(skill).ailments.Shock.basis).toBe("no decision");
    }
    expect(states(facts(unread))).toEqual({ Ignite: "not known" });
  });

  it("uses a reviewed decision for an unclear case", () => {
    const skill = made(part("a", ["Attack", "Hit", "Lightning"], statSet({}, 100)));
    const decide = (decision: "yes" | "no" | "not known"): ReviewedCauses => ({ damage: [{ skillId: "made-up", name: "A", damage: ["Lightning"], decision, condition: null, reason: "Test." }], ailments: [] });
    expect(states(facts(skill, [], decide("yes")))).toEqual({ Shock: "yes" });
    expect(facts(skill, [], decide("no")).ailments.Shock).toMatchObject({ state: "no", note: "Test." });
    expect(facts(skill, [], decide("not known")).ailments.Shock).toMatchObject({ state: "not known", basis: "reviewed", note: "Test." });
  });

  it("names the condition of a reviewed decision, also after a damage change", () => {
    const condition = "A Detonator Skill must make the gas explode.";
    const gas = made(part("a", ["Attack", "Hit", "Fire"], statSet({ spell_minimum_base_fire_damage: 5 })));
    const reviewed: ReviewedCauses = {
      damage: [{ skillId: "made-up", name: "A", damage: ["Fire"], decision: "yes", condition, reason: "Test." }],
      ailments: [{ skillId: "made-up", name: "A", ailments: ["Bleeding"], decision: "yes", condition: "Only your Attack Hits inflict it.", reason: "Test." }],
    };
    expect(states(facts(gas, [], reviewed))).toEqual({ Ignite: "yes", Bleeding: "yes" });
    expect(facts(gas, [], reviewed).ailments.Ignite.conditions).toEqual([condition]);
    expect(facts(gas, [], reviewed).ailments.Bleeding.conditions).toEqual(["Only your Attack Hits inflict it."]);
    expect(facts(gas, [], reviewed).parts[0]!.hits.Fire).toEqual({ state: "yes", conditions: [condition] });
    const cold = facts(gas, [change({ from: "Fire", condition: "You have an Infusion." })], reviewed).ailments;
    expect(cold.Freeze.conditions).toEqual(["You have an Infusion.", condition]);
    expect(cold.Ignite.conditions).toEqual([condition]);
  });

  it("does not count a part with no hit or with no damage", () => {
    const stats = { [LIGHTNING]: 5 };
    for (const skill of [
      made(part("a", ["Spell", "Lightning"], statSet(stats))),
      made(part("a", ["Spell", "Hit", "Lightning"], statSet({ ...stats, base_deal_no_damage: 1 }))),
      made(part("a", ["Spell", "Hit", "Lightning"], statSet({ ...stats, display_statset_no_hit_damage: 1 }))),
    ]) expect(states(facts(skill))).toEqual({});
  });

  it("stops an ailment only for the part with the stat", () => {
    const stopped = part("stopped", ["Spell", "Hit", "Lightning"], statSet({ [LIGHTNING]: 5, never_shock: 1 }));
    expect(facts(made(stopped)).ailments.Shock).toMatchObject({ state: "no", basis: "stopped" });
    expect(facts(made(stopped, bolt.parts[0]!)).ailments.Shock).toMatchObject({ state: "yes", parts: ["bolt"] });
    const cold = (stats: Record<string, number>): SkillInput => made(part("a", ["Attack", "Hit", "Cold"], statSet({ [TO_COLD]: 100, ...stats }, 100)));
    expect(states(facts(cold({ never_freeze: 1 })))).toEqual({ Chill: "yes" });
    expect(states(facts(cold({ "active_skill_hit_damage_freeze_multiplier_+%_final": -100 })))).toEqual({ Chill: "yes" });
    expect(states(facts(cold({ "active_skill_hit_damage_freeze_multiplier_+%_final": -50 })))).toEqual({ Freeze: "yes", Chill: "yes" });
    expect(states(facts(cold({ never_freeze_or_chill: 1 })))).toEqual({});
  });

  it("needs an own chance for Poison and Bleeding", () => {
    const attack = (stats: Record<string, number>): SkillInput => made(part("a", ["Attack", "Hit", "Physical", "Chaos"], statSet({ spell_minimum_base_chaos_damage: 5, ...stats }, 100)));
    expect(states(facts(attack({})))).toEqual({});
    expect(states(facts(attack({ "base_chance_to_poison_on_hit_%": 20 })))).toEqual({ Poison: "yes" });
    expect(states(facts(attack({ "base_chance_to_inflict_bleeding_%": 20 })))).toEqual({ Bleeding: "yes" });
    expect(states(facts(attack({ "base_chance_to_poison_on_hit_%": 20, cannot_poison: 1 })))).toEqual({});
  });

  it("does not know what a Minion causes, but knows what the skill itself causes", () => {
    const minion = part("minion", ["CreatesMinion", "Lightning"], statSet({}));
    expect(facts(made(minion)).ailments.Shock).toMatchObject({ state: "not known", basis: "minion" });
    expect(facts(made(minion, bolt.parts[0]!)).ailments.Shock.state).toBe("yes");
  });
});

describe("damage changes of other sources", () => {
  it("removes the ailment of the old type and adds the new one for 100%", () => {
    expect(states(facts(bolt, [change({})]))).toEqual({ Freeze: "yes", Chill: "yes" });
    expect(hits(facts(bolt, [change({})]))).toEqual(["Cold"]);
  });

  it("keeps the first type for less than 100% and for damage gained as extra", () => {
    const both = { Shock: "yes", Freeze: "yes", Chill: "yes" };
    expect(states(facts(bolt, [change({ percent: 60 })]))).toEqual(both);
    expect(states(facts(bolt, [change({ kind: "gain as extra" })]))).toEqual(both);
    expect(states(facts(bolt, [change({ percent: 60 }), change({ percent: 40, to: "Fire" })]))).toEqual({ Ignite: "yes", Freeze: "yes", Chill: "yes" });
    expect(states(facts(bolt, [change({ percent: 0 })]))).toEqual({ Shock: "yes" });
  });

  it("does the changes of the skill first", () => {
    const arrow = made(part("arrow", ["Attack", "Hit", "Lightning"], statSet({ [TO_LIGHTNING]: 100 }, 100)));
    expect(states(facts(arrow, [change({})]))).toEqual({ Freeze: "yes", Chill: "yes" });
    // No Physical damage is left for the second step. In one step, two changes do not make a chain.
    expect(states(facts(arrow, [change({ from: "Physical", to: "Fire" })]))).toEqual({ Shock: "yes" });
    expect(states(facts(arrow, [change({}), change({ from: "Cold", to: "Fire" })]))).toEqual({ Freeze: "yes", Chill: "yes" });
  });

  it("applies an additional change in the step of the skill", () => {
    const strike = made(part("strike", ["Attack", "Hit"], statSet({}, 100)));
    expect(states(facts(strike, [change({ from: "Physical", to: "Fire", step: "skill" })]))).toEqual({ Ignite: "yes" });
    expect(states(facts(strike, [change({ from: "Physical", to: "Fire", step: "skill" }), change({ from: "Fire" })]))).toEqual({ Freeze: "yes", Chill: "yes" });
  });

  it("names the condition of a change", () => {
    const result = facts(bolt, [change({ condition: "You have an Infusion." })]);
    expect(result.ailments.Shock).toMatchObject({ state: "yes", conditions: [] });
    expect(result.ailments.Freeze).toMatchObject({ state: "yes", conditions: ["You have an Infusion."] });
    expect(result.parts[0]!.hits).toMatchObject({ Lightning: { state: "yes", conditions: [] }, Cold: { state: "yes", conditions: ["You have an Infusion."] }, Fire: { state: "no" } });
  });

  it("keeps an unknown damage unknown and obeys a stop stat", () => {
    const unclear = made(part("a", ["Attack", "Hit", "Lightning"], statSet({}, 100)));
    expect(states(facts(unclear, [change({})]))).toEqual({ Freeze: "not known", Chill: "not known" });
    const stopped = made(part("a", ["Spell", "Hit", "Lightning"], statSet({ [LIGHTNING]: 5, never_freeze: 1 })));
    expect(states(facts(stopped, [change({})]))).toEqual({ Chill: "yes" });
  });
});

const POISON = "base_chance_to_poison_on_hit_%";
const BLEED = "base_chance_to_inflict_bleeding_%";
const weapon = (stats: Record<string, number> = {}, types: string[] = []): SkillInput => made(part("a", ["Attack", "Hit", ...types], statSet(stats, 100)));
const chance = (ailment: "Poison" | "Bleeding", condition: string | null = null): SkillChange => ({ kind: "chance", ailment, condition });
const toLightning = (percent: number): DamageChange => change({ from: "Physical", to: "Lightning", percent });

describe("the damage type for Poison and Bleeding (C36)", () => {
  it("causes nothing when all the damage is converted to Lightning", () => {
    // The conversion comes from another source, or from the skill itself.
    expect(states(facts(weapon({ [POISON]: 20, [BLEED]: 20 }), [toLightning(100)]))).toEqual({ Shock: "yes" });
    expect(states(facts(weapon({ [POISON]: 20, [BLEED]: 20, [TO_LIGHTNING]: 100 }, ["Lightning"])))).toEqual({ Shock: "yes" });
    // The chance comes from a support.
    expect(states(facts(weapon({ [TO_LIGHTNING]: 100 }, ["Lightning"]), [chance("Poison"), chance("Bleeding")]))).toEqual({ Shock: "yes" });
  });

  it("keeps both when a part of the damage stays Physical", () => {
    const all = { Shock: "yes", Poison: "yes", Bleeding: "yes" };
    expect(states(facts(weapon({ [POISON]: 20, [BLEED]: 20 }), [toLightning(99)]))).toEqual(all);
    expect(states(facts(weapon({ [POISON]: 20, [BLEED]: 20, [TO_LIGHTNING]: 60 }, ["Lightning"])))).toEqual(all);
    expect(states(facts(weapon({ [TO_LIGHTNING]: 60 }, ["Lightning"]), [chance("Poison"), chance("Bleeding")]))).toEqual(all);
  });

  it("lets Chaos damage cause Poison but not Bleeding", () => {
    const toChaos = change({ from: "Physical", to: "Chaos" });
    expect(states(facts(weapon({ [POISON]: 20, [BLEED]: 20 }), [toChaos]))).toEqual({ Poison: "yes" });
    expect(states(facts(bolt, [chance("Poison"), change({ to: "Chaos", kind: "gain as extra", percent: 10 })]))).toEqual({ Shock: "yes", Poison: "yes" });
  });

  it("reads the stat that lets Cold damage cause Bleeding", () => {
    const stats = { [BLEED]: 20, [TO_COLD]: 100 };
    expect(states(facts(weapon(stats, ["Cold"])))).toEqual({ Freeze: "yes", Chill: "yes" });
    expect(states(facts(weapon({ ...stats, cold_damage_can_inflict_bleeding: 1 }, ["Cold"])))).toEqual({ Freeze: "yes", Chill: "yes", Bleeding: "yes" });
  });

  it("gives 'not known' when the damage type is not clear", () => {
    const unclear = made(part("a", ["Spell", "Hit", "Chaos"], statSet({ [LIGHTNING]: 5 })), part("b", ["Spell", "Hit", "Chaos"], statSet({})));
    expect(facts(unclear, [chance("Poison")]).ailments.Poison.state).toBe("not known");
    // No type and no number of these hits is Physical.
    expect(facts(unclear, [chance("Bleeding")]).ailments.Bleeding.state).toBe("no");
    for (const types of [["Physical"], ["Physical", "Chaos"], []]) {
      const noNumber = made(part("a", ["Spell", "Hit", ...types], statSet({})));
      expect(facts(noNumber, [chance("Bleeding")]).ailments.Bleeding.state, types.join()).toBe("not known");
    }
  });
});

describe("the other changes of supports", () => {
  const always = { condition: null };
  const remove = (damage: DamageType): SkillChange => ({ kind: "remove damage", damage, ...always });
  const stop = (ailment: Ailment): SkillChange => ({ kind: "stop", ailment, ...always });

  it("adds damage before the conversion of the skill", () => {
    expect(states(facts(weapon(), [{ kind: "added damage", to: "Fire", ...always }]))).toEqual({ Ignite: "yes" });
    const converts = weapon({ "active_skill_base_all_damage_%_to_convert_to_cold": 100 }, ["Cold"]);
    expect(states(facts(converts, [{ kind: "added damage", to: "Fire", ...always }]))).toEqual({ Freeze: "yes", Chill: "yes" });
  });

  it("removes damage after all gains", () => {
    expect(states(facts(bolt, [change({ kind: "gain as extra" }), remove("Cold")]))).toEqual({ Shock: "yes" });
    // The gain from the removed type stays.
    expect(states(facts(bolt, [change({ kind: "gain as extra" }), remove("Lightning")]))).toEqual({ Freeze: "yes", Chill: "yes" });
    expect(states(facts(weapon({ [POISON]: 20 }), [remove("Physical")]))).toEqual({});
  });

  it("stops an ailment also when another support gives it", () => {
    const stopped = facts(bolt, [change({ kind: "gain as extra" }), stop("Freeze")]);
    expect(states(stopped)).toEqual({ Shock: "yes", Chill: "yes" });
    expect(stopped.ailments.Freeze.basis).toBe("stopped");
    expect(states(facts(weapon(), [{ kind: "cause", ailment: "Chill", note: "Ground.", ...always }, stop("Chill")]))).toEqual({});
  });

  it("changes only the parts that the support supports", () => {
    const two = made(part("a", ["Spell", "Hit", "Lightning"], statSet({ [LIGHTNING]: 5 })), part("b", ["Spell", "Hit", "Lightning"], statSet({ [LIGHTNING]: 5 })));
    const cold = facts(two, [change({ parts: ["b"] })]);
    expect(states(cold)).toEqual({ Shock: "yes", Freeze: "yes", Chill: "yes" });
    expect([cold.ailments.Shock.parts, cold.ailments.Freeze.parts]).toEqual([["a"], ["b"]]);
    expect(facts(two, [{ ...stop("Shock"), parts: ["b"] }]).ailments.Shock).toMatchObject({ state: "yes", parts: ["a"] });
    expect(facts(two, [{ ...remove("Lightning"), parts: ["a"] }]).ailments.Shock.parts).toEqual(["b"]);
    expect(states(facts(two, [change({ parts: [] })]))).toEqual({ Shock: "yes" });
  });

  it("lets another type cause an ailment, swaps the chances, and makes each gain Cold", () => {
    expect(states(facts(weapon(), [{ kind: "also causes", damage: "Physical", ailment: "Freeze", ...always }]))).toEqual({ Freeze: "yes" });
    expect(states(facts(weapon({ [BLEED]: 20 }), [{ kind: "swap chances", ...always }]))).toEqual({ Poison: "yes" });
    expect(states(facts(weapon({ [POISON]: 20 }), [{ kind: "swap chances", ...always }]))).toEqual({ Bleeding: "yes" });
    // A chance on the target does not move. The base chance of the skill still moves.
    const onTarget: SkillChange = { kind: "chance", ailment: "Bleeding", onTarget: true, ...always };
    expect(states(facts(weapon(), [onTarget]))).toEqual({ Bleeding: "yes" });
    expect(states(facts(weapon(), [onTarget, { kind: "swap chances", ...always }]))).toEqual({ Bleeding: "yes" });
    expect(states(facts(weapon({ [BLEED]: 20 }), [onTarget, { kind: "swap chances", ...always }]))).toEqual({ Poison: "yes", Bleeding: "yes" });
    const toCold: SkillChange = { kind: "gains become Cold", ...always };
    expect(states(facts(weapon(), [change({ from: "Physical", to: "Fire", kind: "gain as extra" }), toCold]))).toEqual({ Freeze: "yes", Chill: "yes" });
    // A conversion is not a gain.
    expect(states(facts(weapon(), [change({ from: "Physical", to: "Fire" }), toCold]))).toEqual({ Ignite: "yes" });
  });

  it("names the condition, and a condition can also remove an ailment", () => {
    const condition = "You have a Charge.";
    expect(facts(weapon(), [chance("Poison", condition)]).ailments.Poison).toMatchObject({ state: "yes", basis: "chance", conditions: [condition] });
    expect(facts(bolt, [{ kind: "stop", ailment: "Shock", condition }]).ailments.Shock).toMatchObject({ state: "yes", conditions: [] });
  });

  it("makes an ailment of the Minions uncertain for a stop or removed damage, and does not change the hits of the skill", () => {
    const skill = made(part("a", ["Spell", "Hit", "Fire", "CreatesMinion"], statSet({ spell_minimum_base_fire_damage: 5 })), part("m", ["CreatesMinion"], statSet({})));
    const minion = made(part("m", ["CreatesMinion"], statSet({})));
    const minions = { ...always, minionsOnly: true as const };
    const ignites: SkillChange = { kind: "cause", ailment: "Ignite", note: "The Minions Ignite.", ...minions };
    expect(facts(minion, [ignites]).ailments.Ignite).toMatchObject({ state: "yes", basis: "reviewed", parts: ["m"] });
    // The change reaches the part directly, or only through its Minions.
    for (const over of [always, minions]) {
      expect(facts(minion, [ignites, { kind: "stop", ailment: "Ignite", ...over }]).ailments.Ignite.state).toBe("not known");
      expect(facts(minion, [ignites, { kind: "remove damage", damage: "Fire", ...over }]).ailments.Ignite.state).toBe("not known");
      expect(facts(minion, [ignites, { kind: "stop", ailment: "Shock", ...over }, { kind: "remove damage", damage: "Cold", ...over }]).ailments.Ignite.state).toBe("yes");
    }
    const own = facts(skill, [{ kind: "stop", ailment: "Ignite", ...minions }, { kind: "remove damage", damage: "Fire", ...minions }]);
    expect(own.ailments.Ignite).toMatchObject({ state: "yes", basis: "damage", parts: ["a"] });
    expect(own.parts[0]!.hits.Fire.state).toBe("yes");
  });

  it("obeys a stop stat of the skill also for an ailment that its hits do not cause", () => {
    const chills: SkillChange = { kind: "cause", ailment: "Chill", note: "Ground.", ...always };
    expect(states(facts(weapon(), [chills]))).toEqual({ Chill: "yes" });
    expect(facts(weapon({ never_freeze_or_chill: 1 }), [chills]).ailments.Chill.state).toBe("no");
  });

  it("does not let a support win over a reviewed text that stops the own hits", () => {
    const decide = (over: object): ReviewedCauses => ({ damage: [], ailments: [{ skillId: "made-up", name: "A", ailments: ["Poison"], decision: "no", condition: null, reason: "Test.", ...over }] });
    expect(facts(weapon(), [chance("Poison")], decide({})).ailments.Poison.state).toBe("yes");
    expect(facts(weapon(), [chance("Poison")], decide({ stopsOwnHits: true })).ailments.Poison).toMatchObject({ state: "no", basis: "reviewed", note: "Test." });
    expect(facts(weapon(), [chance("Bleeding")], decide({ stopsOwnHits: true })).ailments.Bleeding.state).toBe("yes");
  });

  it("does not keep a reviewed 'yes' that the change can remove", () => {
    const reviewed: ReviewedCauses = { damage: [], ailments: [{ skillId: "made-up", name: "A", ailments: ["Ignite"], decision: "yes", condition: null, reason: "Test." }] };
    const two = made(part("a", ["Spell"], statSet({})), part("b", ["Spell"], statSet({})));
    expect(states(facts(two, [], reviewed))).toEqual({ Ignite: "yes" });
    expect(facts(two, [stop("Ignite")], reviewed).ailments.Ignite).toMatchObject({ state: "no", basis: "stopped" });
    expect(facts(two, [{ ...stop("Ignite"), parts: ["a"] }], reviewed).ailments.Ignite.state).toBe("not known");
    expect(facts(two, [remove("Fire")], reviewed).ailments.Ignite.state).toBe("not known");
    expect(facts(two, [remove("Cold")], reviewed).ailments.Ignite.state).toBe("yes");
  });
});

describe("the skills of the menus", () => {
  let menu: SkillObject[];
  let entries: RawSkillEntries;
  let all: ReadonlyMap<string, SkillFacts>;
  beforeAll(() => {
    const { objects, offered } = loadToolData({ allowUnverified: true });
    menu = objects.skills.filter((skill) => offered.refusal(skill) === null);
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    entries = readSkillEntries(set);
    all = loadAilmentFacts(set, menu);
  }, 60_000);
  const named = (name: string): SkillFacts[] => menu.filter(({ displayName }) => displayName === name).map(({ id }) => all.get(id)!);

  it("finds only Shock for Lightning Arrow", () => {
    expect(named("Lightning Arrow").map(states)).toEqual([{ Shock: "yes" }]);
  });
  it("finds no Shock for Herald of Thunder and Shockchain Arrow", () => {
    expect(named("Herald of Thunder").map(({ ailments }) => [ailments.Shock.state, ailments.Shock.basis])).toEqual([["no", "stopped"], ["no", "stopped"]]);
    expect(named("Shockchain Arrow").map(({ ailments }) => [ailments.Shock.state, ailments.Shock.basis])).toEqual([["no", "stopped"]]);
  });
  it("finds only Shock for both Spark records", () => {
    expect(named("Spark").map(states)).toEqual([{ Shock: "yes" }, { Shock: "yes" }]);
  });
  it("finds a skill with one stopped part and one part that can Shock", () => {
    const [slash] = named("Charged Slash");
    expect(entries["ChargedSlashPlayer"]!.stat_sets!.some((item) => item.static!.stats!.some((stat) => stat?.id === "never_shock"))).toBe(true);
    expect(slash!.ailments.Shock.state).toBe("yes");
  });

  it("does not know who deals the hit of Detonate Minion", () => {
    expect(named("Detonate Minion").map(({ ailments }) => [ailments.Ignite.state, ailments.Ignite.basis])).toEqual([["not known", "reviewed"]]);
  });
  it("names the Detonator condition for each gas skill, and the limit of Blood Sacrifice", () => {
    const withCondition = menu.flatMap(({ id, displayName }) => (all.get(id)!.ailments.Ignite.conditions.length > 0 ? [displayName] : []));
    expect([...withCondition].sort()).toEqual(["Decompose", "Decompose", "Gas Arrow", "Gas Grenade", "Poison Trap", "Release Toxins"]);
    expect(named("Gas Arrow")[0]!.ailments.Ignite.conditions).toEqual(["A Detonator Skill must make the gas explode."]);
    expect(named("Blood Sacrifice")[0]!.ailments.Bleeding.conditions).toEqual(["Only your Attack Hits inflict it."]);
  });

  it("removes Shock from Lightning Arrow and adds Freeze for a conversion of another source", () => {
    const arrow = menu.find(({ displayName }) => displayName === "Lightning Arrow")!;
    expect(states(ailmentFacts(skillInput(arrow, entries), [change({})]))).toEqual({ Freeze: "yes", Chill: "yes" });
  });

  it("has three skills with a Poison or Bleeding chance, but with no damage of the necessary type in the data", () => {
    // The C36 rule does not change their result: the data for their damage is not complete.
    const NEEDS = { Poison: ["Physical", "Chaos"], Bleeding: ["Physical"] } as const;
    const found = menu.flatMap(({ id, displayName }) => (["Poison", "Bleeding"] as const)
      .filter((ailment) => {
        const { state, basis, parts } = all.get(id)!.ailments[ailment];
        return state === "yes" && basis === "chance" && !all.get(id)!.parts.some((item) => parts.includes(item.id) && NEEDS[ailment].some((type) => item.hits[type].state === "yes"));
      })
      .map((ailment) => `${displayName} ${ailment}`));
    expect(found.sort()).toEqual(["Arohongui's Bloodmoon Bleeding", "Plague Bearer Poison", "Serpent Bearer Poison"]);
  });

  it("has the field stopsOwnHits only for a reviewed 'no'", () => {
    const found = AILMENT_DECISIONS.filter(({ stopsOwnHits }) => stopsOwnHits === true);
    expect(found.map(({ name, ailments, decision }) => [name, ailments, decision])).toEqual([["Cobra Lash", ["Poison"], "no"]]);
  });

  it("has a decision for each case that the rule cannot decide", () => {
    const open = menu.flatMap(({ id, displayName }) => AILMENTS.filter((ailment) => all.get(id)!.ailments[ailment].basis === "no decision").map((ailment) => `${displayName} ${ailment}`));
    expect(open).toEqual([]);
    const missing = menu.flatMap((skill) =>
      [...causeEvidence(skill, entries, all.get(skill.id)!).keys()]
        .filter((ailment) => !AILMENT_DECISIONS.some((item) => item.skillId === skill.id && item.ailments.includes(ailment)) && all.get(skill.id)!.ailments[ailment].note === null)
        .map((ailment) => `${skill.displayName} ${ailment}`),
    );
    expect(missing).toEqual([]);
  });

  it("has open cases without the decisions, so the test above can fail", () => {
    const open = menu.filter((skill) => AILMENTS.some((ailment) => ailmentFacts(skillInput(skill, entries), [], NOTHING_REVIEWED).ailments[ailment].basis === "no decision"));
    expect(open.length).toBeGreaterThan(20);
  });

  it("has one decision for each skill and type, with a known ID, the right name and a sorted list", () => {
    const names = new Map(menu.map(({ id, displayName }) => [id, displayName]));
    for (const list of [DAMAGE_DECISIONS.map((item) => ({ ...item, about: item.damage as readonly string[] })), AILMENT_DECISIONS.map((item) => ({ ...item, about: item.ailments as readonly string[] }))]) {
      const keys = list.flatMap(({ skillId, about }) => about.map((item) => `${skillId} ${item}`));
      expect(new Set(keys).size).toBe(keys.length);
      expect(list.filter(({ skillId, name }) => names.get(skillId) !== name)).toEqual([]);
      expect(list.filter(({ reason }) => reason.trim() === "")).toEqual([]);
      const ids = list.map(({ skillId }) => skillId);
      expect(ids).toEqual([...ids].sort());
    }
  });

  it("changes a 'yes' of the rule only for Detonate Minion, for Heart of Ice, which only Chills, and for the Spark that needs a Cold Infusion", () => {
    const changed = menu.flatMap((skill) => {
      const rule = ailmentFacts(skillInput(skill, entries), [], NOTHING_REVIEWED).ailments;
      return AILMENTS.filter((ailment) => rule[ailment].state === "yes" && all.get(skill.id)!.ailments[ailment].state !== "yes").map((ailment) => `${skill.id.split("/").at(-1)} ${ailment}`);
    });
    expect(changed).toEqual(["SkillGemDetonateMinion Ignite", "SkillGemHeartOfIce Freeze", "SkillGemUniqueEarthboundTriggeredSpark Freeze", "SkillGemUniqueEarthboundTriggeredSpark Chill"]);
  });

  it("lets Heart of Ice Chill, but not Freeze: its text gives a Cold number only for the Chill", () => {
    const heart = menu.find(({ displayName }) => displayName === "Heart of Ice")!;
    expect(heart.grantedSkills.some(({ activeSkillTypes }) => activeSkillTypes?.includes("Hit"))).toBe(true);
    const { Freeze, Chill } = all.get(heart.id)!.ailments;
    expect([Freeze.state, Chill.state]).toEqual(["no", "yes"]);
  });

  it("has these counts, so a change of the data or of the rule shows", () => {
    const count = (ailment: Ailment, state: string, basis?: string): number => [...all.values()].filter(({ ailments }) => ailments[ailment].state === state && (basis === undefined || ailments[ailment].basis === basis)).length;
    expect(menu).toHaveLength(626);
    expect(AILMENTS.map((ailment) => [ailment, count(ailment, "yes"), count(ailment, "no", "stopped"), count(ailment, "not known", "minion"), count(ailment, "not known") - count(ailment, "not known", "minion")])).toEqual([
      ["Shock", 51, 11, 63, 0],
      ["Ignite", 69, 3, 63, 1],
      ["Freeze", 59, 8, 62, 1],
      ["Chill", 67, 2, 62, 1],
      ["Poison", 16, 0, 63, 0],
      ["Bleeding", 12, 0, 63, 0],
    ]);
  });
});
