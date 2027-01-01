// The suggested off-hand (phase 4.2B, decision 13).
import { describe, expect, it } from "vitest";
import type { EffectSkill, OffHandNeed } from "./load-effects.js";
import { suggestOffHand } from "./off-hand.js";
import type { Defence } from "./states.js";

const skill = (types: string[], offHand: OffHandNeed[] = []): Pick<EffectSkill, "name" | "parts" | "offHand"> => ({ name: "Slash", parts: [{ id: "slash", types, sets: [] }], offHand });
const suggest = (main: string | null, one: ReturnType<typeof skill> | null, defences: (Defence | null)[] = [], offHand: string | null = null) => suggestOffHand({ main, offHand }, one, defences)?.offHand ?? null;
const ATTACK = skill(["Attack"]);
const SPELL = skill(["Spell"]);

describe("the order of the rules", () => {
  it("(a) gives what the main skill needs, before Block", () => {
    expect(suggest("One Hand Sword", skill(["Attack"], [{ item: "same" }]), ["Block"])).toBe("One Hand Sword");
    expect(suggest("One Hand Mace", skill(["Attack"], [{ item: "Buckler" }]))).toBe("Buckler");
  });

  it("(a) applies only to the main weapons of the need", () => {
    const need = skill(["Spell"], [{ mains: ["Dagger"], item: "same" }]);
    expect([suggest("Dagger", need), suggest("One Hand Sword", need)]).toEqual(["Dagger", null]);
  });

  it("(b) gives a Shield for Block, before a second weapon", () => {
    expect(suggest("One Hand Sword", ATTACK, [null, "Block"])).toBe("Shield");
    expect(suggest("Wand", SPELL, ["Block"])).toBe("Shield");
    expect(suggest("One Hand Sword", null, ["Block"])).toBe("Shield");
  });

  it("(c) gives a second weapon of the same type to an attack, with a reason", () => {
    for (const main of ["One Hand Sword", "One Hand Axe", "One Hand Mace", "Dagger"]) expect(suggest(main, ATTACK)).toBe(main);
    expect(suggestOffHand({ main: "One Hand Sword", offHand: null }, ATTACK, [])?.reason).toBe("Slash is an Attack, and you can use two weapons of the type One Hand Sword.");
  });

  it("gives the name of the skill without {0} in each reason", () => {
    const reason = (types: string[], needs: OffHandNeed[] = []) => suggestOffHand({ main: "One Hand Sword", offHand: null }, { ...skill(types, needs), name: "Companion: {0}" }, [])?.reason;
    expect(reason(["Attack"])).toBe("Companion is an Attack, and you can use two weapons of the type One Hand Sword.");
    expect(reason(["Attack"], [{ item: "same" }])).toBe("Companion needs two weapons.");
  });

  it("(d) gives nothing to a spell, to a different defence and without a skill", () => {
    expect([suggest("Wand", SPELL), suggest("One Hand Sword", SPELL, ["Armour"]), suggest("One Hand Sword", null)]).toEqual([null, null, null]);
  });
});

describe("the hands", () => {
  it("gives nothing for a two-handed weapon, open hands, empty hands and an off-hand of the player", () => {
    for (const main of ["Warstaff", "Two Hand Sword", "Bow", "Staff", null, "Unarmed"]) expect(suggest(main, ATTACK, ["Block"])).toBeNull();
    expect(suggest("One Hand Sword", ATTACK, ["Block"], "Focus")).toBeNull();
  });

  it("does not suggest a pair that is not certain", () => {
    for (const main of ["Spear", "Sceptre", "Wand"]) expect(suggest(main, ATTACK)).toBeNull();
  });

  it("does not suggest two weapons for a skill with the type NoDualWield", () => {
    expect(suggest("One Hand Mace", skill(["Attack", "NoDualWield"]))).toBeNull();
    expect(suggest("One Hand Mace", skill(["Attack", "NoDualWield"]), ["Block"])).toBe("Shield");
  });
});
