import { describe, expect, it } from "vitest";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import {
  additionalSkillDescriptions,
  additionalSkillRecords,
  additionalWeaponCheck,
  describePreferenceMatch,
  isTextMatch,
  orderAdditionalSkills,
  preferenceMatchLabels,
  resolveAdditionalOption,
  scoreAdditionalSkills,
} from "./additional-skills.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import type { RankMatch } from "../../data/src/rank/rank.js";
import { checkEquipmentPair } from "../../data/src/rank/weapon-pairs.js";
import { checkSkillAscendancies } from "../../data/src/preview/character.js";
import { initialChoices, type BuildChoices } from "./form.js";
import { mapChoices, skillMenus, skillOptionLabels } from "./suggestions.js";

describe("additional skill menu with the local snapshot", () => {
  const data = () => loadLocalPreviewData();

  it("scores the full catalogue with the existing weights and exposes unknown preferences", () => {
    const snapshot = data();
    const low = scoreAdditionalSkills(snapshot, [{ mechanic: "Attack", weight: "low" }]);
    const high = scoreAdditionalSkills(snapshot, [{ mechanic: "Attack", weight: "high" }]);
    const ice = snapshot.objects.skills.find((skill) => skill.displayName === "Ice Strike")!;
    expect(low.rows.size).toBeGreaterThan(15);
    expect(low.rows.get(ice.id)?.score).toBe(1);
    expect(high.rows.get(ice.id)?.score).toBe(4);
    const solaris = snapshot.objects.skills.find((skill) => skill.displayName === "Spear of Solaris")!;
    const example = scoreAdditionalSkills(snapshot, [
      { mechanic: "Attack", weight: "high" },
      { mechanic: "Fire", weight: "medium" },
      { mechanic: "Conditional", weight: "low" },
    ]).rows.get(solaris.id);
    expect(example?.score).toBe(7);
    expect(preferenceMatchLabels(example?.matches ?? []).map((match) => match.label)).toEqual([
      "Attack · High +4",
      "Fire · Medium +2",
      "Conditional · Low +1",
    ]);
    const unknown = scoreAdditionalSkills(snapshot, [{ mechanic: "Unknown preference fixture", weight: "high" }]);
    expect(unknown.unscored).toEqual(["Unknown preference fixture"]);
    expect(unknown.rows.get(ice.id)?.score).toBeNull();
    const candidates = snapshot.objects.skills
      .filter((skill) => low.rows.has(skill.id))
      .map((skill) => ({ skill, label: skill.displayName }));
    const ordered = orderAdditionalSkills(candidates, new Set(), high.rows);
    expect(ordered[0] && high.rows.get(ordered[0].skill.id)?.score).toBe(4);
    expect(
      orderAdditionalSkills(candidates, new Set([ordered[0]!.skill.id]), high.rows).some(
        ({ skill }) => skill.id === ordered[0]!.skill.id,
      ),
    ).toBe(false);
    const coldFirst = scoreAdditionalSkills(snapshot, [
      { mechanic: "Cold", weight: "high" },
      { mechanic: "Lightning", weight: "low" },
    ]);
    const lightningFirst = scoreAdditionalSkills(snapshot, [
      { mechanic: "Cold", weight: "low" },
      { mechanic: "Lightning", weight: "high" },
    ]);
    const coldRow = [...coldFirst.rows].find(
      ([id, row]) => row.score === 4 && lightningFirst.rows.get(id)?.score === 1,
    );
    const lightningRow = [...coldFirst.rows].find(
      ([id, row]) => row.score === 1 && lightningFirst.rows.get(id)?.score === 4,
    );
    expect(coldRow).toBeDefined();
    expect(lightningRow).toBeDefined();
    const before = orderAdditionalSkills(candidates, new Set(), coldFirst.rows).map(({ skill }) => skill.id);
    const after = orderAdditionalSkills(candidates, new Set(), lightningFirst.rows).map(({ skill }) => skill.id);
    expect(before.indexOf(coldRow![0])).toBeLessThan(before.indexOf(lightningRow![0]));
    expect(after.indexOf(lightningRow![0])).toBeLessThan(after.indexOf(coldRow![0]));
  });

  it("orders equal scores by the name, the plain name and the record ID", () => {
    const skill = data().objects.skills[0]!;
    const option = (displayName: string, id: string, label = displayName) => ({ skill: { ...skill, displayName, id }, label });
    const options = [
      option("Blade Vortex", "1"),
      option("Spark", "2", "Spark · B"),
      option("Spark", "1", "Spark · A"),
      option("Spark", "3"),
      option("Blade of Night", "9"),
      option("Zed", "8"),
    ];
    const scores = new Map([["8", { score: 2 }]]);
    const order = (list: typeof options) => orderAdditionalSkills(list, new Set(), scores).map(({ label }) => label);
    const expected = ["Zed", "Blade of Night", "Blade Vortex", "Spark", "Spark · A", "Spark · B"];
    expect(order(options)).toEqual(expected);
    expect(order([...options].reverse())).toEqual(expected);
  });

  it("keeps Hollow Palm and unmodelled unarmed exceptions conditional", () => {
    const snapshot = data();
    const filters = makeFilters(snapshot.objects, snapshot.rules);
    const ice = snapshot.objects.skills.find((skill) => skill.displayName === "Ice Strike")!;
    expect(additionalWeaponCheck(ice, snapshot, filters, "Unarmed", null, null, false)).toMatchObject({
      unavailable: false,
      reason: expect.stringContaining("Hollow Palm"),
    });
    expect(additionalWeaponCheck(ice, snapshot, filters, "Unarmed", null, null, true)).toEqual({
      unavailable: false,
      reason: "Weapon compatibility not checked",
    });
    expect(additionalWeaponCheck(ice, snapshot, filters, "Dagger", null, null, false)).toMatchObject({
      unavailable: true,
      reason: expect.stringContaining("Quarterstaff"),
    });
    const mace = snapshot.objects.skills.find(
      (skill) => snapshot.rules.weaponRequirements.get(skill.id) === "One Hand Mace",
    )!;
    expect(mace).toBeDefined();
    expect(additionalWeaponCheck(mace, snapshot, filters, "Unarmed", null, null, false)).toEqual({
      unavailable: false,
      reason: "Weapon compatibility not checked",
    });
    const noRequirement = { ...snapshot, rules: { ...snapshot.rules, weaponRequirements: new Map() } };
    const unmodelled = { ...filters, lockedAnswerOf: () => ({ state: "not-usable" as const, source: "pob" as const }) };
    expect(additionalWeaponCheck(ice, noRequirement, unmodelled, "Dagger", null, null, false)).toEqual({
      unavailable: false,
      reason: "Weapon compatibility not checked",
    });
  });

  it("gives the neutral text only for an unknown answer of a skill with no listed weapon requirement", () => {
    const snapshot = data();
    const filters = makeFilters(snapshot.objects, snapshot.rules);
    const options = skillMenus(snapshot).additional;
    const NOT_CHECKED = { unavailable: false, reason: "Weapon compatibility not checked" };
    const NEUTRAL = { unavailable: false, reason: "No weapon requirement listed", isNeutral: true };
    const NOTHING = { unavailable: false, reason: undefined };
    const check = (label: string, weapon: string | null, offHand: string | null = null, pending = false) => {
      const { skill } = options.find((option) => option.label === label)!;
      const pair = weapon === null || offHand === null ? null : checkEquipmentPair(weapon, offHand);
      return additionalWeaponCheck(skill, snapshot, filters, weapon, offHand, pair, pending);
    };
    for (const weapon of ["Warstaff", "Bow", "Unarmed"]) expect(check("Infernal Cry", weapon), weapon).toEqual(NEUTRAL);
    // With no weapon there is nothing to check, and for a Mace the data gives an answer.
    expect(check("Infernal Cry", null)).toEqual(NOTHING);
    expect(check("Infernal Cry", "One Hand Mace")).toEqual(NOTHING);
    for (const name of ["Elemental Expression", "Parry · Source unknown", "Savage Fury"]) expect(check(name, "Warstaff"), name).toEqual(NOT_CHECKED);
    for (const name of ["Leylines · Infiltrator skill", "Leylines · Source unknown", "Blood Nova"]) expect(check(name, "Warstaff"), name).toEqual(NEUTRAL);
    // Incomplete equipment, then equipment in conflict.
    expect(check("Infernal Cry", "Warstaff", null, true)).toEqual(NOT_CHECKED);
    expect(check("Infernal Cry", "Warstaff", "Shield")).toEqual(NOT_CHECKED);
    expect(check("Infernal Cry", "Dagger", "Buckler")).toEqual(NEUTRAL);
  });

  it("gives the specific text for an answer that is unknown or not usable, and only then", () => {
    const snapshot = data();
    const filters = makeFilters(snapshot.objects, snapshot.rules);
    const options = skillMenus(snapshot).additional;
    const check = (label: string, weapon: string | null, offHand: string | null = null, pending = false) => {
      const { skill } = options.find((option) => option.label === label)!;
      const pair = weapon === null || offHand === null ? null : checkEquipmentPair(weapon, offHand);
      return { state: filters.answerOf(skill, weapon, offHand, pair)?.state, ...additionalWeaponCheck(skill, snapshot, filters, weapon, offHand, pair, pending) };
    };
    const NOTHING = { state: "usable", unavailable: false, reason: undefined };
    expect(check("Purity of Fire", "Warstaff")).toEqual({ state: "unknown", unavailable: false, reason: "Comes from: Sceptre, item modifier" });
    expect(check("Chaos Bolt", "Warstaff")).toEqual({ state: "not-usable", unavailable: false, reason: "Comes from: Wand" });
    expect(check("Shield Throw", "Unarmed", "Shield")).toMatchObject({ state: "unknown", reason: "Requires: Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)" });
    expect(check("Purity of Fire", "Sceptre")).toEqual(NOTHING);
    expect(check("Shield Wall", "One Hand Mace", "Shield")).toEqual(NOTHING);
    expect(check("Shield Wall", null)).toEqual({ state: undefined, unavailable: false, reason: undefined });
    // A stated need with an item that cannot meet it keeps the refusal.
    expect(check("Shield Wall", "One Hand Mace", "Buckler")).toEqual({
      state: "not-usable",
      unavailable: true,
      reason: "Selected equipment cannot use this skill. Requires: Armoured Shield",
    });
    // Two sources with a different need: the refusal names both.
    expect(check("Shield Throw", "Dagger", "Focus")).toEqual({
      state: "not-usable",
      unavailable: true,
      reason: "Selected equipment cannot use this skill. Requires: Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)",
    });
    // The real Parry with each shield.
    for (const offHand of ["Buckler", "Targe"]) expect(check("Parry · Buckler, Targe", "One Hand Mace", offHand), offHand).toEqual(NOTHING);
    for (const offHand of ["Shield", "TowerShield"]) expect(check("Parry · Buckler, Targe", "One Hand Mace", offHand), offHand).toEqual({ state: "unknown", unavailable: false, reason: "Requires: Buckler, Targe" });
    // The off-hand item meets the need, so the unknown answer has a different cause: the grant of the shield, or Giant's Blood.
    const NOT_CHECKED = { state: "unknown", unavailable: false, reason: "Weapon compatibility not checked" };
    for (const offHand of ["Shield", "TowerShield", "Targe"]) expect(check("Raise Shield", "One Hand Mace", offHand), offHand).toEqual(NOT_CHECKED);
    for (const weapon of ["Two Hand Mace", "Two Hand Axe", "Two Hand Sword"]) expect(check("Shield Wall", weapon, "Shield"), weapon).toEqual(NOT_CHECKED);
    expect(check("Shield Throw", "Two Hand Mace", "Buckler")).toEqual(NOT_CHECKED);
    // The item does not meet the need, or it is not known.
    expect(check("Shield Wall", "Two Hand Mace", "Buckler").reason).toBe("Requires: Armoured Shield");
    expect(check("Shield Throw", "Two Hand Mace", "Shield").reason).toBe("Requires: Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)");
    // The off-hand item is a weapon that grants the skill.
    expect(check("Bone Blast", "One Hand Mace", "Wand")).toEqual(NOT_CHECKED);
    expect(check("Purity of Fire", "Two Hand Mace", "Sceptre")).toEqual(NOT_CHECKED);
    // Only a Staff grants the skill, so a Wand does not change the text.
    expect(check("Firebolt", "One Hand Mace", "Wand").reason).toBe("Comes from: Staff");
    // A shield does not change the text of the other groups.
    expect(check("Purity of Fire", "Two Hand Mace", "Shield").reason).toBe("Comes from: Sceptre, item modifier");
    expect(check("Infernal Cry", "Dagger", "Shield")).toMatchObject({ reason: "No weapon requirement listed", isNeutral: true });
    for (const name of ["Shield Wall", "Purity of Fire", "Herald of Ash · Unique item, name unknown", "Rhoa Mount"]) {
      expect(check(name, "Warstaff", null, true).reason, name).toBe("Weapon compatibility not checked");
      expect(check(name, "Warstaff", "Shield").reason, name).toBe("Weapon compatibility not checked");
    }
  });

  it("resolves case-insensitive names and requires an explicit source for ambiguous names", () => {
    const snapshot = data();
    const skills = snapshot.objects.skills.filter((skill) =>
      ["Ice Strike", "Spark", "Lightning Bolt"].includes(skill.displayName),
    );
    const labels = skillOptionLabels(snapshot);
    const options = skills.map((skill) => ({ skill, label: labels.get(skill.id)! }));
    expect(resolveAdditionalOption(" ice strike ", options)?.skill.displayName).toBe("Ice Strike");
    // The plain name means the skill gem. A name with no gem needs a source.
    expect(resolveAdditionalOption("spark", options)?.skill.id).toBe("Metadata/Items/Gems/SkillGemSpark");
    expect(resolveAdditionalOption("lightning bolt", options)).toBeUndefined();
    for (const option of options) expect(resolveAdditionalOption(option.label.toLowerCase(), options)).toBe(option);
  });

  it("qualifies text-based matches instead of asserting a mechanic relationship", () => {
    expect(describePreferenceMatch({ preference: "Bleeding", points: 4, evidence: "text" })).toContain(
      "conditions not confirmed",
    );
    expect(describePreferenceMatch({ preference: "Cold", points: 2, evidence: "tag" })).toContain("skill tag");
  });

  it("names the source of a build tag, and marks only the text", () => {
    const [value, words] = (["data", "text"] as const).map((source) => ({ preference: "Dash", points: 4, evidence: "build" as const, source })) as [RankMatch, RankMatch];
    expect([describePreferenceMatch(value), isTextMatch(value)]).toEqual(["Dash +4 (from a value in the game data)", false]);
    expect([describePreferenceMatch(words), isTextMatch(words)]).toEqual(["Dash +4 (from the skill text *)", true]);
    expect(preferenceMatchLabels([value, words]).map(({ shortLabel }) => shortLabel)).toEqual(["Dash · High", "Dash* · High"]);
  });

  it("shows the game text of an effect as the reason, also a line that gives no points", () => {
    const snapshot = data();
    const { rows } = scoreAdditionalSkills(snapshot, [{ mechanic: "Attack Speed", weight: "high" }]);
    const reasonOf = (name: string) =>
      (rows.get(snapshot.objects.skills.find((skill) => skill.displayName === name)!.id)?.matches ?? []).map(
        describePreferenceMatch,
      );
    expect(reasonOf("War Banner")).toEqual([expect.stringMatching(/^Attack Speed \+4 \(“Aura grants .*increased Attack Speed”/)]);
    expect(reasonOf("Shred")).toEqual([expect.stringMatching(/more Attack Speed”.*less Attack Speed” \(gives no points\)/)]);
    expect(reasonOf("Tempest Flurry")).toEqual([]);
  });

  it("orders matched preference labels by the existing weight and marks text evidence", () => {
    const labels = preferenceMatchLabels([
      { preference: "Conditional", points: 1, evidence: "text" },
      { preference: "Fire", points: 2, evidence: "tag" },
      { preference: "Attack Speed", points: 4, evidence: "effect", lines: [] },
      { preference: "Cold", points: 2, evidence: "tag" },
      { preference: "Lightning", points: 1, evidence: "added" },
      { preference: "Bleeding", points: 1, evidence: "uses" },
    ]);
    expect(labels.map((item) => item.label)).toEqual([
      "Attack Speed · High +4",
      "Fire · Medium +2",
      "Cold · Medium +2",
      "Conditional · Low +1 (text match, unconfirmed)",
      "Lightning · Low +1 (text match, unconfirmed)",
      "Bleeding · Low +1 (text match, unconfirmed)",
    ]);
    expect(labels[3]?.description).toContain("conditions not confirmed");
    // Each kind of text evidence has the star: "text", "added" and "uses".
    expect(labels.map((item) => item.shortLabel)).toEqual([
      "Attack Speed · High",
      "Fire · Medium",
      "Cold · Medium",
      "Conditional* · Low",
      "Lightning* · Low",
      "Bleeding* · Low",
    ]);
    expect(
      (["tag", "effect", "causes", "text", "added", "uses"] as const).filter((evidence) => isTextMatch({ evidence })),
    ).toEqual(["text", "added", "uses"]);
  });

  it("uses the snapshot descriptions and preserves missing descriptions as unknown", () => {
    const ice = data().objects.skills.find((skill) => skill.displayName === "Ice Strike")!;
    expect(additionalSkillDescriptions(ice).length).toBeGreaterThan(0);
    expect(
      additionalSkillDescriptions({
        ...ice,
        grantedSkills: ice.grantedSkills.map((grant) => ({ ...grant, description: " " })),
      }),
    ).toEqual([]);
  });
});

describe("records of the selected additional skills", () => {
  it("gives each row its own record when the roles are mixed", () => {
    const data = loadLocalPreviewData();
    const names = [
      ["Fireball", "interested"],
      ["Demon Form", "required"],
      ["Hollow Form", "interested"],
      ["Ice Strike", "required"],
    ] as const;
    const additionalSkills: BuildChoices["additionalSkills"] = names.map(([name, mode]) => ({ name, mode }));
    const mapped = mapChoices({ ...initialChoices, additionalSkills }, data, skillMenus(data).mainSkillIds);
    const records = additionalSkillRecords(additionalSkills, mapped, checkSkillAscendancies(mapped, data));
    expect(records.map(({ record }) => record?.requestedName)).toEqual(names.map(([name]) => name));
    expect(records.map(({ requirement }) => requirement?.message.includes("Infernalist") ?? false)).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });
});
