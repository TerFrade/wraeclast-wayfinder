import { describe, expect, it } from "vitest";
import type { GlobalBenefitDecision } from "./support-decisions.js";
import {
  canBeObtained, canSupport, canSupportSet, categoryOfPair, checkSetups, isKalguuran, kalguuranLimit, passesTypes, requirementTotals, typeStack,
  type Character, type Check, type RuleName, type SkillSetup, type SupportRecord, type TypedPart, type TypedSkill,
} from "./supports.js";
import { generatedSets, referenceSet } from "./supports.reference.js";

const none = { Strength: 0, Dexterity: 0, Intelligence: 0 };
/** A made-up support that can support each skill. */
const support = (id: string, over: Partial<SupportRecord> = {}): SupportRecord => ({
  id, name: id, partId: `Support${id}`, allowedTypes: [], excludedTypes: [], addedTypes: [], addedMinionTypes: [],
  minions: { state: "yes", reason: "Test.", label: "COMMUNITY EVIDENCE", source: "test" },
  categories: { names: [`category of ${id}`], label: "VERIFIED DATA", source: "test" },
  isLineage: false, color: "r", craftingLevel: 1, weights: { ...none, Strength: 100 }, stats: new Map(), texts: [], ...over,
});
const part = (id: string, types: readonly string[] | null, minionTypes: readonly string[] = []): TypedPart => ({ id, types, minionTypes });
const skill = (id: string, ...parts: TypedPart[]): TypedSkill => ({ id, name: id, parts: parts.length > 0 ? parts : [part(id, ["Hit"])] });
const setup = (id: string, ...supports: SupportRecord[]): SkillSetup => ({ skill: skill(id), supports });
const checkOf = (rule: RuleName, setups: readonly SkillSetup[], character: Character = {}): Check => checkSetups(setups, character).checks.find((check) => check.rule === rule)!;
const minions = (state: "yes" | "no" | "not known"): Pick<SupportRecord, "minions"> => ({ minions: { state, reason: `Minions: ${state}.`, label: "UNVERIFIED", source: "test" } });

describe("the type rule", () => {
  const stack = (text: string, ...types: string[]): boolean[] => typeStack(text === "" ? [] : text.split(" "), new Set(types));
  it("reads AND, OR and NOT in postfix form", () => {
    expect(stack("A B AND", "A")).toEqual([false]);
    expect(stack("A B AND", "A", "B")).toEqual([true]);
    expect(stack("A B OR", "B")).toEqual([true]);
    expect(stack("A B OR")).toEqual([false]);
    expect(stack("A B NOT AND", "A")).toEqual([true]);
    expect(stack("A B NOT AND", "A", "B")).toEqual([false]);
    expect(stack("A B C AND OR", "B", "C")).toEqual([true]);
    expect(stack("")).toEqual([]);
  });

  it("needs one true value when more than one stays on the stack", () => {
    expect(stack("A B C AND", "B", "C")).toEqual([false, true]);
    const rule = { allowedTypes: ["A", "B", "C", "AND"], excludedTypes: ["D", "E"] };
    expect(passesTypes(rule, new Set(["A"]))).toBe(true);
    expect(passesTypes(rule, new Set(["B"]))).toBe(false);
    expect(passesTypes(rule, new Set(["B", "C"]))).toBe(true);
    expect(passesTypes(rule, new Set(["A", "E"]))).toBe(false);
  });

  it("allows all types when the lists are empty", () => {
    expect(passesTypes({ allowedTypes: [], excludedTypes: [] }, new Set())).toBe(true);
    expect(passesTypes({ allowedTypes: [], excludedTypes: ["A"] }, new Set(["A"]))).toBe(false);
  });

  it("stops for an expression with a fault", () => {
    for (const text of ["AND", "A AND", "NOT", "A OR B"]) expect(() => stack(text, "A"), text).toThrow("is not valid: an operator has no value");
  });
});

describe("the order model", () => {
  const states = (parts: TypedPart[], ...supports: SupportRecord[]): string => canSupportSet(parts, supports).state;
  const hit = [part("p", ["Hit"])];
  const grants = support("B-grants", { allowedTypes: ["Hit"], addedTypes: ["Cooldown"] });
  const uses = support("A-uses", { allowedTypes: ["Cooldown"] });

  it("finds an order that lets a support in", () => {
    expect(states(hit, uses)).toBe("no");
    const set = canSupportSet(hit, [uses, grants]);
    expect(set).toMatchObject({ state: "yes", order: ["B-grants", "A-uses"] });
    expect(set.parts.get("A-uses")).toEqual([{ id: "p", onlyMinions: false }]);
  });

  it("gives the first order in alphabetical order of the IDs", () => {
    expect(canSupportSet(hit, [support("c"), support("a"), support("b")]).order).toEqual(["a", "b", "c"]);
  });

  it("gives 'no' for two supports that each need the other one first", () => {
    const a = support("a", { allowedTypes: ["Y"], addedTypes: ["X"] });
    const b = support("b", { allowedTypes: ["X"], addedTypes: ["Y"] });
    expect(states(hit, a, b)).toBe("no");
    expect(states(hit, a, b, support("c", { addedTypes: ["X"] }))).toBe("yes");
  });

  it("gives 'no' when a later support adds a type that an earlier one excludes", () => {
    const strict = support("a", { excludedTypes: ["Area"] });
    const area = support("b", { addedTypes: ["Area"] });
    expect(states(hit, strict)).toBe("yes");
    expect(states(hit, area)).toBe("yes");
    expect(states(hit, strict, area)).toBe("no");
  });

  it("does not test a support against its own types", () => {
    expect(states(hit, support("a", { excludedTypes: ["Cooldown"], addedTypes: ["Cooldown"] }))).toBe("yes");
  });

  it("gives 'not known' when only the types that a support adds itself let it pass at the end", () => {
    const a = support("a", { excludedTypes: ["U", "ByA", "NOT", "AND"], addedTypes: ["ByA"] });
    const b = support("b", { allowedTypes: ["ByA"], addedTypes: ["U"] });
    expect(states(hit, a, b)).toBe("not known");
    expect(canSupport(skill("s"), [a, b]).reason).toContain("depends on when the game tests the types");
  });

  it("adds types only to the parts that the support supports", () => {
    const parts = [part("attack", ["Attack"]), part("spell", ["Spell"])];
    const onAttack = support("a", { allowedTypes: ["Attack"], addedTypes: ["Cooldown"] });
    expect(states(parts, onAttack, support("b", { allowedTypes: ["Cooldown", "Spell", "AND"] }))).toBe("no");
    expect(canSupportSet(parts, [onAttack, uses]).parts.get("A-uses")).toEqual([{ id: "attack", onlyMinions: false }]);
    // Each support keeps one of its parts.
    expect(states(parts, support("c", { excludedTypes: ["Cooldown"] }), onAttack)).toBe("yes");
  });

  it("uses the types of the Minions only as the last way in", () => {
    const summon = [part("m", ["Minion"], ["Attack"])];
    const attack = (state: "yes" | "no" | "not known", id = "a"): SupportRecord => support(id, { allowedTypes: ["Attack"], ...minions(state) });
    for (const state of ["yes", "no", "not known"] as const) expect(states(summon, attack(state)), state).toBe(state);
    expect(states([part("own", ["Attack"], ["Attack"])], attack("no"))).toBe("yes");
    expect(states(summon, attack("not known"), attack("yes", "b"))).toBe("not known");
    // "no" is stronger than "not known".
    expect(states(summon, attack("not known"), support("b", { allowedTypes: ["Spell"] }))).toBe("no");
    expect(canSupport(skill("s", ...summon), [attack("yes")])).toMatchObject({ state: "yes", label: "COMMUNITY EVIDENCE" });
    expect(canSupport(skill("s", ...summon), [attack("no")]).reason).toContain("Minions: no.");
    expect(canSupport(skill("s", ...summon), [attack("not known")])).toMatchObject({ state: "not known", label: "UNVERIFIED", supportIds: ["a"] });
  });

  it("gives 'not known' for a part with no types in the data", () => {
    const attack = support("a", { allowedTypes: ["Attack"] });
    expect(states([part("x", null)], attack)).toBe("not known");
    expect(states([], attack)).toBe("not known");
    expect(states([part("x", null), part("y", ["Attack"])], attack)).toBe("yes");
  });

  it("agrees with a second function for generated sets, and the order of the input has no effect", () => {
    const seen = { yes: 0, no: 0, "not known": 0 };
    for (const { parts, supports } of generatedSets(8000)) {
      const result = canSupportSet(parts, supports);
      const reference = referenceSet(parts, supports);
      expect({ state: result.state, order: result.order }, JSON.stringify({ parts, supports })).toEqual(reference);
      expect(canSupportSet(parts, [...supports].reverse())).toEqual(result);
      seen[result.state] += 1;
    }
    for (const [state, times] of Object.entries(seen)) expect(times, state).toBeGreaterThan(50);
  });

  it("says which support stops another one or lets it in", () => {
    const strict = support("a", { name: "Strict", excludedTypes: ["Area"] });
    const area = support("b", { name: "Wide", addedTypes: ["Area"] });
    const check = canSupport(skill("s"), [strict, area]);
    expect(check).toMatchObject({ state: "no", supportIds: ["a", "b"] });
    expect(check.help).toEqual([{ id: "a", alone: "yes", stoppedBy: ["b"], letInBy: [] }, { id: "b", alone: "yes", stoppedBy: ["a"], letInBy: [] }]);
    const never = support("c", { allowedTypes: ["Spell"] });
    const help = canSupport(skill("s"), [uses, grants, never]).help;
    expect(help.find(({ id }) => id === "A-uses")).toEqual({ id: "A-uses", alone: "no", stoppedBy: [], letInBy: ["B-grants"] });
    expect(help.find(({ id }) => id === "c")).toMatchObject({ alone: "no", letInBy: [] });
  });

  it("does not say that a support with a text limit can support the skill alone", () => {
    const blades = support("Metadata/Items/Gems/SupportGemSharpenedBlades", { name: "Blades", addedTypes: ["A"], excludedTypes: ["B"] });
    const other = support("b", { addedTypes: ["B"], excludedTypes: ["A"] });
    const { state, reason } = canSupport(skill("s"), [blades, other]);
    expect([state, reason]).toEqual(["no", "Blades cannot support the skill with b. b can support the skill alone, but not with Blades."]);
  });

  it("stops for more than 5 supports", () => {
    const six = ["a", "b", "c", "d", "e", "f"].map((id) => support(id));
    expect(canSupportSet(hit, six.slice(1)).state).toBe("yes");
    expect(() => canSupportSet(hit, six)).toThrow("5 supports or fewer, not 6");
    expect(() => checkSetups([setup("s", ...six)])).toThrow("s has 6 supports");
  });
});

describe("the category check", () => {
  const categories = (id: string, names: string[] | null, label: "VERIFIED DATA" | "COMMUNITY EVIDENCE" = "VERIFIED DATA"): SupportRecord =>
    support(id, { categories: names === null ? null : { names, label, source: "test" } });
  it("gives the three answers for a pair", () => {
    const a = categories("a", ["X", "Y"]);
    expect(categoryOfPair(a, categories("b", ["Z"]))).toMatchObject({ state: "yes", label: "VERIFIED DATA" });
    expect(categoryOfPair(a, categories("b", ["Z", "Y"]))).toMatchObject({ state: "no", reason: "a and b have the same category: Y." });
    expect(categoryOfPair(a, categories("b", null))).toMatchObject({ state: "not known", label: "UNVERIFIED" });
    expect(categoryOfPair(a, categories("b", [], "COMMUNITY EVIDENCE"))).toMatchObject({ state: "yes", label: "COMMUNITY EVIDENCE" });
    expect(categoryOfPair(categories("c", null), categories("c", null)).state).toBe("no");
  });

  it("uses the strongest answer of all pairs in one skill", () => {
    const [x, y, open] = [categories("a", ["X"]), categories("b", ["X"]), categories("c", null)];
    expect(checkOf("Category", [setup("s", x, y, open)])).toMatchObject({ state: "no", supportIds: ["a", "b"] });
    expect(checkOf("Category", [setup("s", x, open)])).toMatchObject({ state: "not known", supportIds: ["a", "c"] });
    expect(checkOf("Category", [setup("s", x, x)]).state).toBe("no");
    expect(checkOf("Category", [setup("s", open)]).state).toBe("yes");
    expect(checkOf("Category", [setup("s", x), setup("t", y)]).state).toBe("yes");
  });
});

describe("the checks of all skills together", () => {
  const uncut = { color: "w", craftingLevel: 0, weights: none };
  const kalguuran = (id: string): SupportRecord => support(id, uncut);
  const lineage = (id: string, over: Partial<SupportRecord> = {}): SupportRecord => support(id, { isLineage: true, craftingLevel: 0, ...over });

  it("allows one copy of a lineage support", () => {
    const one = lineage("a");
    expect(checkOf("Lineage copy", [setup("s", one), setup("t", lineage("b"))]).state).toBe("yes");
    expect(checkOf("Lineage copy", [setup("s", one), setup("t", one)])).toMatchObject({ state: "no", supportIds: ["a"] });
    expect(checkOf("Lineage copy", [setup("s", one, one)]).state).toBe("no");
    expect(checkOf("Lineage copy", [setup("s", support("c")), setup("t", support("c"))]).state).toBe("yes");
  });

  it("uses the reviewed list for a global benefit", () => {
    const decide = (decision: GlobalBenefitDecision["decision"]): GlobalBenefitDecision[] => [{ supportId: "a", name: "a", decision, quote: "", reason: "Test." }];
    const check = (setups: SkillSetup[], decisions: GlobalBenefitDecision[]): string => checkSetups(setups, {}, decisions).checks.find(({ rule }) => rule === "Global benefit copy")!.state;
    const two = [setup("s", support("a")), setup("t", support("a"))];
    expect(check(two, decide("yes"))).toBe("no");
    expect(check(two, decide("no"))).toBe("yes");
    expect(check(two, decide("not known"))).toBe("not known");
    expect(check([setup("s", support("a")), setup("t", support("b"))], decide("yes"))).toBe("yes");
    // The player can use the same skill two times.
    const same = setup("s", support("a"));
    expect(check([same, same], decide("yes"))).toBe("no");
  });

  it("has the Kalguuran limit of each level", () => {
    expect([1, 16, 17, 32, 33, 44, 45, 64, 65, 79, 80, 100].map(kalguuranLimit)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    expect([kalguuran("a"), lineage("b", uncut), lineage("c"), support("d")].map(isKalguuran)).toEqual(["yes", "not known", "no", "no"]);
  });

  it("counts the sure and the possible Kalguuran supports", () => {
    const setups = (sure: number, open: number): SkillSetup[] => [
      ...Array.from({ length: sure }, (_, n) => setup(`s${n}`, kalguuran(`k${n}`))),
      ...Array.from({ length: open }, (_, n) => setup(`t${n}`, lineage(`l${n}`, uncut))),
    ];
    const state = (sure: number, open: number, level?: number): string => checkOf("Kalguuran limit", setups(sure, open), level === undefined ? {} : { level }).state;
    expect([state(2, 0, 16), state(2, 0, 17), state(1, 1, 16), state(1, 1, 17)]).toEqual(["no", "yes", "not known", "yes"]);
    expect([state(6, 0, 79), state(6, 0, 80), state(7, 0, 80), state(6, 1, 80), state(5, 1, 79)]).toEqual(["no", "yes", "no", "not known", "not known"]);
    // Without a level, only the lowest and the highest limit settle it.
    expect([state(0, 0), state(1, 0), state(0, 1), state(2, 0), state(1, 1), state(6, 0), state(7, 0)]).toEqual(["yes", "yes", "yes", "not known", "not known", "not known", "no"]);
    expect(checkOf("Kalguuran limit", setups(2, 0), { level: 17 }).label).toBe("COMMUNITY EVIDENCE");
  });

  it("adds the attribute requirements", () => {
    const dexterity = support("d", { weights: { ...none, Dexterity: 100 } });
    const setups = [setup("s", support("a"), support("b")), setup("t", support("c"), dexterity)];
    const check = (character: Character, from = setups): Check => checkOf("Attribute requirement", from, character);
    expect(check({ Strength: 15, Dexterity: 5 })).toMatchObject({ state: "yes", reason: "The supports need 15 Strength and 5 Dexterity in total." });
    expect(check({ Strength: 14, Dexterity: 5 })).toMatchObject({ state: "no" });
    expect(check({ Strength: 14 }).state).toBe("no");
    expect(check({ Strength: 15 }).state).toBe("not known");
    expect(check({}).state).toBe("not known");
    expect(check({}).reason).toContain("15 Strength and 5 Dexterity");
    expect(check({}, [setup("s", kalguuran("k"))])).toMatchObject({ state: "yes", reason: "The supports need no attribute." });
  });

  it("says 'at least' for a support with two attributes", () => {
    const both = support("x", { weights: { ...none, Dexterity: 40, Intelligence: 60 } });
    expect(requirementTotals([both, support("a")])).toEqual({ Strength: { total: 5, atLeast: false }, Dexterity: { total: 0, atLeast: true }, Intelligence: { total: 0, atLeast: true } });
    const check = checkOf("Attribute requirement", [setup("s", both, support("a"))], { Strength: 5, Dexterity: 100, Intelligence: 100 });
    expect(check).toMatchObject({ state: "not known", supportIds: ["x"] });
    expect(check.reason).toContain("at least 0 Dexterity");
    expect(checkOf("Attribute requirement", [setup("s", both, support("a"))], { Strength: 4 }).state).toBe("no");
  });

  it("compares the supports with the sockets", () => {
    const check = (sockets?: number): Check => checkOf("Sockets", [{ ...setup("s", support("a"), support("b"), support("c")), ...(sockets === undefined ? {} : { sockets }) }]);
    expect([check(2).state, check(3).state, check(5).state, check().state]).toEqual(["no", "yes", "yes", "not known"]);
    expect(check().reason).toContain("Lesser Jeweller's Orb");
    expect(check(2).reason).toContain("Lesser Jeweller's Orb");
    expect(checkOf("Sockets", [{ ...setup("s"), sockets: 0 }]).state).toBe("yes");
    for (const sockets of [-1, 6, 1.5]) expect(() => check(sockets), String(sockets)).toThrow("must be 0 to 5");
  });

  it("knows if a support can be obtained", () => {
    const list = [{ supportId: "gone", name: "gone", decision: "no" as const, lines: [7], reason: "Test." }, { supportId: "open", name: "open", decision: "not known" as const, lines: [8, 9], reason: "Test." }];
    // The patch notes are above the crafting level.
    expect(canBeObtained(support("gone"), list)).toMatchObject({ state: "no", source: "Patch notes 1.0.0, line 7" });
    expect(canBeObtained(support("open"), list)).toMatchObject({ state: "not known", source: "Patch notes 1.0.0, lines 8 and 9" });
    expect(canBeObtained(support("a"), list)).toMatchObject({ state: "yes", label: "VERIFIED DATA" });
    expect(canBeObtained(kalguuran("k"), list)).toMatchObject({ state: "yes", label: "COMMUNITY EVIDENCE" });
    for (const one of [lineage("l"), lineage("m", uncut), support("z", { craftingLevel: 0 })]) expect(canBeObtained(one, list).state).toBe("not known");
  });

  it("gives the same result for each order of the input", () => {
    const one = support("a", { name: "One", addedTypes: ["Cooldown"] });
    const two = support("b", { name: "Two", allowedTypes: ["Cooldown"] });
    const three = lineage("c", uncut);
    const of = (...supports: SupportRecord[]): unknown => checkSetups([{ ...setup("s", ...supports), sockets: 3 }, setup("t", three)], { level: 16, Strength: 10 });
    const expected = of(one, two, three);
    for (const order of [[one, three, two], [two, one, three], [two, three, one], [three, one, two], [three, two, one]]) expect(of(...order)).toEqual(expected);
  });

  it("stops for a wrong character", () => {
    expect(() => checkSetups([setup("s")], { level: 0 })).toThrow("must be 1 to 100, not 0");
    expect(() => checkSetups([setup("s")], { level: 101 })).toThrow("must be 1 to 100");
    expect(() => checkSetups([setup("s")], { Strength: -1 })).toThrow("Strength must be a whole number");
  });
});
