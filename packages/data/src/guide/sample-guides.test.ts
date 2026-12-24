// The sample guides with the pinned data. All these tests are in one file, because the data loads one time for each file.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { makeFilters } from "../blueprint/filters.js";
import { loadCampaignSources } from "../campaign/campaign.js";
import { typedSkill } from "../mechanics/load-supports.js";
import { RULES, checkSetups, type SkillSetup, type SupportRecord } from "../mechanics/supports.js";
import { buildObjects } from "../objects/build.js";
import { loadInherentOffHandGrants, loadItemGrants, loadWeaponLists, loadWeaponRequirements } from "../rank/load-ranking-data.js";
import { loadPoe2dbRequirements } from "../rank/weapons.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { sampleGuideSchema, type SampleGuide, type SampleSupport } from "./sample-guide-schema.js";
import { buildSampleGuides, loadSampleGuideData, type SampleGuideData } from "./sample-guides.js";
import { REVIEWED_SUPPORTS, SAMPLES, type ReviewedSupport, type SampleInput, type SupportPair } from "./samples.js";

// The real rules, with a record of each call.
vi.mock("../mechanics/supports.js", async (load) => {
  const real = await load<typeof import("../mechanics/supports.js")>();
  return { ...real, checkSetups: vi.fn(real.checkSetups) };
});

let data: SampleGuideData;
let guides: SampleGuide[];

beforeAll(() => {
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  const objects = buildObjects(set);
  const { weaponData } = makeFilters(objects, {
    negated: new Map(),
    weaponRequirements: loadWeaponRequirements(set),
    weaponLists: loadWeaponLists(set),
    itemGrants: loadItemGrants(set, new Set(objects.weaponTypes.map(({ id }) => id))),
    poe2dbRequirements: loadPoe2dbRequirements(objects),
    inherentOffHandGrants: loadInherentOffHandGrants(set),
  });
  data = loadSampleGuideData(set, objects, weaponData, loadCampaignSources(set));
  guides = buildSampleGuides(data);
}, 60_000);

const inputOf = (id: string): SampleInput => structuredClone(SAMPLES.find((sample) => sample.id === id)!) as SampleInput;
const actOf = (id: string, act: number): SampleGuide["acts"][number] => guides.find((guide) => guide.id === id)!.acts.find((one) => one.act === act)!;
const supportsOf = (guide: SampleGuide): SampleSupport[] => guide.acts.flatMap(({ skills }) => skills.flatMap(({ supports }) => supports.flatMap(({ first, alternative }) => [first, alternative])));
const recordOf = (name: string): SupportRecord => {
  const found = data.supports.filter((record) => record.name === name);
  if (found.length !== 1) throw new Error(`${found.length} supports have the name "${name}"`);
  return found[0]!;
};

describe("the samples with the pinned data", () => {
  it("has the skills and supports of decision 2, and obeys the page schema", () => {
    const rows = guides.flatMap((guide) => guide.acts.flatMap(({ act, skills }) => skills.map(({ name, supports }) => [guide.name, act, name, ...supports.map(({ first, alternative }) => `${first.name} / ${alternative.name}`)])));
    expect(rows).toEqual([
      ["Sorceress with Spark", 1, "Spark", "Arcane Surge / Unleash", "Controlled Destruction / Chain I"],
      ["Sorceress with Spark", 1, "Flame Wall", "Prolonged Duration I / Efficiency I", "Rapid Casting I / Fortress I"],
      ["Sorceress with Spark", 2, "Spark", "Considered Casting / Unleash", "Living Lightning I / Chain I"],
      ["Sorceress with Spark", 2, "Orb of Storms", "Overabundance I / Hourglass", "Lightning Attunement / Magnified Area I"],
      ["Duelist with Cyclone", 1, "Bloodied Blade", "Rapid Attacks I / Vampirism", "Brutality I / Impaling Blade I"],
      ["Duelist with Cyclone", 1, "Earthrend", "Upheaval / Galvanising Blades I", "Magnified Area I / Execute I"],
      ["Duelist with Cyclone", 2, "Cyclone", "Brutality II / Momentum", "Magnified Area I / Concentrated Area"],
      ["Duelist with Cyclone", 2, "Rending Dash", "Sharpened Blades / Dismember I", "Magnified Area I / Second Wind I"],
    ]);
    expect(guides.map(({ characterClass, weapon }) => [characterClass, weapon])).toEqual([["Sorceress", null], ["Duelist", "Two Hand Sword"]]);
    for (const guide of guides) expect(sampleGuideSchema.parse(guide)).toEqual(guide);
  });

  it("gets the expected state of each rule in the 16 combinations of each act", () => {
    // This does not use the check of the build. It makes the combinations a second time from the input.
    const expected = RULES.map((rule) => [rule, rule === "Attribute requirement" ? "not known" : "yes"]);
    const namesOf = (setups: readonly SkillSetup[]): string => setups.map(({ skill, supports }) => [skill.id, ...supports.map(({ id }) => id)].join(" ")).join(" + ");
    vi.mocked(checkSetups).mockClear();
    buildSampleGuides(data);
    const checkedByBuild = vi.mocked(checkSetups).mock.calls.map(([setups]) => namesOf(setups));
    const combinations: string[] = [];
    for (const sample of SAMPLES) for (const { skills: [one, two] } of sample.acts) {
      for (let bits = 0; bits < 16; bits++) {
        const pick = (pair: SupportPair, bit: number): SupportRecord => data.supports.find(({ id }) => id === pair[(bits >> bit) & 1])!;
        const setups = [one, two].map((input, place) => ({
          skill: typedSkill(data.objects.skills.find(({ id }) => id === input.id)!, data.entries),
          supports: input.supports.map((pair, slot) => pick(pair, place * 2 + slot)),
          sockets: 2,
          ...(sample.weapon === null ? {} : { weapons: [sample.weapon] }),
        }));
        // Some rules give one answer for each skill or support.
        const { checks } = checkSetups(setups);
        expect(RULES.map((rule) => [rule, ...new Set(checks.filter((check) => check.rule === rule).map(({ state }) => state))])).toEqual(expected);
        combinations.push(namesOf(setups));
      }
    }
    expect(new Set(combinations).size).toBe(64);
    // The build checks each of the 64 combinations one time, and no other.
    expect(checkedByBuild.sort()).toEqual(combinations.sort());
    for (const guide of guides) for (const { checks } of guide.acts) expect(checks.map(({ rule, state }) => [rule, state])).toEqual(expected);
  });

  it("gives the attribute needs of the first choices, as the rule does", () => {
    for (const sample of SAMPLES) for (const { act, skills } of sample.acts) {
      const setups = skills.map(({ id, supports }) => ({ skill: typedSkill(data.objects.skills.find((skill) => skill.id === id)!, data.entries), supports: supports.map(([first]) => data.supports.find((record) => record.id === first)!) }));
      const { reason } = checkSetups(setups).checks.find(({ rule }) => rule === "Attribute requirement")!;
      const { text } = actOf(sample.id, act).checks.find(({ rule }) => rule === "Attribute requirement")!;
      const needs = text.match(/(at least )?\d+ (Strength|Dexterity|Intelligence)/g)!;
      expect(needs.length).toBeGreaterThan(0);
      for (const need of needs) expect(reason).toContain(need);
    }
  });

  it("has a reviewed list with the 27 supports of the samples and no other", () => {
    expect(REVIEWED_SUPPORTS).toHaveLength(27);
    const used = new Set(guides.flatMap(supportsOf).map(({ id }) => id));
    expect(REVIEWED_SUPPORTS.map(({ supportId }) => supportId).sort()).toEqual([...used].sort());
    for (const { supportId, name } of REVIEWED_SUPPORTS) expect(data.supports.find(({ id }) => id === supportId)?.name).toBe(name);
  });

  it("shows the cost multiplier of the data as a cost", () => {
    const multipliers = Object.fromEntries(guides.flatMap(supportsOf).flatMap(({ name, costs }) => costs.filter((cost) => cost.startsWith("Cost multiplier")).map((cost) => [name, cost])));
    const expected = {
      "Brutality I": 120, "Brutality II": 120, "Considered Casting": 115, "Execute I": 110, "Galvanising Blades I": 130, "Impaling Blade I": 110, "Magnified Area I": 130,
      Momentum: 120, "Prolonged Duration I": 120, "Second Wind I": 150, Unleash: 150, Vampirism: 120,
    };
    expect(multipliers).toEqual(Object.fromEntries(Object.entries(expected).map(([name, value]) => [name, `Cost multiplier: ${value}%`])));
  });

  it("says why Bloodied Blade is temporary, and what changes in Act 2", () => {
    const [blade, earthrend] = actOf("cyclone", 1).skills;
    expect(blade!.temporary).toBe("Bloodied Blade is a temporary main skill. Cyclone needs gem level 7, which has item level 23. Act 1 ends at area level 15 (VERIFIED DATA, RePoE). Cyclone replaces Bloodied Blade in Act 2, when gem level 7 is available.");
    expect(earthrend!.temporary).toBeNull();
    expect(actOf("cyclone", 1).changes).toBeNull();
    expect(actOf("cyclone", 2).changes).toMatchObject({ newSkills: ["Cyclone", "Rending Dash"], removedSkills: ["Bloodied Blade", "Earthrend"] });
    expect(actOf("spark", 2).changes).toEqual({
      newSkills: ["Orb of Storms"],
      removedSkills: ["Flame Wall"],
      removedSupports: ["Arcane Surge", "Controlled Destruction", "Prolonged Duration I", "Efficiency I", "Rapid Casting I", "Fortress I"],
    });
    // Magnified Area I is in both acts.
    expect(actOf("cyclone", 2).changes!.removedSupports).not.toContain("Magnified Area I");
  });

  it("has a description for each skill, and no link marks", () => {
    for (const guide of guides) for (const { skills } of guide.acts) for (const { descriptions } of skills) expect(descriptions.length).toBeGreaterThan(0);
    expect(JSON.stringify(guides)).not.toMatch(/\[[A-Za-z]+(\||\])/);
  });
});

describe("the build stops for a wrong sample", () => {
  type Change = (sample: SampleInput & { acts: any }) => void;
  const build = (id: string, change: Change, changed: { data?: Partial<SampleGuideData>; reviewed?: readonly ReviewedSupport[] } = {}): (() => SampleGuide[]) => {
    const sample = inputOf(id);
    change(sample as never);
    return () => buildSampleGuides({ ...data, ...changed.data }, [sample], changed.reviewed ?? REVIEWED_SUPPORTS);
  };
  const same: Change = () => undefined;
  const changeRecord = (name: string, change: Partial<SupportRecord>): { data: Partial<SampleGuideData> } => ({ data: { supports: data.supports.map((record) => (record === recordOf(name) ? { ...record, ...change } : record)) } });
  const changeReview = (name: string, change: Partial<ReviewedSupport>): { reviewed: ReviewedSupport[] } => ({ reviewed: REVIEWED_SUPPORTS.map((entry) => (entry.name === name ? { ...entry, ...change } : entry)) });

  it("does not stop for a sample with no change", () => {
    expect(build("spark", same)()).toEqual([guides[0]]);
    expect(build("cyclone", same)()).toEqual([guides[1]]);
  });

  it("stops for an ID that does not exist", () => {
    expect(build("spark", ({ acts }) => { acts[0].skills[0].supports[0][1] = "Metadata/Items/Gems/NoSupport"; })).toThrow('Sample guide "Sorceress with Spark, Act 1": no support has the ID "Metadata/Items/Gems/NoSupport".');
    expect(build("spark", ({ acts }) => { acts[1].skills[1].id = "Metadata/Items/Gems/NoSkill"; })).toThrow('Sample guide "Sorceress with Spark, Act 2": no skill has the ID "Metadata/Items/Gems/NoSkill".');
    expect(build("cyclone", (sample) => { sample.weapon = "Two Hand Spoon"; })).toThrow('no weapon type has the ID "Two Hand Spoon"');
    expect(build("spark", (sample) => { sample.characterClass = "Wizard"; })).toThrow('no class has the name "Wizard"');
  });

  it("stops for a support that is not obtainable", () => {
    expect(build("spark", same, changeRecord("Unleash", { craftingLevel: 0 }))).toThrow(/Act 1": Unleash is not obtainable\. The answer is "(no|not known)"/);
  });

  it('stops when a rule gives "no" only for two alternatives together', () => {
    // The first choices, and one alternative with one first choice, are correct. The two alternatives have the same category.
    const change = (place: number): Change => ({ acts }) => { acts[1].skills[place].supports = [[recordOf("Magnified Area I").id, recordOf("Brutality I").id], [recordOf("Concentrated Area").id, recordOf("Brutality II").id]]; };
    expect(build("cyclone", change(0))).toThrow(/Act 2": the rule "Category" gives "no" for Cyclone with .*Brutality I and Brutality II/);
    // The same for the second skill.
    expect(build("cyclone", change(1))).toThrow(/Act 2": the rule "Category" gives "no" for .*; Rending Dash with Brutality I and Brutality II/);
  });

  it('stops when a rule gives "not known", but not for the attributes', () => {
    expect(build("cyclone", same, changeRecord("Momentum", { categories: null }))).toThrow(/Act 2": the rule "Category" gives "not known" for Cyclone with Momentum/);
    // Considered Casting needs a skill that Hits. Without the type Hit, the data does not show it. Act 1 is not in this sample, because its supports also need the type.
    const spark = data.objects.skills.find(({ id }) => id === inputOf("spark").acts[1]!.skills[0].id)!;
    const entries = { ...data.entries };
    for (const { id } of spark.grantedSkills) {
      const entry = entries[id];
      if (entry?.active_skill) entries[id] = { ...entry, active_skill: { ...entry.active_skill, types: entry.active_skill.types!.filter((type) => type !== "Hit") } };
    }
    const change: Change = ({ acts }) => { acts.shift(); acts[0].skills[0].supports = [[recordOf("Considered Casting").id, recordOf("Arcane Surge").id], [recordOf("Efficiency I").id, recordOf("Rapid Casting I").id]]; };
    expect(build("spark", change)).not.toThrow();
    expect(build("spark", change, { data: { entries } })).toThrow(/Act 2": the rule "Can support" gives "not known" for Spark with Considered Casting/);
  });

  it("stops for a reviewed line that is not in the game text", () => {
    const line = "Supported Skills deal 50% less Damage when they Repeat";
    expect(build("spark", same, changeReview("Unleash", { howItWorks: [...REVIEWED_SUPPORTS.find(({ name }) => name === "Unleash")!.howItWorks, line] }))).toThrow(`the line "${line}" is not in the game text of Unleash.`);
  });

  it("stops for a stat line that is in no group or in two groups", () => {
    const cost = "Supported Skills deal 50% less Damage when Repeating";
    expect(build("spark", same, changeReview("Unleash", { costs: [] }))).toThrow(`the line "${cost}" of Unleash is in no group.`);
    expect(build("spark", same, changeReview("Unleash", { gains: [...REVIEWED_SUPPORTS.find(({ name }) => name === "Unleash")!.gains, cost] }))).toThrow(`the line "${cost}" of Unleash is in 2 groups.`);
    expect(build("spark", same, { reviewed: REVIEWED_SUPPORTS.filter(({ name }) => name !== "Unleash") })).toThrow("Unleash is not in the reviewed list");
  });

  it("stops for a gem level that is not available before the end of the act", () => {
    // The rejected options of the brief: a level 2 support in Act 1, and Ball Lightning in Act 2.
    expect(build("spark", ({ acts }) => { acts[0].skills[0].supports[0][0] = recordOf("Considered Casting").id; })).toThrow("Considered Casting is not available before the end of the act. Its gem level 2 has item level 16, and the act ends at area level 15.");
    const ball = data.objects.skills.find(({ displayName, craftingLevel }) => displayName === "Ball Lightning" && craftingLevel > 0)!;
    expect(build("spark", ({ acts }) => { acts[1].skills[1].id = ball.id; })).toThrow("Ball Lightning is not available before the end of the act. Its gem level 11 has item level 42, and the act ends at area level 31.");
    // The limit itself is available: Orb of Storms has item level 15, and Act 1 ends at area level 15.
    expect(data.levels.gemLevels.skill.get(5)).toBe(15);
    expect(build("spark", ({ acts }) => { acts[0].skills[1] = acts[1].skills[1]; acts[0].together = acts[1].together; })()[0]!.acts[0]!.skills[1]).toMatchObject({ name: "Orb of Storms", gemLevel: 5 });
    expect(build("spark", same, { data: { levels: { ...data.levels, gemLevels: { ...data.levels.gemLevels, support: new Map() } } } })).toThrow("the data gives no item level for Arcane Surge, gem level 1.");
    expect(build("spark", same, { data: { levels: { ...data.levels, areaLevels: new Map([[1, 15]]) } } })).toThrow('Act 2": the act has no area level.');
    // The data does not separate gem level 1 from gem level 2.
    const tie = { ...data.levels.gemLevels, support: new Map([[1, 1], [2, 1]]) };
    expect(build("spark", same, { data: { levels: { ...data.levels, gemLevels: tie } } })).toThrow("the data does not show if Arcane Surge, gem level 1, is available before the end of the act.");
  });

  it("stops when the weapon does not agree with a skill", () => {
    expect(build("cyclone", (sample) => { sample.weapon = "Two Hand Mace"; })).toThrow('the weapon of the sample does not agree with Bloodied Blade. The answer for Two Hand Mace is "not-usable".');
    // An unknown answer is also an error.
    expect(build("cyclone", ({ acts }) => { acts[1].skills[1].id = "Metadata/Items/Gems/SkillGemSnipersMark"; })).toThrow(/does not agree with Sniper's Mark\. The answer for Two Hand Sword is "unknown"/);
    // A sword skill needs a weapon, so a sample with no weapon is not correct.
    expect(build("cyclone", (sample) => { sample.weapon = null; })).toThrow("the weapon of the sample does not agree with Bloodied Blade.");
  });

  it("stops for a quote that is not in the text of the skill", () => {
    expect(build("spark", ({ acts }) => { acts[0].together.quotes[0].text = "Spark deals more damage"; })).toThrow('the quote "Spark deals more damage" is not in the game text of Flame Wall.');
  });

  it("stops for a temporary skill whose replacement is already available", () => {
    const change: Change = ({ acts }) => { acts[0].skills[0].replacedBy = acts[1].skills[1].id; };
    expect(build("cyclone", change)).toThrow("Bloodied Blade is not temporary, because Rending Dash is available in this act.");
  });

  it("stops when the data gives no cost multiplier", () => {
    const { partId } = recordOf("Unleash");
    const entries = { ...data.entries, [partId]: { ...data.entries[partId], static: {} } } as SampleGuideData["entries"];
    expect(build("spark", same, { data: { entries } })).toThrow("the data gives no cost multiplier for Unleash.");
  });
});
