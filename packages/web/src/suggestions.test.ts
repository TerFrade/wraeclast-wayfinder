import { describe, expect, it } from "vitest";
import { previewSkills } from "../../data/src/preview/browser.js";
import type { Ranking } from "../../data/src/rank/rank.js";
import { mainSkillIssue } from "./feedback.js";
import { initialChoices, toBuildIntent } from "./form.js";
import { mapIntent, plainNameSkill, type Mapped } from "../../data/src/intent/map.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { BUILD_TAGS } from "../../data/src/build-tags/definitions.js";
import { GENERAL_WORDS } from "../../data/src/build-tags/general-words.js";
import { BUILD_TAG_GROUPS, groupOf } from "../../data/src/build-tags/groups.js";
import { compareNames } from "../../data/src/name-order.js";
import { hiddenNameReason } from "../../data/src/preview/effect-names.js";
import { additionalSkillDescriptions, resolveAdditionalOption } from "./additional-skills.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { menuGroups } from "./picker-state.js";
import { pickerMatches } from "./picker.js";
import { previewSkillList } from "./skill-list.js";
import {
  ailmentSuggestions,
  checkMechanics,
  duplicatePreferences,
  duplicateSkill,
  knownName,
  mechanicKey,
  mechanicKeys,
  mechanicMatchText,
  mechanicMenuInfo,
  mechanicSearch,
  noListMessage,
  reconcileSkillChoices,
  mainSkillConflicts,
  mainSkillOptions,
  sameNameLabels,
  sameSkill,
  skillMenus,
  skillSuggestions,
  tagsToAdd,
  TRIGGERED_NOTE,
} from "./suggestions.js";

/** The main skill menu of the page. */
function mainMenu(data: PreviewData) {
  const { mainSkillIds: ids, main: entries } = skillMenus(data);
  return { ids, entries };
}

describe("the keys of many mechanics in one mapper run", () => {
  it("gives each name the key that it has alone, also for unknown, empty and repeated names", () => {
    const data = loadLocalPreviewData();
    const tags = data.objects.tags.flatMap((tag) => (tag.class === "mechanic" && tag.display !== null ? [tag.display] : []));
    const names = ["", ...tags, " ", "No such mechanic", "fire", "Fire", "Attack Speed", ""];
    const keys = mechanicKeys(names, data);
    expect(keys).toEqual(names.map((name) => mechanicKey(name, data)));
    expect(keys[0]).toEqual([]);
    expect(keys[names.indexOf("No such mechanic")]).toEqual(["name:no such mechanic"]);
    expect(keys.at(-1)).toEqual([]);
  });
});

describe("main skill sources from the local snapshot", () => {
  const TWO_SOURCE_NAMES: Record<string, string[]> = {
    "Conductive Runes": ["Conductive Runes · Infiltrator skill", "Conductive Runes · Source unknown"],
    Decompose: ["Decompose · Acrid Wand", "Decompose · Triggered by Corpsewade"],
    "Ember Fusillade": ["Ember Fusillade", "Ember Fusillade · Triggered by Dusk Vigil"],
    "Fragments Of The Past": [
      "Fragments Of The Past · Infiltrator skill",
      "Fragments Of The Past · Any Martial Weapon, Unarmed",
    ],
    "Ice Fragments": ["Ice Fragments · Source unknown", "Ice Fragments · Item modifier"],
    Leylines: ["Leylines · Infiltrator skill", "Leylines · Source unknown"],
    "Lightning Bolt": ["Lightning Bolt · Triggered by Choir of the Storm", "Lightning Bolt · Voltaic Staff"],
    Parry: [
      "Parry · Buckler, Targe",
      "Parry · Dagger",
      "Parry · Source unknown",
      "Parry · One Hand Sword, Two Hand Sword (1)",
      "Parry · One Hand Sword, Two Hand Sword (2)",
    ],
    "Remnants of Kalguur": ["Remnants of Kalguur · Infiltrator skill", "Remnants of Kalguur · Source unknown"],
    "Skeletal Sniper": ["Skeletal Sniper", "Skeletal Sniper · Source unknown"],
    Spark: ["Spark", "Spark · Triggered by Earthbound"],
    "Spear Stab": ["Spear Stab · Spear (1)", "Spear Stab · Spear (2)"],
    "Storm Caster": ["Storm Caster · Unique item, name unknown (1)", "Storm Caster · Unique item, name unknown (2)"],
    Unleash: ["Unleash · Ascendancy skill", "Unleash · Roaring Staff"],
    "Withering Presence": [
      "Withering Presence",
      "Withering Presence · Unique item, name unknown (1)",
      "Withering Presence · Unique item, name unknown (2)",
    ],
  };

  it("gives one entry for each record, and each entry resolves to its record", () => {
    const data = loadLocalPreviewData();
    const { ids, entries } = mainMenu(data);
    const { options } = mainSkillOptions(entries, data, "", new Set());
    expect(options).toHaveLength(622);
    expect(new Set(options.map((option) => option.toLowerCase())).size).toBe(options.length);
    expect(new Set(entries.map(({ skill }) => skill.id)).size).toBe(entries.length);
    const byName = new Map<string, string[]>();
    for (const { skill, label } of entries) {
      byName.set(skill.displayName, [...(byName.get(skill.displayName) ?? []), label]);
      expect(resolveAdditionalOption(label, entries)?.skill.id, label).toBe(skill.id);
      const selected = mapIntent(
        toBuildIntent({
          ...initialChoices,
          mainSkill: skill.displayName,
          mainSkillSelection: { recordId: skill.id, snapshotId: data.snapshotId },
        }),
        data.objects,
        undefined,
        null,
        { mainSkillIds: ids },
      );
      expect(selected.hard.mainSkill, label).toMatchObject({ status: "resolved", resolvedId: skill.id });
      // The menu and the mapper agree about the plain name.
      if (label === skill.displayName) {
        const typed = mapIntent(toBuildIntent({ ...initialChoices, mainSkill: label }), data.objects, undefined, null, {
          mainSkillIds: ids,
        });
        expect(typed.hard.mainSkill, label).toMatchObject({ status: "resolved", resolvedId: skill.id });
      }
    }
    expect(Object.fromEntries([...byName].filter(([, labels]) => labels.length > 1))).toEqual(TWO_SOURCE_NAMES);
  }, 45_000);

  it("selects the gem for Spark and asks for a source for Lightning Bolt", () => {
    const data = loadLocalPreviewData();
    const { ids, entries } = mainMenu(data);
    const typed = (mainSkill: string) => previewSkills(toBuildIntent({ ...initialChoices, mainSkill }), data, 1);
    expect(resolveAdditionalOption(" spark ", entries)?.skill.id).toBe("Metadata/Items/Gems/SkillGemSpark");
    expect(resolveAdditionalOption("Lightning Bolt", entries)).toBeUndefined();
    const spark = typed("Spark");
    const bolt = typed("Lightning Bolt");
    if (!spark.ok || !bolt.ok) throw new Error("Expected valid input");
    expect(spark.ranking.locked?.id).toBe("Metadata/Items/Gems/SkillGemSpark");
    expect(mainSkillIssue(bolt)).toBe("“Lightning Bolt” has more than one source. Choose one from the list.");
    expect(
      plainNameSkill(
        data.objects.skills.filter((skill) => ids.has(skill.id) && skill.displayName === "Lightning Bolt"),
      ),
    ).toBeNull();
  });

  it("says that the player does not press a triggered entry, and only for a skill with a trigger type", () => {
    const data = loadLocalPreviewData();
    const { options, descriptions } = mainSkillOptions(mainMenu(data).entries, data, "", new Set());
    expect(descriptions.get("Spark · Triggered by Earthbound")).toBe(TRIGGERED_NOTE);
    expect(descriptions.get("Spark")).toBeUndefined();
    // The player presses these gems, but they have the trigger tag.
    for (const name of ["Fire Trap", "Infernal Cry"]) {
      expect(data.objects.skills.find((skill) => skill.displayName === name)?.tags).toContain("trigger");
      expect(options).toContain(name);
      expect(descriptions.get(name)).toBeUndefined();
    }
    expect(descriptions.get("Leylines · Infiltrator skill")).toBeUndefined();
  });

  it("gives the game text of each skill in the main skill menu", () => {
    const data = loadLocalPreviewData();
    const { options, skillTexts } = mainSkillOptions(mainMenu(data).entries, data, "Martial Artist", new Set());
    expect([...skillTexts.keys()].sort()).toEqual([...options].sort());
    expect(skillTexts.get("Arc")?.[0]).toMatch(/^An arc of Lightning stretches /);
    // Two records with one name keep their own text.
    const { main } = skillMenus(data);
    for (const { skill, label } of main) expect(skillTexts.get(label), label).toEqual(additionalSkillDescriptions(skill));
  });

  it("shows an unnamed unique item before the weapon text", () => {
    const data = loadLocalPreviewData();
    const id = "Metadata/Items/Gem/SkillGemParryDagger";
    data.skillSources.set(id, { kind: "unique-item", names: [], use: "cast" });
    expect(data.rules.weaponRequirements.get(id)).toBe("Dagger");
    expect(mainMenu(data).entries.find(({ skill }) => skill.id === id)?.label).toBe(
      "Parry · Unique item, name unknown",
    );
  });

  it("names both items when two items agree", () => {
    const data = loadLocalPreviewData();
    const id = "Metadata/Items/Gem/SkillGemUniqueEarthboundTriggeredSpark";
    data.skillSources.set(id, { kind: "unique-item", names: ["Earthbound", "Second"], use: "triggered" });
    expect(mainMenu(data).entries.find(({ skill }) => skill.id === id)?.label).toBe(
      "Spark · Triggered by Earthbound or Second",
    );
  });

  it("compares the selected records of the main skill and an additional skill", () => {
    const data = loadLocalPreviewData();
    const { ids } = mainMenu(data);
    const select = (recordId: string) => ({ recordId, snapshotId: data.snapshotId });
    const gem = select("Metadata/Items/Gems/SkillGemSpark");
    const triggered = select("Metadata/Items/Gem/SkillGemUniqueEarthboundTriggeredSpark");
    const choices = {
      ...initialChoices,
      additionalSkills: [{ name: "Spark", mode: "required" as const, selection: triggered }],
    };
    expect(mainSkillConflicts("Spark", choices, data, ids)).toBe(false);
    expect(mainSkillConflicts("Spark", choices, data, ids, gem)).toBe(false);
    expect(mainSkillConflicts("Spark", choices, data, ids, triggered)).toBe(true);
  });

  it("uses one duplicate rule when a choice has a source and the other needs one", () => {
    const data = loadLocalPreviewData();
    const { ids } = mainMenu(data);
    const select = (recordId: string) => ({ recordId, snapshotId: data.snapshotId });
    const bolt = {
      name: "Lightning Bolt",
      mode: "required" as const,
      selection: select("Metadata/Items/Gems/SkillGemLightningBolt"),
    };
    // State A: the additional skill has a source and the main skill has none. Submit asks only for the source.
    const choices = { ...initialChoices, mainSkill: "Lightning Bolt", additionalSkills: [bolt] };
    expect(mainSkillConflicts("Lightning Bolt", choices, data, ids)).toBe(false);
    const result = previewSkills(toBuildIntent(choices), data, 1);
    if (!result.ok) throw new Error("Expected valid input");
    const { mainSkill, requiredSkills } = result.mapped.hard;
    expect(duplicateSkill([mainSkill, ...requiredSkills])).toBeUndefined();
    expect(mainSkillIssue(result)).toBe("“Lightning Bolt” has more than one source. Choose one from the list.");
    // State B: the page compares the new additional skill with the main skill that has no source.
    expect(sameSkill(requiredSkills[0]!, mainSkill)).toBe(false);
    // With the same source, the two are duplicates.
    expect(mainSkillConflicts("Lightning Bolt", choices, data, ids, bolt.selection)).toBe(true);
  });

  it("gives the same duplicate answer in both directions", () => {
    const choice = (
      requestedName: string | null,
      status: Mapped["status"],
      resolvedId: string | null = null,
    ): Mapped => ({ requestedName, status, resolvedId, resolvedName: null, rule: null, candidates: [], reason: null });
    const cases: [Mapped, Mapped, boolean][] = [
      [choice("Spark", "resolved", "a"), choice("Other name", "resolved", "a"), true],
      [choice("Spark", "resolved", "a"), choice("Spark", "resolved", "b"), false],
      [choice("Spark", "resolved", "a"), choice("Spark", "ambiguous"), false],
      [choice("Spark", "ambiguous"), choice(" spark ", "ambiguous"), true],
      [choice("Nope", "unresolved"), choice(" nOPE ", "unresolved"), true],
      [choice("Nope", "unresolved"), choice("Other", "unresolved"), false],
      [choice("Spark", "resolved", "a"), choice("Spark", "unresolved"), true],
      [choice(null, "not-requested"), choice(null, "not-requested"), false],
    ];
    for (const [a, b, same] of cases) {
      const text = JSON.stringify([a, b]);
      expect([sameSkill(a, b), sameSkill(b, a)], text).toEqual([same, same]);
      expect(duplicateSkill([a, b]), text).toBe(same ? b : undefined);
    }
  });

  it("removes only the blocked entry from the menu, not the other entries of that name", () => {
    const data = loadLocalPreviewData();
    const spark = (blocked: string) =>
      mainSkillOptions(mainMenu(data).entries, data, "", new Set([blocked])).options.filter((label) =>
        label.startsWith("Spark"),
      );
    expect(spark("spark")).toEqual(["Spark · Triggered by Earthbound"]);
    expect(spark("spark · triggered by earthbound")).toEqual(["Spark"]);
  });

  it("puts both menus in alphabetical order, with the plain name first and equal names together", () => {
    const data = loadLocalPreviewData();
    const { main, additional } = skillMenus(data);
    for (const menu of [main, additional]) {
      const names = menu.map(({ skill }) => skill.displayName);
      expect(names).toEqual([...names].sort(compareNames));
      const starts = names.filter((name, index) => name !== names[index - 1]);
      expect(new Set(starts).size).toBe(starts.length);
      for (const [index, { skill, label }] of menu.entries())
        if (label === skill.displayName) expect(names.indexOf(label), label).toBe(index);
    }
    const labels = main.map(({ label }) => label);
    expect(labels.indexOf("Blade of Night")).toBeLessThan(labels.indexOf("Blade Vortex"));
    // The record ID alone would put the triggered record first.
    expect(labels.indexOf("Spark · Triggered by Earthbound")).toBe(labels.indexOf("Spark") + 1);
    const reversed = { ...data, objects: { ...data.objects, skills: [...data.objects.skills].reverse() } };
    expect(skillMenus(reversed).main.map(({ skill }) => skill.id)).toEqual(main.map(({ skill }) => skill.id));
  });

  it("gives both skill menus the same labels, and a different label to each record", () => {
    const data = loadLocalPreviewData();
    const { main, additional, labels } = skillMenus(data);
    expect(new Set([...labels.values()].map((label) => label.toLowerCase())).size).toBe(data.objects.skills.length);
    const ofAdditional = new Map(additional.map(({ skill, label }) => [skill.id, label]));
    for (const { skill, label } of main) expect(ofAdditional.get(skill.id)).toBe(label);
    // Only the additional menu shows the hidden variants. The plain name still means the gem.
    const inMain = new Set(main.map(({ skill }) => skill.id));
    expect(
      additional
        .filter(({ skill }) => !inMain.has(skill.id))
        .map(({ label }) => label)
        .sort(),
    ).toEqual(
      ["Herald of Ash", "Herald of Ice", "Herald of Thunder", "Rending Dash"].map(
        (name) => `${name} · Unique item, name unknown`,
      ),
    );
    expect(resolveAdditionalOption("herald of ice", additional)?.skill.id).toBe(
      "Metadata/Items/Gems/SkillGemHeraldOfIce",
    );
  });
});

describe("skill suggestions from the local snapshot", () => {
  it("prioritizes verified Martial Artist skills and keeps the remaining choices available", () => {
    const data = loadLocalPreviewData();
    const skills = data.objects.skills.filter(({ displayName }) =>
      ["Ice Strike", "Hollow Form", "Hollow Resonance", "Hollow Focus"].includes(displayName),
    );
    const entries = skills.map((skill) => ({ skill, label: skill.displayName }));
    const result = mainSkillOptions(entries, data, "Martial Artist", new Set(["hollow focus"]));
    expect(result.options.slice(0, 2).sort()).toEqual(["Hollow Form", "Hollow Resonance"]);
    expect(result.options[2]).toBe("Ice Strike");
    expect(result.dividerBefore).toBe("Ice Strike");
    expect(result.descriptions.get("Hollow Form")).toBe("Martial Artist skill");
    const neutral = mainSkillOptions(entries, data, "Deadeye", new Set());
    expect(neutral.dividerBefore).toBeUndefined();
    expect(neutral.options).toContain("Hollow Form");
    expect(neutral.descriptions.get("Hollow Form")).toBe("Martial Artist skill");
  });
  it("detects an additional skill chosen as the main skill", () => {
    const data = loadLocalPreviewData();
    const { ids } = mainMenu(data);
    const choices = { ...initialChoices, additionalSkills: [{ name: "Alchemist's Boon", mode: "required" as const }] };
    expect(mainSkillConflicts(" alchemist's boon ", choices, data, ids)).toBe(true);
    expect(mainSkillConflicts("Ice Strike", choices, data, ids)).toBe(false);
    expect(mainSkillConflicts("", choices, data, ids)).toBe(false);
  });

  it("fills open character choices for an exclusive required source and preserves conflicts", () => {
    const data = loadLocalPreviewData();
    const ids = new Set(
      data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id),
    );
    const fill = (choices: Parameters<typeof reconcileSkillChoices>[0]) =>
      reconcileSkillChoices(choices, data, ids).choices;
    const main = { ...initialChoices, mainSkill: "Demon Form" };
    expect(fill(main)).toMatchObject({ characterClass: "Witch", ascendancy: "Infernalist", mainSkill: "Demon Form" });
    expect(fill({ ...main, characterClass: "Witch" })).toMatchObject({
      characterClass: "Witch",
      ascendancy: "Infernalist",
    });
    const locked = { ...main, characterClass: "Duelist", ascendancy: "Knight" };
    expect(fill(locked)).toEqual(locked);
    const switched = reconcileSkillChoices(locked, data, ids, true);
    expect(switched.choices).toMatchObject({
      characterClass: "Witch",
      ascendancy: "Infernalist",
      inferredCharacter: { characterClass: true, ascendancy: true },
    });
    expect(switched.notice).toContain("Demon Form requires Witch / Infernalist");
    expect(
      reconcileSkillChoices({ ...switched.choices, mainSkill: "Ice Strike" }, data, ids, true).choices,
    ).toMatchObject({ characterClass: "", ascendancy: "" });
    const incompatible = { ...locked, additionalSkills: [{ name: "Hollow Form", mode: "required" as const }] };
    expect(reconcileSkillChoices(incompatible, data, ids, true).choices).toEqual(incompatible);
    expect(fill({ ...main, characterClass: "Duelist" })).toMatchObject({ characterClass: "Duelist", ascendancy: "" });
    const extra = { ...initialChoices, additionalSkills: [{ name: "Demon Form", mode: "required" as const }] };
    const inferred = fill(extra);
    expect(inferred).toMatchObject({
      characterClass: "Witch",
      ascendancy: "Infernalist",
      inferredCharacter: { characterClass: true, ascendancy: true },
    });
    const interest = { ...extra, additionalSkills: [{ name: "Demon Form", mode: "interested" as const }] };
    expect(fill(interest)).toEqual(interest);
    expect(fill({ ...inferred, additionalSkills: interest.additionalSkills })).toEqual(interest);
    expect(fill({ ...inferred, additionalSkills: [] })).toEqual(initialChoices);
    const fixed = { ...inferred, inferredCharacter: initialChoices.inferredCharacter };
    expect(fill({ ...fixed, additionalSkills: [] })).toMatchObject({
      characterClass: "Witch",
      ascendancy: "Infernalist",
    });
    const partial = fill({ ...extra, characterClass: "Witch" });
    expect(fill({ ...partial, additionalSkills: [] })).toMatchObject({ characterClass: "Witch", ascendancy: "" });
    expect(fill({ ...main, additionalSkills: [{ name: "Hollow Form", mode: "required" }] })).toMatchObject({
      characterClass: "",
      ascendancy: "",
    });
  });

  it("finds a common source when skills individually fit different ascendancies of the selected class", () => {
    const data = loadLocalPreviewData();
    const demon = data.objects.skills.find((skill) => skill.displayName === "Demon Form")!;
    const hollow = data.objects.skills.find((skill) => skill.displayName === "Hollow Form")!;
    data.rules.ascendancyLinks.set(demon.id, ["Infernalist", "Invoker"]);
    data.rules.ascendancyLinks.set(hollow.id, ["Infernalist", "Martial Artist"]);
    const choices = {
      ...initialChoices,
      characterClass: "Monk",
      mainSkill: "Demon Form",
      additionalSkills: [{ name: "Hollow Form", mode: "required" as const }],
    };
    const result = previewSkills(toBuildIntent(choices), data);
    if (!result.ok) throw new Error("Expected a valid input");
    expect(result.characterSources.common).toEqual([{ characterClass: "Witch", ascendancy: "Infernalist" }]);
    expect(result.characterSources.compatible).toEqual([]);
    expect(result.characterSources.blocking).toEqual([
      "No single required skill source matches the selected character.",
    ]);
  });

  it("keeps character choices open when the skill has another recorded source or cannot resolve", () => {
    const data = loadLocalPreviewData();
    const ids = new Set(
      data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id),
    );
    const demon = data.objects.skills.find((skill) => skill.displayName === "Demon Form")!;
    const choices = { ...initialChoices, mainSkill: "Demon Form" };
    data.rules.itemGrants.set(demon.id, new Set(["Wand"]));
    expect(reconcileSkillChoices(choices, data, ids, true).choices).toEqual(choices);
    data.rules.itemGrants.delete(demon.id);
    const unknown = { ...initialChoices, mainSkill: "Unknown skill fixture" };
    expect(reconcileSkillChoices(unknown, data, ids, true).choices).toEqual(unknown);
    const boon = { ...initialChoices, mainSkill: "Alchemist's Boon" };
    expect(reconcileSkillChoices(boon, data, ids, true).choices).toEqual(boon);
  });

  it.each(["required", "interested"] as const)(
    "removes the last skill-derived preference but keeps manual preferences (%s)",
    (mode) => {
      const data = loadLocalPreviewData();
      const selected = {
        ...initialChoices,
        mainSkill: "Ice Strike",
        additionalSkills: [{ name: "Alchemist's Boon", mode }],
      };
      const from = (choices: typeof initialChoices) => {
        const mapped = mapIntent(toBuildIntent(choices), data.objects, undefined, data.modifiers);
        return skillSuggestions(
          [mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills],
          data,
        );
      };
      expect(from(selected)).toContain("Aura");
      const preference = { mechanic: "Aura", weight: "high" as const };
      const ids = new Set(
        data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id),
      );
      const removed = reconcileSkillChoices(
        { ...selected, additionalSkills: [], preferences: [{ ...preference, source: "skill" }] },
        data,
        ids,
      ).choices;
      expect(from(removed)).not.toContain("Aura");
      expect(toBuildIntent(removed).preferences).toEqual([]);
      const manual = reconcileSkillChoices(
        { ...selected, additionalSkills: [], preferences: [{ ...preference, source: "manual" }] },
        data,
        ids,
      ).choices;
      expect(toBuildIntent(manual).preferences).toEqual([preference]);
      const legacy = reconcileSkillChoices(
        { ...selected, additionalSkills: [], preferences: [preference] },
        data,
        ids,
      ).choices;
      expect(toBuildIntent(legacy).preferences).toEqual([preference]);
    },
  );
  it("reconciles overlapping skill suggestions and preserves their weights through main and additional skill changes", () => {
    const data = loadLocalPreviewData();
    const ids = new Set(
      data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id),
    );
    const choices = {
      ...initialChoices,
      mainSkill: "Ice Strike",
      additionalSkills: [{ name: "Ancestral Cry", mode: "interested" as const }],
      preferences: [
        { mechanic: "Attack", weight: "high" as const, source: "skill" as const },
        { mechanic: "Strike", weight: "low" as const, source: "skill" as const },
        { mechanic: "Warcry", weight: "medium" as const, source: "skill" as const },
      ],
    };
    const changedMain = reconcileSkillChoices({ ...choices, mainSkill: "Demon Form" }, data, ids, true).choices;
    expect(changedMain.preferences).toEqual([choices.preferences[0], choices.preferences[2]]);
    const removedExtra = reconcileSkillChoices({ ...choices, additionalSkills: [] }, data, ids).choices;
    expect(removedExtra.preferences).toEqual([choices.preferences[0], choices.preferences[1]]);
    const removedBoth = reconcileSkillChoices({ ...changedMain, additionalSkills: [] }, data, ids).choices;
    expect(removedBoth.preferences).toEqual([]);
  });

  it("keeps a suggested ailment while a selected skill can cause it, and a manual one always", () => {
    const data = loadLocalPreviewData();
    const ids = skillMenus(data).mainSkillIds;
    const shock = { mechanic: "Shock", weight: "low" as const, source: "skill" as const };
    const manual = { mechanic: "Freeze", weight: "high" as const };
    const choices = {
      ...initialChoices,
      mainSkill: "Lightning Arrow",
      additionalSkills: [{ name: "Spark", mode: "interested" as const }],
      preferences: [shock, manual],
    };
    const preferencesOf = (patch: Partial<typeof choices>) =>
      reconcileSkillChoices({ ...choices, ...patch }, data, ids, true).choices.preferences;
    expect(preferencesOf({})).toEqual([shock, manual]);
    expect(preferencesOf({ mainSkill: "Earthquake" })).toEqual([shock, manual]);
    expect(preferencesOf({ mainSkill: "Earthquake", additionalSkills: [] })).toEqual([manual]);
    // Herald of Thunder uses Shock, but it cannot cause Shock.
    expect(preferencesOf({ mainSkill: "Earthquake", additionalSkills: [{ name: "Herald of Thunder", mode: "interested" }] })).toEqual([manual]);
  });

  it("gives the ailments that each possible record of a selected skill can cause", () => {
    const data = loadLocalPreviewData();
    const idOf = (label: string) => skillMenus(data).additional.find((option) => option.label === label)!.skill.id;
    const [arrow, nova, quake] = ["Lightning Arrow", "Ice Nova", "Earthquake"].map(idOf) as [string, string, string];
    const found = (resolvedId: string | null, candidates: string[] = []) =>
      ({ status: resolvedId === null ? "ambiguous" : "resolved", resolvedId, candidates }) as Mapped;
    expect(ailmentSuggestions([], data)).toEqual([]);
    expect(ailmentSuggestions([found(arrow)], data)).toEqual(["Shock"]);
    expect(new Set(ailmentSuggestions([found(nova), found(arrow), found(quake)], data))).toEqual(new Set(["Shock", "Freeze", "Chill"]));
    // The player must still select one of the records, and only one of them can cause Shock.
    expect(ailmentSuggestions([found(null, [arrow, quake])], data)).toEqual([]);
    expect(ailmentSuggestions([{ ...found(null, [arrow]), status: "unresolved" } as Mapped], data)).toEqual([]);
    const old = { ...data, rules: { ...data.rules, skillAilments: undefined } };
    expect(() => ailmentSuggestions([found(arrow)], old)).toThrow("The game data has no ailment facts.");
  });
  it("identifies duplicate names and resolved aliases without combining distinct preferences", () => {
    const data = loadLocalPreviewData();
    expect([...duplicatePreferences(["Chaining", " chaining ", "Attack", "Attack speed"], data)]).toEqual([[1, 0]]);
    expect([...duplicatePreferences(["Projectile", "Projectiles"], data)]).toEqual([[1, 0]]);
    expect([...duplicatePreferences(["Chain", "Chaining"], data)]).toEqual([[1, 0]]);
    expect([...duplicatePreferences(["Pack", "Pack Companion"], data)]).toEqual([[1, 0]]);
    expect([...duplicatePreferences(["unknown term", " UNKNOWN TERM "], data)]).toEqual([[1, 0]]);
  });
  it("shows recognised Ice Strike tags without inventing Chain", () => {
    const data = loadLocalPreviewData();
    const suggestionsFor = (mainSkill: string) =>
      skillSuggestions([mapIntent(toBuildIntent({ ...initialChoices, mainSkill }), data.objects).hard.mainSkill], data);
    const suggestions = suggestionsFor("Ice Strike");
    expect(suggestions).toContain("Cold");
    expect(suggestions).not.toContain("Chaining");
    expect(suggestionsFor("Icestrike")).toEqual([]);
    expect(suggestionsFor("Spark")).toContain("Lightning");
  });

  it("combines the main skill and both additional roles with equivalent tags listed once", () => {
    const data = loadLocalPreviewData();
    const mapped = mapIntent(
      toBuildIntent({
        ...initialChoices,
        mainSkill: "Ice Strike",
        additionalSkills: [
          {
            name: "Spark",
            mode: "required",
            selection: { recordId: "Metadata/Items/Gems/SkillGemSpark", snapshotId: data.snapshotId },
          },
          { name: "Archmage", mode: "interested" },
        ],
      }),
      data.objects,
    );
    const suggestions = skillSuggestions(
      [mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills],
      data,
    );
    expect(suggestions).toEqual(expect.arrayContaining(["Cold", "Lightning", "Persistent"]));
    expect(duplicatePreferences(suggestions, data).size).toBe(0);
  });

  it("changes candidate scores when preference weights change", () => {
    const data = loadLocalPreviewData();
    const input = {
      ...initialChoices,
      mainSkill: "Ice Strike",
      weapon: "Quarterstaves",
      preferences: [
        { mechanic: "AoE", weight: "low" as const },
        { mechanic: "Attack", weight: "medium" as const },
      ],
    };
    const first = previewSkills(toBuildIntent(input), data, 1000);
    const second = previewSkills(
      toBuildIntent({
        ...input,
        preferences: [
          { mechanic: "AoE", weight: "high" },
          { mechanic: "Attack", weight: "medium" },
        ],
      }),
      data,
      1000,
    );
    if (!first.ok || !second.ok) throw new Error("Expected valid input");
    const row = first.ranking.rows.find((item) => item.matches.length === 2);
    expect(row).toBeDefined();
    expect(row!.score).toBe(3);
    expect(second.ranking.rows.find((item) => item.id === row!.id)?.score).toBe(6);
  });

  it("keeps a required Ice Strike and distinguishes a Hollow Palm possibility from a baseline mismatch", () => {
    const data = loadLocalPreviewData();
    for (const [weapon, state] of [
      ["Quarterstaves", "usable"],
      ["Unarmed", "unknown"],
      ["Dagger", "not-usable"],
    ] as const) {
      const result = previewSkills(toBuildIntent({ ...initialChoices, mainSkill: "Ice Strike", weapon }), data, 1);
      if (!result.ok) throw new Error("Expected valid input");
      expect(result.ranking.locked).toMatchObject({ name: "Ice Strike", weapon: state });
      expect(result.ranking.locked?.warnings.some((warning) => warning.startsWith("CONFLICT:"))).toBe(
        state === "not-usable",
      );
    }
  });

  it("reports uncertainty when only an unconfirmed weapon-pair rule rules out a required skill", () => {
    const data = loadLocalPreviewData();
    const result = previewSkills(
      toBuildIntent({ ...initialChoices, mainSkill: "Chaos Bolt", weapon: "Spears" }),
      data,
      1,
    );
    if (!result.ok) throw new Error("Expected valid input");
    expect(result.ranking.locked).toMatchObject({ name: "Chaos Bolt", weapon: "unknown" });
    expect(result.ranking.locked?.warnings.some((warning) => warning.startsWith("CONFLICT:"))).toBe(false);
  });
});

describe("the suggestions from the texts and the build tags of the selected skills", () => {
  const data = loadLocalPreviewData();
  const idOf = (label: string) => skillMenus(data).additional.find((option) => option.label === label)!.skill.id;
  const found = (...ids: string[]) =>
    ({ status: ids.length === 1 ? "resolved" : "ambiguous", resolvedId: ids.length === 1 ? ids[0] : null, candidates: ids }) as Mapped;
  const namesOf = (...labels: string[]) => skillSuggestions(labels.map((label) => found(idOf(label))), data);
  const count = new Map(mechanicSearch(data).search.map(({ name, skills }) => [name, skills]));

  it("gives the special words of Shadow Assault with its tags, the name with the fewest skills first", () => {
    const names = namesOf("Shadow Assault");
    expect(names).toEqual(["Final Strike", "Ambushing", "Shade", "Faster than your weapon", "Dash", "Dual Wielding", "Strike", "Melee", "Duration", "Attack", "AoE"]);
    // Its quality text names Critical Weakness, and its stat text links Hit Damage, which is a general word.
    const { keywords } = data.objects.skills.find(({ id }) => id === idOf("Shadow Assault"))!;
    expect(keywords.find(({ id }) => id === "CriticalWeakness")?.found).toEqual(["quality-text"]);
    const hitDamage = data.objects.keywords.find(({ term }) => term === "Hit Damage")!.id;
    expect(keywords.find(({ id }) => id === hitDamage)?.found).toContain("stat-text");
    const order = names.map((name) => count.get(name)!);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("gives Dash and Faster than your weapon for Ice Strike, and not the speed for Cyclone", () => {
    expect(namesOf("Ice Strike")).toEqual(expect.arrayContaining(["Dash", "Faster than your weapon", "Cold"]));
    expect(namesOf("Cyclone")).not.toContain("Faster than your weapon");
  });

  it("keeps each tag of a skill, and gives no general word and no ailment", () => {
    const offered = new Map(mechanicSearch(data).search.map((item) => [item.name, item]));
    const general = GENERAL_WORDS.map(({ name }) => name);
    for (const { skill } of skillMenus(data).additional) {
      const names = skillSuggestions([found(skill.id)], data);
      const tags = data.objects.tags.filter(({ id, class: tagClass, display }) => tagClass === "mechanic" && skill.tags.includes(id) && display !== null && offered.has(display));
      expect(tags.filter(({ display }) => !names.includes(display!)), skill.id).toEqual([]);
      expect(names.filter((name) => general.includes(name) || offered.get(name)!.evidence === "causes" || offered.get(name)!.isModifier), skill.id).toEqual([]);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("does not count a keyword that only the quality text or a negative mention has", () => {
    const [skill] = data.objects.skills.filter(({ id }) => id === idOf("Shadow Assault"));
    const withStealth = (places: string[], negated = false) => {
      const copy = {
        ...skill!,
        id: "fixture",
        keywords: [{ id: "Shade", found: places }],
      } as PreviewData["objects"]["skills"][number];
      const other: PreviewData = {
        ...data,
        objects: { ...data.objects, skills: [...data.objects.skills, copy] },
        rules: { ...data.rules, negated: new Map([...data.rules.negated, ["fixture", new Set(negated ? ["Shade"] : [])]]) },
      };
      return skillSuggestions([found("fixture")], other).includes("Shade");
    };
    expect(withStealth(["description"])).toBe(true);
    expect(withStealth(["stat-text"])).toBe(true);
    expect(withStealth(["quality-text"])).toBe(false);
    expect(withStealth(["description"], true)).toBe(false);
  });

  it("gives a name only when each possible record of a skill has it", () => {
    const both = skillSuggestions([found(idOf("Shadow Assault"), idOf("Ice Strike"))], data);
    expect(both).toEqual(["Faster than your weapon", "Dash", "Strike", "Melee", "Attack", "AoE"]);
    expect(namesOf("Shadow Assault", "Ice Strike")).toEqual(expect.arrayContaining(["Shade", "Cold"]));
  });

  it("has a reason for each general word, and each one is a name of the search without a tag", () => {
    for (const { name, reason } of GENERAL_WORDS) {
      expect(reason, name).not.toBe("");
      expect(mechanicSearch(data).search.find((item) => item.name === name)?.evidence, name).toBe("text");
    }
    expect(new Set(GENERAL_WORDS.map(({ name }) => name)).size).toBe(GENERAL_WORDS.length);
  });
});

describe("the other words of the mechanic search", () => {
  const data = loadLocalPreviewData();
  const { menu, search } = mechanicSearch(data);
  const { groups, searchWords } = mechanicMenuInfo(search);
  const names = search.map(({ name }) => name);
  const find = (text: string) => pickerMatches(menu.map(({ name }) => name), names, text, false, undefined, searchWords);

  it.each([
    ["Crit", "Critical Hits"],
    ["Bleed", "Bleeding"],
    ["Channel", "Channelling"],
    ["Ice", "Cold"],
    ["Ambush", "Ambushing"],
    ["Blink", "Teleport"],
    ["Jump", "Leap"],
  ])("finds the known name for %s, and saves it", (word, name) => {
    expect(find(word)).toContain(name);
    expect(find(word.toUpperCase())).toContain(name);
    expect(knownName(word.toLowerCase(), data)).toBe(name);
  });

  it("shows the five names for movement and mobility, and saves none of them for the word", () => {
    for (const word of ["movement", "mobility", "mob"]) {
      expect(find(word), word).toEqual(expect.arrayContaining(["Dash", "Teleport", "Leap", "Travel", "Movement Speed"]));
      expect(knownName(word, data)).toBe(word);
    }
    expect(find("mobility")).toHaveLength(5);
  });

  it("keeps the text of a name that is not a different word for a known name", () => {
    for (const name of ["Fire", "attack speed", "Zzzz", ""]) expect(knownName(` ${name} `, data)).toBe(name);
    expect(knownName("grows with life", data)).toBe("Grows with Life");
  });

  it("shows the results in their groups, and no group without a result", () => {
    const shown = menuGroups(find("crit"), groups);
    expect(shown.flatMap(({ items }) => items)).toEqual(find("crit"));
    expect(shown.map(({ name }) => name)).toEqual(["Weaken enemies", "What makes you stronger"]);
    expect(menuGroups(names, groups).map(({ name }) => name)).toEqual(BUILD_TAG_GROUPS.map(({ name }) => name));
    expect(menuGroups([], groups)).toEqual([]);
  });
});

describe("the message of a list with no skill", () => {
  const preference = (requestedName: string, used = true): Ranking["preferences"][number] => ({
    requestedName,
    level: "high",
    points: 4,
    used,
    evidence: used ? "tag" : null,
    keywordId: null,
    tagIds: [],
    reason: null,
  });

  it.each([
    { name: "no preference", preferences: [], message: "Add a preference to see matching skills." },
    {
      name: "a preference that cannot score",
      preferences: [preference("Nope", false)],
      message: "The preview cannot score your preferences. Add a different preference to see matching skills.",
    },
    {
      name: "one preference that can score",
      preferences: [preference("Nope", false), preference("Fire")],
      message: "No suggested skill matches your preferences. Change a preference or another choice.",
    },
  ])("names the cause for $name", ({ preferences, message }) => {
    expect(noListMessage({ preferences })).toBe(message);
  });
});

describe("the records of one name in the main skill menu (C1)", () => {
  const data = loadLocalPreviewData();
  const { main } = skillMenus(data);
  const { options } = mainSkillOptions(main, data, "", new Set());

  it("opens with the records of the name, and a different text searches all skills", () => {
    const parry = sameNameLabels(" parry ", main, options)!;
    expect(parry.length).toBeGreaterThan(1);
    expect(parry.every((label) => label.startsWith("Parry"))).toBe(true);
    expect(pickerMatches(options, undefined, "Parry", true, parry)).toEqual(parry);
    const typed = pickerMatches(options, undefined, "ice", false, parry);
    expect(typed).toContain("Ice Strike");
    expect(typed.every((label) => label.toLowerCase().includes("ice"))).toBe(true);
    // An empty field shows the full menu, because no name is left.
    expect(sameNameLabels("", main, options)).toBeUndefined();
    expect(pickerMatches(options, undefined, "", false)).toEqual(options);
  });

  it("has no such group for a name with one record, or when no record can be selected", () => {
    expect(sameNameLabels("Ice Strike", main, options)).toBeUndefined();
    expect(sameNameLabels("Nope", main, options)).toBeUndefined();
    expect(sameNameLabels("Parry", main, ["Ice Strike"])).toBeUndefined();
  });
});

describe("mechanic search with the local snapshot", () => {
  const data = loadLocalPreviewData();
  const { menu, emptyField, search } = mechanicSearch(data);
  const offered = new Map(search.map((item) => [item.name, item]));
  const isTag = (name: string) => data.objects.tags.some((tag) => tag.class === "mechanic" && tag.display === name);

  it("shows the mechanic tags that can score and the 15 build tags in the menu, in the order of the groups", () => {
    const names = menu.map(({ name }) => name);
    expect(names.filter(isTag)).toHaveLength(60);
    expect(names.filter((name) => !isTag(name)).sort()).toEqual(BUILD_TAGS.map(({ name }) => name).sort());
    const groups = names.map(groupOf).filter((name, index, all) => name !== all[index - 1]);
    // No tag and no build tag is in the group "Weaken enemies". The empty field adds keywords for it.
    expect(groups).toEqual(BUILD_TAG_GROUPS.map(({ name }) => name).filter((name) => name !== "Weaken enemies"));
    const tags = new Set(
      data.objects.tags.flatMap((tag) => (tag.class === "mechanic" && tag.display !== null ? [tag.display] : [])),
    );
    expect([...tags].filter((name) => !names.includes(name)).sort()).toEqual(["Cast", "Vaal"]);
    expect(search.filter((item) => names.includes(item.name))).toEqual(menu);
  });

  it("shows all nine groups in the empty field, with the main keywords of \"Weaken enemies\"", () => {
    const names = emptyField.map(({ name }) => name);
    expect(menuGroups(names, mechanicMenuInfo(search).groups).map(({ name }) => name)).toEqual(BUILD_TAG_GROUPS.map(({ name }) => name));
    expect(names.filter((name) => groupOf(name) === "Weaken enemies")).toEqual(["Stun", "Pinned", "Armour Break", "Exposure", "Blind", "Slow", "Maim", "Withered"]);
    // Nothing else changes: the other names are those of the menu, and each name can score.
    expect(emptyField.filter(({ name }) => groupOf(name) !== "Weaken enemies")).toEqual(menu);
    for (const { name, evidence, skills } of emptyField) expect(evidence !== null && skills > 0, name).toBe(true);
  });

  it("offers only names that give points in the ranking, with the match type of the ranking", () => {
    // No two offered names share a key, so no name replaces another one, and one ranking can check many names.
    // Two names can still share a tag, for example "Attack" and "Attack Speed".
    for (let start = 0; start < search.length; start += 25) {
      const part = search.slice(start, start + 25);
      const result = previewSkillList(
        toBuildIntent({ ...initialChoices, preferences: part.map(({ name }) => ({ mechanic: name, weight: "low" })) }),
        data,
      );
      if (!result.ok) throw new Error("Expected valid input");
      expect(result.ranking.preferences.map(({ requestedName, evidence }) => [requestedName, evidence])).toEqual(
        part.map(({ name, evidence }) => [name, evidence]),
      );
      const matched = new Set(result.ranking.rows.flatMap(({ matches }) => matches.map(({ preference }) => preference)));
      expect(part.filter(({ name }) => !matched.has(name)).map(({ name }) => name)).toEqual([]);
    }
  });

  it("leaves out a scoring name only for a reason or for a target that it offers already", () => {
    const names = [
      ...new Set([
        ...data.objects.keywords
          .filter((keyword) => keyword.class === "mechanic")
          .map((keyword) => keyword.term || keyword.id),
        ...data.modifiers.modifiers.map((modifier) => modifier.name),
      ]),
    ];
    const keys = new Set(search.flatMap(({ key }) => key));
    const hidden = new Set(
      data.modifiers.modifiers
        .filter((modifier) => hiddenNameReason(modifier, data.objects) !== null)
        .map((modifier) => `modifier:${modifier.id}`),
    );
    const missing = checkMechanics(names, data).filter(({ name, evidence }) => evidence !== null && !offered.has(name));
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.filter(({ key }) => !key.some((item) => hidden.has(item) || keys.has(item)))).toEqual([]);
  });

  it("offers 71 effects, and no name that skills do not change or that says nothing", () => {
    const effects = search.filter(({ isModifier }) => isModifier);
    expect(effects).toHaveLength(71);
    for (const name of [
      "Chance to drop an additional Divine Orb",
      "Travel Fee",
      "Gold found in this Area",
      "Cleave Attack Speed",
      "time",
      "target",
      "damage",
    ])
      expect(offered.has(name), name).toBe(false);
  });

  it("counts the skills that the list shows for each effect", () => {
    for (const { name, skills } of search.filter(({ isModifier }) => isModifier)) {
      const result = previewSkillList(
        toBuildIntent({ ...initialChoices, preferences: [{ mechanic: name, weight: "low" }] }),
        data,
      );
      if (!result.ok) throw new Error("Expected valid input");
      expect(result.ranking.rows.filter(({ matches }) => matches.length > 0).length, name).toBe(skills);
    }
  }, 60_000);

  it("offers one name for each target, so that the page accepts each pair", () => {
    expect(duplicatePreferences(["Projectile", "Projectiles"], data).size).toBe(1);
    expect(offered.has("Projectile")).toBe(true);
    expect(offered.has("Projectiles")).toBe(false);
    const keys = search.flatMap(({ key }) => key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("says how each kind of name scores", () => {
    const text = (name: string) => mechanicMatchText(offered.get(name)!);
    expect(text("Fire")).toBe("Skill tag, some by text *");
    expect(text("Attack")).toMatch(/^Skill tag/);
    expect(text("Attack Speed")).toBe("Effect · 7 skills change it");
    expect(text("Fire Resistance")).toBe("Effect · 2 skills change it");
    expect(text("Accuracy Rating")).toBe("Effect · 1 skill changes it");
    expect(text("Dash")).toBe("From the game data, some by text *");
    expect(text("Cooldown")).toBe("From a value in the game data");
    expect(text("Explode")).toBe("From the skill text *");
    expect(text("Ballista Totems")).toBe("text match (no tag exists), weaker evidence. The conditions are not confirmed.");
    // The number is that of the list, which counts a skill that causes it and a skill that uses it.
    expect(text("Bleeding")).toBe(`Ailment · ${offered.get("Bleeding")!.skills} skills can cause it or use it`);
    expect(search.every((item) => mechanicMatchText(item) !== "")).toBe(true);
  });

  it("says why a known name has no effect, and nothing for a name that scores or that is unknown", () => {
    const names = ["cast", "Vaal", "Attack Speed", "Fire", "Unrecognised mechanic fixture"];
    const none = "This has no effect on the score.";
    expect(checkMechanics(names, data).map(({ problem }) => problem)).toEqual([none, none, null, null, null]);
    const effects = ["grenade damage", "Minion Movement Speed", "Cast speed"];
    expect(checkMechanics(effects, data).map(({ problem }) => problem)).toEqual([
      "The tool found no skill that changes Grenade Damage. It has no effect on the score.",
      "The skills that the tool found only make Minion Movement Speed worse. It has no effect on the score.",
      null,
    ]);
    expect(checkMechanics([], data)).toEqual([]);
  });

  it("finds the menu tags in the name of an effect, without the tags that the player selected", () => {
    const add = (name: string, ...taken: string[]) =>
      tagsToAdd(
        checkMechanics([name], data)[0]!,
        menu,
        checkMechanics(taken, data).map(({ key }) => key),
      );
    expect(add("Grenade Damage")).toEqual(["Grenade"]);
    expect(add("Attack Speed")).toEqual(["Attack"]);
    expect(add("Attack Speed", "Attack")).toEqual([]);
    expect(add("Melee Physical Damage")).toEqual(["Melee", "Physical"]);
    expect(add("Melee Physical Damage", "Fire", "Melee")).toEqual(["Physical"]);
    // A tag, a tag that cannot score and an unknown name give no button.
    for (const name of ["Fire", "Cast speed", "Unknown grenade fixture"]) expect(add(name), name).toEqual([]);
  });
});
