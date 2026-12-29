import { describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { compareValues } from "./compare.js";
import { expectedOf } from "./expected.js";
import type { SetupValues } from "./format.js";
import { readBaseItems, trialRuns, trialWeapon } from "./setups.js";
import { readExpectedValues } from "./trial.js";

const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
const runs = trialRuns(set);
const input = (id: string) => runs.find((run) => run.id === id)!.input;

describe("trialRuns", () => {
  it("has 8 setups with no support, 32 with one support and 32 pairs", () => {
    const counts = [0, 1, 2].map((count) => runs.filter((run) => run.input.skill.supports.length === count).length);
    expect(counts).toEqual([8, 32, 32]);
    expect(new Set(runs.map(({ id }) => id)).size).toBe(72);
  });

  it("uses no weapon base above the area level", () => {
    const items = readBaseItems(set);
    const levels = Object.values(items).flatMap((item) => (item.item_class === "Two Hand Sword" && item.release_state === "released" ? [item.drop_level] : []));
    expect(items[trialWeapon(items, "Two Hand Sword", 31)]).toMatchObject({ name: "Arced Blade", drop_level: 27 });
    expect(levels.filter((level) => level > 27 && level <= 31)).toEqual([]);
    expect(() => trialWeapon(items, "Two Hand Sword", 0)).toThrow("No Two Hand Sword is available at area level 0.");
  });
});

describe("expectedValues", () => {
  // By hand: hit 2 to 45, 35% more. 0.7 seconds, 15% less speed. 15 Mana x 115% = 17.25, rounded down.
  it("calculates a spell with a multiplier for damage and speed", () => {
    const values = expectedOf(set)(input("spark/2/SkillGemSpark+SupportGemConsideredCasting"))!;
    expect(values.hit.lightning!.min).toBeCloseTo(2.7, 9);
    expect(values.hit.lightning!.max).toBeCloseTo(60.75, 9);
    expect(values.rate).toBeCloseTo(0.85 / 0.7, 9);
    expect(values).toMatchObject({ critChance: 9, cost: 17, costPerSecond: false });
  });

  // By hand: weapon 30 to 55 x 40% = 12 to 22. Gain 30% as Physical, then 30% more. 0.769 seconds, 230% more speed. 1034 Mana each minute x 120%.
  it("calculates an attack with gained damage, a multiplier and a cost each second", () => {
    const values = expectedOf(set)(input("cyclone/2/SkillGemCyclone+SupportGemBrutalityTwo+SupportGemConcentratedEffect"))!;
    expect(values.hit.physical!.min).toBeCloseTo(20.28, 9);
    expect(values.hit.physical!.max).toBeCloseTo(37.18, 9);
    expect(values.rate).toBeCloseTo(3.3 / 0.769, 9);
    expect(values.cost).toBeCloseTo(20.68, 9);
    expect(values).toMatchObject({ critChance: 5, costPerSecond: true });
  });

  it("gives no value for a support with an effect that it does not know", () => {
    expect(expectedOf(set)(input("cyclone/2/SkillGemCyclone+SupportGemMomentum"))).toBeNull();
  });

  it("gives the values that were saved before the comparison", () => {
    const calculate = expectedOf(set);
    const now = Object.fromEntries(runs.flatMap((run) => { const values = calculate(run.input); return values === null ? [] : [[run.id, values]]; }));
    expect(now).toEqual(readExpectedValues());
  });
});

describe("compareValues", () => {
  const expected = { hit: { physical: { min: 10, max: 400 } }, critChance: 5, rate: 2, cost: 8, costPerSecond: false };
  const pob = (change: Partial<SetupValues>): SetupValues => ({ hit: { physical: { min: 11, max: 402 } }, critChance: 5, speed: 2.01, manaCost: 8, ...change }) as SetupValues;
  const wrong = (change: Partial<SetupValues>): string[] => compareValues(expected, pob(change)).flatMap(({ name, ok }) => (ok ? [] : [name]));

  it("accepts a difference at the limit", () => expect(wrong({})).toEqual([]));
  it("finds each difference above the limit", () => {
    expect(wrong({ hit: { physical: { min: 11.1, max: 402.1 } }, critChance: 5.03, speed: 2.011, manaCost: 9 })).toEqual(["physical hit min", "physical hit max", "critical hit chance", "speed", "Mana cost"]);
  });
  it("does not accept a missing value or an extra damage type", () => {
    expect(wrong({ speed: null })).toEqual(["speed"]);
    expect(wrong({ hit: { physical: { min: 10, max: 400 }, fire: { min: 2, max: 3 } } })).toEqual(["fire hit min", "fire hit max"]);
  });
});
