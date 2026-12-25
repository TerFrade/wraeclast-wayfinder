// The support rules with the pinned data. All these tests are in one file, because the data loads one time for each file.
import { beforeAll, describe, expect, it } from "vitest";
import { buildObjects } from "../objects/build.js";
import type { SkillObject, WeaponTypeObject } from "../objects/schemas.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile, type LoadedSnapshotSet } from "../set.js";
import { AILMENTS, ailmentFacts, skillInput, type Ailment, type RawSkillEntries, type SkillFacts, type State } from "./ailments.js";
import { readSupportTables, supportRecords, typedSkill, type SupportTables } from "./load-supports.js";
import { readSkillEntries } from "./load.js";
import { CATEGORY_DECISIONS, DAMAGE_CHANGE_DECISIONS, GLOBAL_BENEFIT_DECISIONS, OBTAIN_DECISIONS, TEXT_LIMIT_DECISIONS } from "./support-decisions.js";
import { LAST_LINE, findRecord, readArguments, report } from "./supports-cli.js";
import { referenceSet, seeded } from "./supports.reference.js";
import {
  SOCKET_ORBS, canBeObtained, canChangeDamage, canSupport, canSupportSet, categoryOfPair, changesOfStat, checkSetups, factsWithSupports, isKalguuran, passesTypes,
  type CanSupportCheck, type Character, type Check, type FactsWithSupports, type RuleName, type SkillSetup, type SupportRecord,
} from "./supports.js";

let set: LoadedSnapshotSet;
let tables: SupportTables;
let records: SupportRecord[];
let skills: SkillObject[];
let weaponTypes: WeaponTypeObject[];
let entries: RawSkillEntries;

beforeAll(() => {
  set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  tables = readSupportTables(set);
  records = supportRecords(tables);
  ({ skills, weaponTypes } = buildObjects(set));
  entries = readSkillEntries(set);
}, 60_000);

const skillOf = (name: string): SkillObject => findRecord(skills, "skill", name, ({ id }) => id, ({ displayName }) => displayName);
const supportOf = (name: string): SupportRecord => findRecord(records, "support", name, ({ id }) => id, (record) => record.name);
const setup = (skill: string, ...supports: string[]): SkillSetup => ({ skill: typedSkill(skillOf(skill), entries), supports: supports.map(supportOf) });
const can = (skill: string, ...supports: string[]): CanSupportCheck => canSupport(setup(skill).skill, supports.map(supportOf));
const checkOf = (rule: RuleName, setups: SkillSetup[], character: Character = {}): Check => checkSetups(setups, character).checks.find((check) => check.rule === rule)!;
const after = (skill: string, ...supports: string[]): FactsWithSupports => factsWithSupports(skillInput(skillOf(skill), entries), typedSkill(skillOf(skill), entries), supports.map(supportOf));
const statesOf = (facts: SkillFacts): Partial<Record<Ailment, State>> => Object.fromEntries(AILMENTS.filter((name) => facts.ailments[name].state !== "no").map((name) => [name, facts.ailments[name].state]));
const caused = (skill: string, ...supports: string[]): Partial<Record<Ailment, State>> => statesOf(after(skill, ...supports).facts!);
const ids = (list: readonly { supportId: string }[]): string[] => list.map(({ supportId }) => supportId);

describe("the support records", () => {
  it("has the counts of the pinned data", () => {
    const count = (test: (record: SupportRecord) => boolean): number => records.filter(test).length;
    expect(records).toHaveLength(710);
    expect(count(({ isLineage }) => isLineage)).toBe(93);
    expect(count(({ craftingLevel }) => craftingLevel > 0)).toBe(488);
    expect(count(({ isLineage, craftingLevel }) => isLineage && craftingLevel > 0)).toBe(0);
    expect(count(({ isLineage, craftingLevel }) => !isLineage && craftingLevel === 0)).toBe(129);
    expect(count(({ allowedTypes }) => allowedTypes.length === 0)).toBe(21);
    expect(count(({ allowedTypes }) => allowedTypes.includes("NOT"))).toBe(0);
    expect(count(({ addedTypes, excludedTypes }) => addedTypes.some((type) => excludedTypes.includes(type)))).toBe(51);
    expect(count(({ categories }) => categories !== null && categories.names.length > 0)).toBe(655 + CATEGORY_DECISIONS.length);
    expect(records.filter(({ categories }) => categories?.names.length === 0).map(({ name }) => name).sort()).toEqual(["Decay", "Escalating Totems", "Runeforged Blades"]);
    expect(count(({ categories }) => categories === null)).toBe(710 - 658 - CATEGORY_DECISIONS.length);
  });

  it("finds the 7 Kalguuran supports, and 23 lineage supports with no attribute color", () => {
    const of = (state: State): SupportRecord[] => records.filter((record) => isKalguuran(record) === state);
    expect(of("yes").map(({ name }) => name).sort()).toEqual(["Concussive Runes", "Fist Of Kalguur", "Healing Runes", "Runeforged Blades", "Runic Extraction", "Runic Infusion", "Scouring Flame"]);
    expect(of("not known")).toHaveLength(23);
    const weightless = records.filter(({ weights }) => weights.Strength + weights.Dexterity + weights.Intelligence === 0);
    expect(weightless.map(({ id }) => id).sort()).toEqual([...of("yes"), ...of("not known")].map(({ id }) => id).sort());
    expect(records.filter(({ weights }) => [weights.Strength, weights.Dexterity, weights.Intelligence].filter((weight) => weight > 0).length > 1).map(({ name }) => name).sort()).toEqual(["Chance to Freeze", "Enervation"]);
  });

  it("reads the rule for Minions from the text first, then from the mark of Path of Building", () => {
    const byReason = (text: string): SupportRecord[] => records.filter(({ minions }) => minions.reason.includes(text));
    expect(byReason("Support")).toHaveLength(35);
    expect(["you use yourself", "you cast yourself", "you use or Trigger yourself"].map((form) => byReason(`"${form}"`).length)).toEqual([102, 17, 18]);
    expect(supportOf("Cooldown Recovery I").minions).toMatchObject({ state: "no", reason: 'Its text says "Cannot Support the Skills of Minions".' });
    expect(supportOf("Practiced Combo").minions.state).toBe("no");
    // The text of Atziri's Communion is a different rule.
    expect(supportOf("Atziri's Communion").minions.reason).not.toContain("Support");

    const marked = records.filter(({ partId }) => (tables.pobSkills[partId] as { ignoreMinionTypes?: boolean } | undefined)?.ignoreMinionTypes === true && !byReason("Support").some((one) => one.partId === partId));
    // Catharsis has no record in Gems.json. The other 106 have one.
    expect(marked).toHaveLength(107);
    expect(marked.filter(({ categories }) => categories === null).map(({ name }) => name)).toEqual(["Catharsis"]);
    expect(marked.filter(({ minions }) => minions.reason.includes("yourself"))).toHaveLength(81);
  });

  it("reads the three forms of 'yourself', and quotes the form that the support has", () => {
    for (const [name, form] of [["Ambrosia I", "you use yourself"], ["Extraction", "you cast yourself"], ["Ice Bite I", "you use or Trigger yourself"]] as const) {
      expect(supportOf(name).minions, name).toMatchObject({ state: "no", label: "VERIFIED DATA", reason: `Its text says that it supports skills "${form}". A Minion uses its own skills.` });
    }
    // "Cursing yourself" is not about who uses the skill.
    expect(supportOf("Overabundance III").texts.join(" ")).toContain("Cursing yourself");
    expect(supportOf("Overabundance III").minions).toMatchObject({ state: "not known", label: "UNVERIFIED" });
  });

  it("gives no 'no' by text for a support that the game recommends for the Minions of a skill", () => {
    const byId = new Map(records.map((record) => [record.id, record]));
    const pairs = skills.flatMap((skill) => skill.recommendedSupports.flatMap((id) => {
      const record = byId.get(id);
      if (record === undefined) return [];
      const { parts } = typedSkill(skill, entries);
      const alone = (state: State): State => canSupportSet(parts, [{ ...record, minions: { state } }]).state;
      return alone("no") !== "yes" && alone("yes") === "yes" ? [{ pair: `${skill.displayName}: ${record.name}`, record }] : [];
    }));
    // 8 pairs are from the list of Werewolf Pack, which was empty before patch 1.0.1.
    expect(pairs).toHaveLength(289);
    expect(pairs.filter(({ record }) => record.minions.state === "no").map(({ pair }) => pair)).toEqual([]);
  });

  it("finds the supports for which the open question about Minions can matter", () => {
    const parts = skills.flatMap((skill) => typedSkill(skill, entries).parts).filter(({ minionTypes }) => minionTypes.length > 0);
    const matters = records.filter((record) => record.minions.state === "not known" && parts.some(({ types, minionTypes }) => !passesTypes(record, new Set(types)) && passesTypes(record, new Set([...types!, ...minionTypes]))));
    const marked = matters.filter(({ minions }) => minions.reason.startsWith("Only a mark"));
    expect([marked.length, marked.filter(({ craftingLevel }) => craftingLevel > 0).length]).toEqual([16, 10]);
    const without = matters.filter(({ minions }) => minions.reason.includes("has no record"));
    expect([without.length, without.filter(({ craftingLevel }) => craftingLevel > 0).length]).toEqual([66, 31]);
  });

  it("stops for a field with a wrong form", () => {
    const { id, partId } = supportOf("Hourglass");
    const gem = tables.gems[id] as object;
    const part = tables.skills[partId] as { support_gem: object };
    const withGem = (change: object): SupportTables => ({ ...tables, gems: { [id]: { ...gem, ...change } } });
    const withRules = (change: object): SupportTables => ({ ...tables, gems: { [id]: gem }, skills: { [partId]: { ...part, support_gem: { ...part.support_gem, ...change } } } });
    expect(supportRecords(withGem({}))).toHaveLength(1);
    expect(() => supportRecords(withGem({ is_lineage: undefined }))).toThrow(/Source data is not valid: .*is_lineage is not a boolean/);
    expect(() => supportRecords(withGem({ color: "x" }))).toThrow('color is "x"');
    expect(() => supportRecords(withGem({ requirement_weights: null }))).toThrow("requirement_weights is not an object");
    expect(() => supportRecords(withGem({ grants_skills: [] }))).toThrow("has 0 support parts, not 1");
    expect(() => supportRecords(withRules({ allowed_types: undefined }))).toThrow("allowed_types is not a list of text");
    expect(() => supportRecords(withRules({ excluded_types: ["Hit", "AND"] }))).toThrow("excluded_types has a fault");
    expect(() => supportRecords({ ...tables, pobGems: { a: { gemType: "Support", gameId: id, gemFamily: 3 } } })).toThrow("gemFamily is not text");
    expect(() => supportRecords({ ...withGem({ support_text: "" }), pobSkills: { [partId]: { ignoreMinionTypes: "yes" } } })).toThrow("ignoreMinionTypes is not a boolean");
  });

  it("does not make a category from missing data", () => {
    const { id } = supportOf("Hourglass");
    const [without] = supportRecords({ ...tables, gems: { [id]: tables.gems[id] }, pobGems: {} });
    expect(without!.categories).toBeNull();
    expect(categoryOfPair(without!, supportOf("Second Wind II"))).toMatchObject({ state: "not known", label: "UNVERIFIED" });
  });
});

describe("the reviewed lists", () => {
  const lists = { OBTAIN_DECISIONS, CATEGORY_DECISIONS, GLOBAL_BENEFIT_DECISIONS, DAMAGE_CHANGE_DECISIONS, TEXT_LIMIT_DECISIONS };
  it("names records that exist, one time each and sorted by ID", () => {
    for (const [name, list] of Object.entries(lists)) {
      expect(ids(list), name).toEqual([...new Set(ids(list))].sort());
      for (const { supportId, name: supportName } of list) expect(records.find(({ id }) => id === supportId)?.name, supportId).toBe(supportName);
    }
  });

  it("has a quote from the pinned data for each decision", () => {
    for (const { supportId, name, quote } of [...GLOBAL_BENEFIT_DECISIONS, ...DAMAGE_CHANGE_DECISIONS, ...TEXT_LIMIT_DECISIONS]) {
      expect(quote.length, name).toBeGreaterThan(20);
      expect(records.find(({ id }) => id === supportId)!.texts.some((text) => text.includes(quote)), `${name}: ${quote}`).toBe(true);
    }
  });

  it("has a decision for each candidate of the global benefit rule", () => {
    const whileActive = /while (?:a |the )?(?:Supported )?Skill is active/i;
    const candidates = records.filter(({ allowedTypes, texts }) => (allowedTypes.includes("Persistent") && allowedTypes.includes("Buff")) || texts.some((text) => whileActive.test(text)));
    expect(ids(GLOBAL_BENEFIT_DECISIONS)).toEqual(candidates.map(({ id }) => id).sort());
    expect(candidates).toHaveLength(31);
    for (const { name, decision, quote } of GLOBAL_BENEFIT_DECISIONS) expect(decision, name).toBe(whileActive.test(quote) ? "yes" : "not known");
  });

  it("has a rule or a decision for each stat that can change damage or an ailment", () => {
    const found = records.flatMap((record) => [...record.stats].filter(([stat, value]) => canChangeDamage(stat, value)).map(([stat, value]) => ({ record, stat, value })));
    const decided = (id: string, stat: string): boolean => DAMAGE_CHANGE_DECISIONS.some(({ supportId, stats }) => supportId === id && stats.includes(stat));
    expect(found.filter(({ record, stat, value }) => changesOfStat(stat, value).length === 0 && !decided(record.id, stat)).map(({ record, stat }) => `${record.name}: ${stat}`)).toEqual([]);
    // No decision is for a stat that the finder does not find, or that the rule already reads.
    const unused = DAMAGE_CHANGE_DECISIONS.flatMap(({ supportId, name, stats }) => stats.filter((stat) => !found.some((item) => item.record.id === supportId && item.stat === stat && changesOfStat(stat, item.value).length === 0)).map((stat) => `${name}: ${stat}`));
    expect(unused).toEqual([]);
    // Each stat that the rule reads is also found.
    for (const record of records) for (const [stat, value] of record.stats) if (changesOfStat(stat, value).length > 0) expect(canChangeDamage(stat, value), stat).toBe(true);
  });

  it("reads the plain changes of the brief from the stats", () => {
    const of = (test: (stat: string) => boolean): string[] => records.filter(({ id, stats }) => [...stats].some(([stat, value]) => test(stat) && changesOfStat(stat, value).length > 0 && !DAMAGE_CHANGE_DECISIONS.some((entry) => entry.supportId === id && entry.stats.includes(stat)))).map(({ name }) => name).sort();
    expect(of((stat) => stat.startsWith("non_skill_base_all_damage"))).toEqual(["Brutality I", "Brutality II", "Chaos Attunement", "Cold Attunement", "Extraction", "Fire Attunement", "Lightning Attunement"]);
    expect(of((stat) => /^non_skill_base_(?!all)/.test(stat))).toEqual(["Esh's Radiance", "Tul's Stillness", "Uul-Netol's Embrace", "Xoph's Pyre"]);
    expect(of((stat) => stat.includes("deal_no"))).toEqual(["Pure Brutality"]);
    expect(of((stat) => stat === "never_ignite")).toEqual(["Flame Pillar", "Immolate", "Innocence's Ambition", "Solerai's Spite"]);
    expect(of((stat) => stat === "never_freeze")).toEqual(["Biting Frost I", "Biting Frost II", "Frostfire", "Mórrigan's Insight", "Sevira's Malice", "Sin's Lament"]);
    expect(of((stat) => stat === "never_shock")).toEqual(["Eonyr's Thunder", "Stormchain"]);
    expect(of((stat) => /elemental_ailments|freeze_shock_ignite/.test(stat))).toEqual(["Elemental Confluence", "Elemental Discharge", "Elemental Focus", "Excoriate"]);
    expect(of((stat) => stat === "cannot_cause_bleeding")).toEqual(["Bleed IV", "Blood Reave", "Bloodlust", "Haemocrystals"]);
    const chance = of((stat) => /^base_chance_to_(poison|inflict)/.test(stat));
    expect(chance).toEqual(["Bleed I", "Bleed II", "Bleed III", "Poison I", "Poison II", "Poison III"]);
    for (const name of chance) expect(canBeObtained(supportOf(name)).state, name).toBe("no");
    expect(changesOfStat("non_skill_base_all_damage_%_to_gain_as_chaos", 35)).toEqual([{ kind: "gain as extra", from: "All", to: "Chaos", percent: 35, step: "other", condition: null }]);
  });

  it("names the orbs with the text of the base items", () => {
    const items = Object.values(readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, { name: string; properties?: { description?: string } }>);
    for (const [sockets, name] of Object.entries(SOCKET_ORBS)) expect(items.find((item) => item.name === name)?.properties?.description).toBe(`Sets a Skill Gem to have ${sockets} Support Gem Sockets`);
  });
});

describe("the two new supports of patch 1.0.1", () => {
  const partsWith = (type: string): string[] => skills.filter((skill) => typedSkill(skill, entries).parts.some(({ types }) => types?.includes(type))).map(({ displayName }) => displayName);

  it("lets Toxic Residue support a skill that creates a gas cloud, and not Spark", () => {
    expect(supportOf("Toxic Residue")).toMatchObject({ craftingLevel: 3, isLineage: false, allowedTypes: ["CreatesGasCloud"] });
    expect(partsWith("CreatesGasCloud")).toContain("Gas Arrow");
    expect(can("Gas Arrow", "Toxic Residue").state).toBe("yes");
    expect(can("SkillGemSpark", "Toxic Residue").state).toBe("no");
  });

  it("lets Scattered Fragments support a skill that creates Fragments, and not Spark", () => {
    expect(supportOf("Scattered Fragments")).toMatchObject({ craftingLevel: 5, isLineage: false, allowedTypes: ["Fragment"] });
    expect(partsWith("Fragment")).toContain("Freezing Trap");
    expect(can("Freezing Trap", "Scattered Fragments").state).toBe("yes");
    expect(can("SkillGemSpark", "Scattered Fragments").state).toBe("no");
  });

  it("does not know their category, because Path of Building has no record of them", () => {
    for (const name of ["Toxic Residue", "Scattered Fragments"]) {
      expect(supportOf(name).categories, name).toBeNull();
      expect(categoryOfPair(supportOf(name), supportOf("Hourglass")), name).toMatchObject({ state: "not known", label: "UNVERIFIED" });
    }
  });
});

describe("the acceptance checks of phase 4.1D", () => {
  it("1: needs Hourglass before Second Wind II", () => {
    expect(can("Ice Nova", "Second Wind II").state).toBe("no");
    const both = can("Ice Nova", "Second Wind II", "Hourglass");
    expect(both.state).toBe("yes");
    expect(both.reason).toContain("Order: Hourglass, then Second Wind II.");
  });

  it("2: refuses Expanse with Burst Nova for Fireball and names both", () => {
    const both = can("Fireball", "Expanse", "Burst Nova");
    expect(both.state).toBe("no");
    expect([...both.supportIds].sort()).toEqual([supportOf("Expanse").id, supportOf("Burst Nova").id].sort());
    expect(both.reason).toMatch(/Burst Nova.*Expanse/);
    expect([can("Fireball", "Expanse").state, can("Fireball", "Burst Nova").state]).toEqual(["yes", "yes"]);
  });

  it("3 and 4: uses the types, and keeps the category separate", () => {
    expect(can("SkillGemSpark", "Burst Nova").state).toBe("yes");
    expect(can("Lightning Arrow", "Spell Echo").state).toBe("no");
    const rapid = setup("Lightning Arrow", "Rapid Attacks I", "Rapid Attacks II");
    expect([checkOf("Can support", [rapid]).state, checkOf("Category", [rapid]).state]).toEqual(["yes", "no"]);
  });

  it("5 and 6: gives the category answers", () => {
    const pair = (a: string, b: string): { state: State; label: string } => categoryOfPair(supportOf(a), supportOf(b));
    expect(pair("Eternal Flame I", "Inferno")).toMatchObject({ state: "yes", label: "VERIFIED DATA" });
    expect(pair("Expanse", "Magnified Area I").state).toBe("no");
    expect(pair("Break Endurance", "Armour Break II").state).toBe("no");
    expect(pair("Break Posture", "Armour Break II")).toMatchObject({ state: "yes", label: "VERIFIED DATA" });
    const decay = setup("Essence Drain", "Decay", "Chaos Attunement");
    expect(checkOf("Can support", [decay]).state).toBe("yes");
    expect(checkOf("Category", [decay])).toMatchObject({ state: "yes", label: "COMMUNITY EVIDENCE" });
    expect(checkOf("Category", [setup("Essence Drain", "Decay", "Decay")]).state).toBe("no");
    const missing = records.find(({ categories }) => categories === null)!;
    expect(categoryOfPair(missing, supportOf("Hourglass"))).toMatchObject({ state: "not known", label: "UNVERIFIED" });
  });

  it("7: limits the copies in two skills", () => {
    const two = (name: string): SkillSetup[] => [setup("Boneshatter", name), setup("Ice Nova", name)];
    expect(checkOf("Lineage copy", two("Uhtred's Omen")).state).toBe("no");
    expect(checkOf("Lineage copy", two("Rapid Attacks I")).state).toBe("yes");
    expect(checkOf("Global benefit copy", two("Rapid Attacks I")).state).toBe("yes");
    expect(checkOf("Global benefit copy", two("Clarity I")).state).toBe("no");
    expect(checkOf("Global benefit copy", two("Healing Runes")).state).toBe("not known");
  });

  it("8: uses the character level for the Kalguuran supports", () => {
    const two = [setup("Boneshatter", "Concussive Runes"), setup("Ice Nova", "Scouring Flame")];
    const mixed = [setup("Boneshatter", "Concussive Runes"), setup("Ice Nova", "Styrn's Ferocity")];
    const state = (setups: SkillSetup[], level?: number): State => checkOf("Kalguuran limit", setups, level === undefined ? {} : { level }).state;
    expect([state(two, 16), state(two, 17), state(two)]).toEqual(["no", "yes", "not known"]);
    expect([state(mixed, 16), state(mixed, 17), state(mixed)]).toEqual(["not known", "yes", "not known"]);
  });

  it("9: adds the attribute requirements", () => {
    const names = (attribute: "Strength" | "Dexterity"): string[] => records.filter(({ weights }) => weights[attribute] === 100).map(({ id }) => id);
    const setups = [setup("Boneshatter", ...names("Strength").slice(0, 3)), setup("Lightning Arrow", names("Dexterity")[0]!)];
    const check = (character: Character): Check => checkOf("Attribute requirement", setups, character);
    expect(check({})).toMatchObject({ state: "not known" });
    expect(check({}).reason).toContain("15 Strength and 5 Dexterity");
    expect(check({ Strength: 14, Dexterity: 5 }).state).toBe("no");
    expect(check({ Strength: 15, Dexterity: 5 }).state).toBe("yes");
  });

  it("10: knows what can be obtained", () => {
    expect(canBeObtained(supportOf("Alignment I"))).toMatchObject({ state: "no", source: "Patch notes 1.0.0, line 2279" });
    expect(supportOf("Alignment I").craftingLevel).toBeGreaterThan(0);
    expect(canBeObtained(supportOf("Frantic Rapid Attacks"))).toMatchObject({ state: "not known", source: "Patch notes 1.0.0, lines 2581 and 2583" });
    expect(canBeObtained(supportOf("Rapid Attacks I")).state).toBe("yes");
    expect(canBeObtained(supportOf("Fist Of Kalguur"))).toMatchObject({ state: "yes", label: "COMMUNITY EVIDENCE" });
    expect(canBeObtained(supportOf("SupportGemElementalPenetration")).state).toBe("yes");
    expect(canBeObtained(supportOf("Styrn's Ferocity")).state).toBe("not known");
  });

  it("11: gives the answers for the Minions", () => {
    expect(can("Ancestral Spirits", "Living Lightning I")).toMatchObject({ state: "no", label: "VERIFIED DATA" });
    const cooldown = supportOf("Cooldown Recovery I");
    const needsMinions = skills.map((skill) => typedSkill(skill, entries)).filter(({ parts }) => canSupportSet(parts, [cooldown]).state !== "yes" && canSupportSet(parts, [{ ...cooldown, minions: { state: "yes" } }]).state === "yes");
    expect(needsMinions.length).toBeGreaterThan(0);
    for (const skill of needsMinions) expect(canSupport(skill, [cooldown]).state, skill.name).toBe("no");
    expect(can("Raise Zombie", "Ambrosia I").state).toBe("no");
    expect(can("Raise Zombie", "Ambrosia I").reason).toContain("you use yourself");
    expect(can("Ancestral Spirits", "Barbs I")).toMatchObject({ state: "not known", label: "UNVERIFIED" });
    expect(can("Ancestral Spirits", "Bone Shrapnel")).toMatchObject({ state: "yes", label: "COMMUNITY EVIDENCE" });
  });

  it("12 and 13: applies the damage changes and the stops of the supports", () => {
    expect(statesOf(ailmentFacts(skillInput(skillOf("Boneshatter"), entries)))).toEqual({});
    expect(caused("Boneshatter")).toEqual({});
    expect(caused("Boneshatter", "Cold Attunement")).toEqual({ Freeze: "yes", Chill: "yes" });
    expect(caused("Boneshatter", "Cold Attunement", "Biting Frost I")).toEqual({ Chill: "yes" });
    expect(caused("Lightning Arrow").Shock).toBe("yes");
    expect(after("Lightning Arrow", "Pure Brutality").facts!.ailments.Shock.state).toBe("no");
  });

  it("18: gives the same result for each order of the supports", () => {
    const names = ["Hourglass", "Second Wind II", "Cold Attunement", "Biting Frost I"];
    const expected = checkSetups([setup("Ice Nova", ...names)], { level: 20 });
    expect(checkSetups([setup("Ice Nova", ...[...names].reverse())], { level: 20 })).toEqual(expected);
    expect(after("Ice Nova", ...[...names].reverse())).toEqual(after("Ice Nova", ...names));
  });

  it("agrees with the second function for a fixed sample of real skills and supports", () => {
    const random = seeded(7);
    const typed = skills.map((skill) => typedSkill(skill, entries)).filter(({ parts }) => parts.length > 0 && parts.every(({ types }) => types !== null));
    const seen = new Set<State>();
    for (let n = 0; n < 300; n += 1) {
      const { name, parts } = typed[random(typed.length)]!;
      const alone = records.filter((record) => canSupportSet(parts, [record]).state !== "no" || record.addedTypes.length > 0);
      if (alone.length === 0) continue;
      const supports = [...new Set(Array.from({ length: 2 + random(3) }, () => alone[random(alone.length)]!))];
      const { state, order } = canSupportSet(parts, supports);
      expect({ state, order }, `${name}: ${supports.map((one) => one.name).join(", ")}`).toEqual(referenceSet(parts, supports));
      seen.add(state);
    }
    expect([...seen].sort()).toEqual(["no", "not known", "yes"]);
  });
});

describe("the ailments of a skill with its supports", () => {
  it("gives no facts when the supports cannot support the skill", () => {
    expect(after("Lightning Arrow", "Spell Echo")).toMatchObject({ facts: null, canSupport: { state: "no" } });
    expect(after("Ancestral Spirits", "Barbs I")).toMatchObject({ facts: null, canSupport: { state: "not known" } });
  });

  it("removes damage after all gains", () => {
    expect(caused("Boneshatter", "Cold Attunement", "Pure Brutality")).toEqual({});
    expect(caused("Lightning Arrow", "Lightning Attunement", "Pure Brutality")).toEqual({});
  });

  it("stops all Elemental Ailments", () => {
    expect(caused("Boneshatter", "Cold Attunement", "Elemental Focus")).toEqual({});
    expect(caused("Lightning Arrow", "Elemental Focus")).toEqual({});
  });

  it("changes each gain to Cold for Embitter", () => {
    expect(caused("Boneshatter", "Fire Attunement")).toEqual({ Ignite: "yes" });
    expect(caused("Boneshatter", "Fire Attunement", "Embitter")).toEqual({ Freeze: "yes", Chill: "yes" });
    // The skill converts its own damage. A conversion is not a gain.
    expect(caused("Lightning Arrow", "Embitter").Shock).toBe("yes");
  });

  it("needs the correct damage type for a Poison or Bleeding chance of a support", () => {
    expect(caused("Boneshatter", "Poison I", "Bleed I")).toEqual({ Poison: "yes", Bleeding: "yes" });
    expect(caused("SkillGemSpark", "Poison I", "Bleed I")).toEqual(caused("SkillGemSpark"));
    expect(caused("SkillGemSpark", "Poison I", "Chaos Attunement").Poison).toBe("yes");
    expect(caused("Boneshatter", "Bleed I", "Malady")).toEqual({ Poison: "yes" });
    expect(caused("Boneshatter", "Bleed I", "Bloodlust")).toEqual({});
  });

  it("lets another damage type cause an ailment", () => {
    expect(caused("Lightning Arrow", "Esh's Radiance")).toEqual(caused("Lightning Arrow"));
    expect(caused("Boneshatter", "Chaos Attunement", "Xoph's Pyre")).toEqual({ Ignite: "yes" });
    expect(caused("Boneshatter", "Olroth's Hubris").Freeze).toBe("yes");
  });

  it("names the condition of a support", () => {
    const shots = after("Lightning Arrow", "Immolate").facts!;
    expect(shots.parts[0]!.hits.Fire).toMatchObject({ state: "yes", conditions: ["The target must be Ignited by another source."] });
    expect(shots.ailments.Ignite.state).toBe("no");
    expect(after("Boneshatter", "Verglas").facts!.ailments.Freeze.conditions).toEqual(["You must destroy an Ice Crystal."]);
  });

  it("counts an effect that needs an ailment only when the skill causes this ailment", () => {
    expect(caused("Boneshatter", "Ice Bite I")).toEqual({});
    expect(caused("Boneshatter", "Innervate")).toEqual({});
    // Physical damage Freezes with Olroth's Hubris.
    expect(after("Boneshatter", "Olroth's Hubris", "Ice Bite I").facts!.ailments.Chill.state).toBe("yes");
  });

  it("gives 'not known' for an effect that the data does not settle", () => {
    const { facts } = after("Boneshatter", "Behead I");
    expect(facts!.ailments.Ignite).toMatchObject({ state: "not known", basis: "reviewed" });
    expect(facts!.ailments.Ignite.note).toContain("The Modifier depends on the Monster.");
    expect(caused("Boneshatter", "Behead I", "Elemental Focus")).toEqual({ Poison: "not known", Bleeding: "not known" });
  });

  it("does not lose a stop or removed damage for the Minions", () => {
    const ignite = (...supports: string[]): State | undefined => caused("Raise Zombie", ...supports).Ignite;
    for (const legion of ["Infernal Legion I", "Infernal Legion II", "Infernal Legion III"]) {
      expect(ignite(legion), legion).toBe("yes");
      for (const stop of ["Elemental Focus", "Immolate", "Elemental Confluence", "Pure Brutality"]) expect(ignite(legion, stop), `${legion}, ${stop}`).toBe("not known");
      // Not a stop for Ignite.
      expect(ignite(legion, "Biting Frost II"), legion).toBe("yes");
    }
    expect(caused("Wolf Pack", "Catha's Brilliance").Ignite).toBe("yes");
    for (const stop of ["Elemental Focus", "Pure Brutality", "Brutus' Brain"]) expect(caused("Wolf Pack", "Catha's Brilliance", stop).Ignite, stop).toBe("not known");
    // Elemental Focus is a stop and Pure Brutality removes the damage. Both reach this skill only through its Minions.
    for (const name of ["Elemental Focus", "Pure Brutality"]) {
      expect(can("Raise Zombie", "Infernal Legion I", name).set.parts.get(supportOf(name).id)!.every(({ onlyMinions }) => onlyMinions), name).toBe(true);
    }
    expect(caused("Unearth", "Infernal Legion I", "Elemental Focus").Ignite).toBe("not known");
    // It is not known if Excoriate also supports the Minions of this skill. The text of Flame Pillar says that it does not.
    expect(can("Pounce", "Infernal Legion I", "Excoriate").set.possibleMinionParts.get(supportOf("Excoriate").id)).toEqual(["WolfPounceSummonWolfPlayer"]);
    expect(caused("Pounce", "Infernal Legion I", "Excoriate").Ignite).toBe("not known");
    expect(caused("Pounce", "Infernal Legion I", "Flame Pillar").Ignite).toBe("yes");
  });

  it("does not let a support win over a text or a stat that stops the hits of the skill", () => {
    expect(entries["CobraLashPlayer"]!.stat_sets!.some((item) => item.static!.stats!.some((stat) => stat?.id === "cannot_poison"))).toBe(false);
    expect(after("Cobra Lash", "Poison I").facts!.ailments.Poison).toMatchObject({ state: "no", basis: "reviewed" });
    expect(caused("Cobra Lash", "Bleed I").Bleeding).toBe("yes");
    // The text of Vine Arrow does not stop Poison. It has a normal reviewed "no".
    expect(caused("Vine Arrow", "Poison I").Poison).toBe("yes");
    // Frost Darts: "Cannot cause Freeze buildup or inflict Chill".
    expect(caused("Frost Darts", "Biting Frost II").Chill).toBeUndefined();
    expect(caused("Boneshatter", "Biting Frost II").Chill).toBe("yes");
  });

  it("lets Incision cause Bleeding, but not for the hits that Bleed IV supports", () => {
    expect(after("Boneshatter", "Incision").facts!.ailments.Bleeding).toMatchObject({ state: "yes", conditions: ["The target must have Incision from an earlier Hit."] });
    // The hits of this skill deal no Physical damage.
    expect(caused("Frozen Locus", "Incision").Bleeding).toBeUndefined();
    expect(caused("Boneshatter", "Bleed IV")).toEqual({});
    expect(caused("Boneshatter", "Incision", "Bleed IV")).toEqual({});
  });

  it("does not move the chance of Incision to Poison with Malady", () => {
    const { ailments } = after("Boneshatter", "Incision", "Malady").facts!;
    expect(ailments.Poison.state).toBe("no");
    expect(ailments.Bleeding).toMatchObject({ state: "yes", conditions: ["The target must have Incision from an earlier Hit."] });
    // "Supported Skills cannot inflict Bleeding" stops the hits that Bleed IV supports, thus also a Bleeding from Incision.
    expect(caused("Boneshatter", "Bleed IV", "Malady")).toEqual({});
    // A real base chance still moves.
    expect(caused("Boneshatter", "Bleed I", "Incision", "Malady")).toEqual({ Poison: "yes", Bleeding: "yes" });
    expect(caused("Boneshatter", "Poison I", "Malady")).toEqual({ Bleeding: "yes" });
  });

  it("removes the hits of the Ice Crystals for Hoarfrost, and keeps the Chill", () => {
    const hoarfrost = supportOf("Hoarfrost");
    const supported = skills.filter((skill) => canSupportSet(typedSkill(skill, entries).parts, [hoarfrost]).state === "yes").map(({ displayName }) => displayName);
    // Grim Pillars: the spears that hit are also Ice Crystals, and the data does not show if they still hit.
    const freeze: Record<string, State> = { "Frozen Locus": "no", "Frost Wall": "no", "Midnight Zenith": "no", "Glacial Bolt": "yes", "Fangs of Agnar": "yes", "Grim Pillars": "not known" };
    expect(supported.sort()).toEqual(Object.keys(freeze).sort());
    for (const [name, state] of Object.entries(freeze)) {
      expect(caused(name).Freeze, name).toBe("yes");
      const { ailments, parts } = after(name, "Hoarfrost").facts!;
      expect(ailments.Freeze.state, name).toBe(state);
      expect(ailments.Chill, name).toMatchObject({ state: "yes", conditions: [] });
      if (state === "no") expect(parts.flatMap(({ hits }) => Object.values(hits)).every((hit) => hit.state === "no"), name).toBe(true);
    }
    expect(after("Grim Pillars", "Hoarfrost").facts!.ailments.Freeze.note).toContain("The spears that hit are Ice Crystals.");
    expect(caused("Frozen Locus", "Hoarfrost", "Elemental Focus")).toEqual({});
  });

  it("blocks an effect when a different support, or the skill, makes its condition impossible", () => {
    const condition = ["The skill must consume a Frenzy Charge."];
    for (const name of ["Blade Plunge", "Earthrend", "Rain of Steel", "SkillGemTriggeredBuriedBladeFromFrenzyCharge", "Blades of the Blackguard"]) {
      const quench = after(name, "Quench").facts!.ailments;
      for (const ailment of ["Freeze", "Chill"] as const) expect(quench[ailment], name).toMatchObject({ state: "yes", conditions: condition });
      const pair = after(name, "Quench", "Charge Inhibitor").facts;
      expect(pair, name).toEqual(after(name, "Charge Inhibitor").facts);
      expect(pair, name).toEqual(after(name, "Charge Inhibitor", "Quench").facts);
      expect(statesOf(pair!), name).toEqual(caused(name));
    }
    // Charge Inhibitor cannot support a Persistent part, so Quench still has its effect there.
    const made = (...parts: { id: string; types: string[]; stats?: string[] }[]) => ({
      typed: { id: "made", name: "Made", parts: parts.map(({ id, types }) => ({ id, types, minionTypes: [] })) },
      input: { id: "made", parts: parts.map(({ id, types, stats = [] }) => ({ id, entry: { active_skill: { types }, stat_sets: [{ static: { stats: ["main_hand_weapon_minimum_physical_damage", ...stats].map((stat) => ({ id: stat, value: 1 })) } }] } })) },
    });
    const blade = ["Attack", "Hit", "BuriedBlade"];
    const two = made({ id: "one", types: blade }, { id: "two", types: [...blade, "Persistent"] });
    const partsOf = (...names: string[]): string[] => factsWithSupports(two.input, two.typed, names.map(supportOf)).facts!.ailments.Freeze.parts;
    expect(partsOf("Quench")).toEqual(["one", "two"]);
    expect(partsOf("Quench", "Charge Inhibitor")).toEqual(["two"]);
    expect(partsOf("Charge Inhibitor", "Quench")).toEqual(["two"]);
    // The skill itself can have the stat.
    const own = made({ id: "one", types: blade, stats: ["cannot_consume_power_frenzy_endurance_charges"] });
    expect(statesOf(factsWithSupports(own.input, own.typed, [supportOf("Quench")]).facts!)).toEqual({});
  });

  it("gives no Physical damage from Overpowering Fury when the skill cannot Heavy Stun", () => {
    // All the Physical damage of this skill converts to Cold.
    expect(after("Frozen Locus", "Overpowering Fury", "Bleed I").facts!.ailments.Bleeding).toMatchObject({ state: "yes", conditions: ["The skill must first Heavily Stun a target."] });
    for (const name of ["Brink I", "Brink II", "Pin", "Pin II", "Pin III"]) {
      expect(caused("Frozen Locus", "Overpowering Fury", "Bleed I", name).Bleeding, name).toBeUndefined();
      expect(caused("Frozen Locus", name, "Bleed I", "Overpowering Fury").Bleeding, name).toBeUndefined();
    }
    // Pin does not support the Warcry part, but this part does not hit. Brink I does not support the projectile part, and this part hits.
    expect(caused("Ancestral Cry", "Overpowering Fury", "Bleed I", "Pin").Bleeding).toBeUndefined();
    expect(caused("Ancestral Cry", "Overpowering Fury", "Bleed I", "Brink I").Bleeding).toBe("yes");
  });

  it("does not count the Volatility buff, because the game does not have it now", () => {
    const relating = records.filter(({ texts, stats }) => /\bVolatility\b/.test(texts.join(" ")) || [...stats.keys()].some((stat) => /volatility|instability_on/.test(stat)));
    expect(relating.map(({ name }) => name).sort()).toEqual(["Volatile Power", "Volatility"]);
    for (const { id, name } of relating) {
      expect(canBeObtained(supportOf(id)).state, name).toBe("no");
      expect(canBeObtained(supportOf(id)).source, name).toContain("1102");
      expect(caused("Boneshatter", id, "Poison I"), name).toEqual({ Poison: "yes" });
      expect(caused("SkillGemSpark", id, "Poison I"), name).toEqual(caused("SkillGemSpark"));
    }
  });

  it("does not change the hits of a skill that a support supports only through its Minions", () => {
    const unearth = can("Unearth", "Bone Shrapnel");
    const attackOnly = records.filter((record) => record.minions.state === "yes" && [...record.stats].some(([stat, value]) => changesOfStat(stat, value).length > 0)
      && canSupport(typedSkill(skillOf("Unearth"), entries), [record]).set.parts.get(record.id)?.every(({ onlyMinions }) => onlyMinions));
    expect(unearth.state).not.toBe("no");
    for (const { id } of attackOnly) expect(caused("Unearth", id), id).toEqual(caused("Unearth"));
  });

  it("does not know if a support can support the skill when its text asks for more than its types", () => {
    for (const name of ["Sharpened Blades", "Wind Blades", "Frenzied Slicing"]) {
      expect(can("Boneshatter", name), name).toMatchObject({ state: "not known", label: "UNVERIFIED", supportIds: [supportOf(name).id] });
      expect(can("Boneshatter", name).reason).toContain("Bladed weapon");
      expect(can("Boneshatter", name).set.state, name).toBe("yes");
      expect(can("Fireball", name).state, name).toBe("no");
    }
    expect(after("Boneshatter", "Sharpened Blades").facts).toBeNull();
    // A second support does not hide the limit.
    expect(can("Boneshatter", "Brutality I", "Sharpened Blades")).toMatchObject({ state: "not known", supportIds: [supportOf("Sharpened Blades").id] });

    // The type of the skill can prove the text.
    expect(can("Fireball", "Arbiter's Ignition")).toMatchObject({ state: "yes", label: "VERIFIED DATA" });
    expect(can("Ice Nova", "Arbiter's Ignition").state).toBe("not known");
    expect(can("Ice Nova", "Arbiter's Ignition").reason).toContain("Fire Spell");
    expect(can("Boneshatter", "Arbiter's Ignition").state).toBe("no");
    expect(can("Lightning Arrow", "Hyrri's Draw").state).toBe("yes");
    expect(can("Lightning Spear", "Hyrri's Draw").state).toBe("not known");
    expect(can("Fireball", "Hyrri's Draw").state).toBe("no");
    for (const [name, hits, other] of [["Considered Casting", "Fireball", "Time Snap"], ["Defy II", "Boneshatter", "Hollow Form"], ["Grounding Rod", "Boneshatter", "Hollow Form"], ["Breachlord's Rift", "Fireball", "Archmage"]] as const) {
      expect(can(hits, name).state, name).toBe("yes");
      expect(can(other, name).state, name).toBe("not known");
      expect(can(other, name).reason, name).toContain("skill that Hits");
    }
    // Only the part of Shockwave Totem that attacks has the type Attack. Heavy Swing and Rage III also support that part.
    const [warrior, shockwave] = ["Ancestral Warrior Totem", "Shockwave Totem"] as const;
    const totems = {
      "Desperation": [warrior, shockwave], "Medved's Felling": [warrior, shockwave], "Unsteady Tempo": [warrior, shockwave], "Unyielding": [warrior, shockwave],
      "Rally": [shockwave], "Combo Finisher I": [shockwave], "Combo Finisher II": [shockwave], "Heavy Swing": [warrior], "Rage III": [warrior],
    };
    for (const [name, limited] of Object.entries(totems)) {
      expect(can("Boneshatter", name).state, name).toBe("yes");
      expect([warrior, shockwave].filter((totem) => can(totem, name).state === "not known"), name).toEqual(limited);
      expect(can(limited[0]!, name).reason, name).toContain("needs a Melee Attack");
    }
    expect(can(shockwave, "Heavy Swing").state).toBe("yes");
    // The types of the Minions can also prove the text.
    expect(can("Skeletal Warrior", "Heavy Swing")).toMatchObject({ state: "yes", label: "COMMUNITY EVIDENCE" });
    expect(can("Boneshatter", "Considered Casting").state).toBe("no");
  });

  it("uses the weapons of the setup for the supports that need a Bladed weapon", () => {
    const withWeapons = (skill: string, name: string, ...weapons: string[]): Check => checkSetups([{ ...setup(skill, name), weapons }]).checks.find(({ rule }) => rule === "Can support")!;
    const bladed = ["One Hand Sword", "Two Hand Sword", "One Hand Axe", "Two Hand Axe", "Dagger"];
    const known = weaponTypes.map(({ id }) => id);
    expect(known).toEqual(expect.arrayContaining(bladed));
    for (const name of ["Sharpened Blades", "Wind Blades", "Frenzied Slicing"]) {
      expect(known.filter((weapon) => withWeapons("SkillGemRendingDash", name, weapon).state === "yes").sort(), name).toEqual([...bladed].sort());
      expect(known.filter((weapon) => withWeapons("SkillGemRendingDash", name, weapon).state === "not known"), name).toEqual([]);
      expect(withWeapons("SkillGemRendingDash", name, "One Hand Sword", "Dagger"), name).toMatchObject({ state: "yes", label: "VERIFIED DATA" });
      const mace = withWeapons("SkillGemRendingDash", name, "One Hand Mace");
      expect(mace, name).toMatchObject({ state: "no", label: "VERIFIED DATA", supportIds: [supportOf(name).id] });
      expect(mace.reason).toContain("These given weapons do not fit: One Hand Mace.");
      expect(withWeapons("SkillGemRendingDash", name, "One Hand Mace", "Wand").state, name).toBe("no");
      expect(withWeapons("SkillGemRendingDash", name, "One Hand Sword", "One Hand Mace"), name).toMatchObject({ state: "not known", label: "UNVERIFIED" });
      expect(withWeapons("SkillGemRendingDash", name).state, name).toBe("not known");
      // The weapon does not repair the types.
      expect(withWeapons("Fireball", name, "Dagger").state, name).toBe("no");
    }
    // "no" is stronger than "not known", and the reason names only its support.
    const both = canSupport(setup("Shockwave Totem").skill, ["Desperation", "Sharpened Blades"].map(supportOf), ["One Hand Mace"]);
    expect(both).toMatchObject({ state: "no", supportIds: [supportOf("Sharpened Blades").id] });
    expect(factsWithSupports(skillInput(skillOf("SkillGemRendingDash"), entries), setup("SkillGemRendingDash").skill, [supportOf("Sharpened Blades")], undefined, undefined, ["Dagger"]).facts).not.toBeNull();
  });

  it("does not change the answer of any other support with a weapon", () => {
    const bladed = ["Sharpened Blades", "Wind Blades", "Frenzied Slicing"];
    const others = records.filter(({ name }) => !bladed.includes(name));
    for (const skill of ["SkillGemRendingDash", "Fireball", "Shockwave Totem"].map((name) => setup(name).skill)) {
      for (const record of others) {
        const without = canSupport(skill, [record]);
        for (const weapon of ["Two Hand Sword", "One Hand Mace"]) expect(canSupport(skill, [record], [weapon]), `${skill.name}: ${record.id}`).toEqual(without);
      }
    }
  });

  it("does not know if Sin's Lament adds Cold to projectiles that cannot Fork", () => {
    // The projectiles of Cluster Trap have the stat. Its explosion is not a projectile and does not have it.
    for (const name of ["Explosive Grenade", "Shield Throw", "Cluster Trap"]) {
      const { facts } = after(name, "Sin's Lament");
      expect(facts!.ailments.Chill, name).toMatchObject({ state: "not known", note: expect.stringContaining("cannot Fork") });
      expect(facts!.parts.some(({ hits }) => hits.Cold.state === "not known"), name).toBe(true);
    }
    expect(caused("Explosive Grenade").Chill).toBeUndefined();
    // Fireball does not have the stat. Lightning Spear also has projectiles without it.
    for (const name of ["Fireball", "Lightning Spear"]) {
      expect(after(name, "Sin's Lament").facts!.ailments.Chill, name).toMatchObject({ state: "yes", conditions: expect.arrayContaining(["The projectile must first Fork from a Frozen enemy."]) });
    }
  });

  it("has a result for each damage support with a skill that it supports", () => {
    const typed = skills.map((skill) => ({ skill, type: typedSkill(skill, entries) }));
    // The weapon decides for Sharpened Blades, so it has no "yes" for a skill.
    const noYes = TEXT_LIMIT_DECISIONS.filter(({ provenBy }) => provenBy === undefined).map(({ supportId }) => supportId);
    for (const { supportId, name } of DAMAGE_CHANGE_DECISIONS.filter((entry) => !noYes.includes(entry.supportId))) {
      const record = records.find(({ id }) => id === supportId)!;
      const found = typed.find(({ type }) => canSupport(type, [record]).state === "yes");
      expect(found, name).toBeDefined();
      expect(factsWithSupports(skillInput(found!.skill, entries), found!.type, [record]).facts, name).not.toBeNull();
    }
  });
});

describe("the command-line tool", () => {
  const run = (...argv: string[]): string => report(argv, () => ({ skills, weaponTypes, entries, records }));
  it("shows one line for each check, the ailments and the last line", () => {
    const lines = run("--skill", "Boneshatter", "--with", "Cold Attunement, Biting Frost I", "--sockets", "2", "--level", "20", "--int", "10").trimEnd().split("\n");
    const place = lines.indexOf("");
    expect(lines.slice(0, place).map((line) => /^(yes|no|not known) +([A-Z][a-z]+(?: [a-z]+)*)/.exec(line)?.slice(1))).toEqual([
      ["yes", "Can support"], ["yes", "Category"], ["yes", "Sockets"], ["yes", "Lineage copy"], ["yes", "Global benefit copy"], ["yes", "Kalguuran limit"], ["yes", "Attribute requirement"], ["yes", "Can be obtained"], ["yes", "Can be obtained"],
    ]);
    expect(lines).toContain("  Freeze   no  ->  no");
    expect(lines).toContain("  Chill    no  ->  yes");
    expect(lines.at(-1)).toBe(LAST_LINE);
    expect(LAST_LINE).toBe("Only these rules were checked. This is not a check of a complete build.");
  });

  it("accepts more than one skill, and shows no facts when a support cannot support the skill", () => {
    const text = run("--", "--skill", "Lightning Arrow", "--with", "Spell Echo", "--skill", "Ice Nova");
    expect(text).toContain('not given, because "Can support" is "no"');
    expect(text).toContain("Ailments of Ice Nova");
  });

  it("stops for a name with more than one record and lists the IDs", () => {
    expect(() => run("--skill", "Spark")).toThrow(/More than one skill has the name "Spark".*\n.*SkillGemUniqueEarthboundTriggeredSpark\n.*Gems\/SkillGemSpark/);
    expect(() => run("--skill", "Ice Nova", "--with", "Elemental Penetration")).toThrow(/More than one support .*(\n.*){4}/);
    expect(() => run("--skill", "Ice Nova", "--with", "Hour")).toThrow('No support has the name or the ID "Hour"');
  });

  it("stops for wrong arguments", () => {
    expect(() => readArguments([])).toThrow("Usage");
    expect(() => readArguments(["--with", "Hourglass"])).toThrow("--with must come after --skill");
    expect(() => readArguments(["--skill"])).toThrow("--skill needs a value");
    expect(() => readArguments(["--skill", "A", "--level", "x"])).toThrow('--level needs a whole number, not "x"');
    expect(() => readArguments(["--skil", "A"])).toThrow('Unknown option "--skil"');
    expect(() => run("--skill", "Ice Nova", "--level", "0")).toThrow("The character level must be 1 to 100, not 0");
    expect(() => run("--skill", "Ice Nova", "--sockets", "6")).toThrow("must be 0 to 5, not 6");
  });

  it("accepts each single option only one time", () => {
    for (const option of ["--level", "--str", "--dex", "--int"]) {
      expect(() => readArguments(["--skill", "A", option, "5", option, "0"]), option).toThrow(`${option} can occur only one time`);
      expect(() => readArguments(["--skill", "A", option, "5", "--skill", "B", option, "5"]), option).toThrow(`${option} can occur only one time`);
    }
    expect(readArguments(["--skill", "A", "--with", "x", "--with", "y,z", "--skill", "B"]).requests).toEqual([{ skill: "A", supports: ["x", "y", "z"], weapons: [] }, { skill: "B", supports: [], weapons: [] }]);
  });

  it("uses --weapon for the skill before it, and stops for an unknown name", () => {
    const states = (...argv: string[]): string[] => run(...argv).split("\n").filter((line) => line.includes("Can support (")).map((line) => line.slice(0, 9).trim());
    const dash = ["--skill", "SkillGemRendingDash", "--with", "Sharpened Blades"];
    expect(states(...dash)).toEqual(["not known"]);
    expect(states(...dash, "--weapon", "Two Hand Sword", ...dash)).toEqual(["yes", "not known"]);
    expect(states(...dash, "--weapon", "Two Hand Mace")).toEqual(["no"]);
    expect(states(...dash, "--weapon", "Dagger, one hand maces")).toEqual(["not known"]);
    expect(states(...dash, "--weapon", "Dagger", "--weapon", "One Hand Sword")).toEqual(["yes"]);
    // The ailments use the same weapon.
    expect(run(...dash)).toContain('is not given, because "Can support" is "not known"');
    expect(run(...dash, "--weapon", "Dagger")).not.toContain("is not given, because");
    expect(() => run(...dash, "--weapon", "Dagger,Swrod")).toThrow('No weapon has the name or the ID "Swrod"');
    expect(() => readArguments(["--weapon", "Dagger", "--skill", "A"])).toThrow("--weapon must come after --skill");
  });

  it("uses --sockets for the skill before it", () => {
    const states = (...argv: string[]): string[] => run(...argv).split("\n").filter((line) => line.includes("Sockets (")).map((line) => line.slice(0, 9).trim());
    const [nova, bone] = [["--skill", "Ice Nova", "--with", "Hourglass,Second Wind II"], ["--skill", "Boneshatter", "--with", "Cold Attunement"]];
    expect(states(...nova, "--sockets", "1", ...bone, "--sockets", "2")).toEqual(["no", "yes"]);
    expect(states(...nova, "--sockets", "2", ...bone, "--sockets", "0")).toEqual(["yes", "no"]);
    // A skill with no --sockets does not use the number of a different skill.
    expect(states(...nova, ...bone, "--sockets", "1")).toEqual(["not known", "yes"]);
    expect(() => readArguments(["--skill", "A", "--sockets", "0", "--with", "x", "--sockets", "2"])).toThrow("--sockets can occur only one time for each --skill");
    expect(() => readArguments(["--sockets", "1", "--skill", "A"])).toThrow("--sockets must come after --skill");
    expect(() => readArguments([])).toThrow("--with, --weapon and --sockets belong to the --skill before them.");
  });
});
