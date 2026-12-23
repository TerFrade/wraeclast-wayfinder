import { beforeAll, describe, expect, it } from "vitest";
import type { SkillObject } from "../objects/schemas.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { AILMENT_DECISIONS, DAMAGE_DECISIONS } from "./ailment-decisions.js";
import {
  AILMENTS, DAMAGE_TYPES, ailmentFacts, skillInput,
  type Ailment, type DamageChange, type RawSkillEntries, type RawSkillEntry, type ReviewedCauses, type SkillFacts, type SkillInput,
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
const facts = (skill: SkillInput, changes: DamageChange[] = [], reviewed = NOTHING_REVIEWED): SkillFacts => ailmentFacts(skill, changes, reviewed);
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

  it("changes a 'yes' of the rule only for Detonate Minion and for the Spark that needs a Cold Infusion", () => {
    const changed = menu.flatMap((skill) => {
      const rule = ailmentFacts(skillInput(skill, entries), [], NOTHING_REVIEWED).ailments;
      return AILMENTS.filter((ailment) => rule[ailment].state === "yes" && all.get(skill.id)!.ailments[ailment].state !== "yes").map((ailment) => `${skill.id.split("/").at(-1)} ${ailment}`);
    });
    expect(changed).toEqual(["SkillGemDetonateMinion Ignite", "SkillGemUniqueEarthboundTriggeredSpark Freeze", "SkillGemUniqueEarthboundTriggeredSpark Chill"]);
  });

  it("has these counts, so a change of the data or of the rule shows", () => {
    const count = (ailment: Ailment, state: string, basis?: string): number => [...all.values()].filter(({ ailments }) => ailments[ailment].state === state && (basis === undefined || ailments[ailment].basis === basis)).length;
    expect(menu).toHaveLength(627);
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
