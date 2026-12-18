import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { previewSkills, readPreviewData } from "../../data/src/preview/browser.js";
import { initialChoices, toBuildIntent } from "./form.js";
import { mapIntent } from "../../data/src/intent/map.js";
import { duplicatePreferences, reconcileSkillChoices, mainSkillConflicts, mainSkillOptions, skillOptionLabels, skillSuggestions } from "./suggestions.js";

const file = new URL("../public/build/preview-data.json", import.meta.url);
describe.skipIf(!existsSync(file))("skill suggestions from the local snapshot", () => {
  it("prioritizes verified Martial Artist skills and keeps the remaining choices available", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const skills = data.objects.skills.filter(({ displayName }) => ["Ice Strike", "Hollow Form", "Hollow Resonance", "Hollow Focus"].includes(displayName));
    const result = mainSkillOptions(skills, data.rules.ascendancyLinks, "Martial Artist", new Set(["hollow focus"]));
    expect(result.options.slice(0, 2).sort()).toEqual(["Hollow Form", "Hollow Resonance"]);
    expect(result.options[2]).toBe("Ice Strike");
    expect(result.dividerBefore).toBe("Ice Strike");
    expect(result.descriptions.get("Hollow Form")).toBe("Martial Artist skill");
    const neutral = mainSkillOptions(skills, data.rules.ascendancyLinks, "Deadeye", new Set());
    expect(neutral.dividerBefore).toBeUndefined();
    expect(neutral.options).toContain("Hollow Form");
    expect(neutral.descriptions.get("Hollow Form")).toBe("Martial Artist skill");
  });
  it("detects an additional skill chosen as the main skill", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const choices = { ...initialChoices, additionalSkills: [{ name: "Alchemist's Boon", mode: "required" as const }] };
    expect(mainSkillConflicts(" alchemist's boon ", choices, data)).toBe(true);
    expect(mainSkillConflicts("Ice Strike", choices, data)).toBe(false);
    expect(mainSkillConflicts("", choices, data)).toBe(false);
  });

  it("fills open character choices for an exclusive required source and preserves conflicts", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const ids = new Set(data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id));
    const fill = (choices: Parameters<typeof reconcileSkillChoices>[0]) => reconcileSkillChoices(choices, data, ids).choices;
    const main = { ...initialChoices, mainSkill: "Demon Form" };
    expect(fill(main)).toMatchObject({ characterClass: "Witch", ascendancy: "Infernalist", mainSkill: "Demon Form" });
    expect(fill({ ...main, characterClass: "Witch" })).toMatchObject({ characterClass: "Witch", ascendancy: "Infernalist" });
    const locked = { ...main, characterClass: "Duelist", ascendancy: "Knight" };
    expect(fill(locked)).toEqual(locked);
    const switched = reconcileSkillChoices(locked, data, ids, true);
    expect(switched.choices).toMatchObject({ characterClass: "Witch", ascendancy: "Infernalist", inferredCharacter: { characterClass: true, ascendancy: true } });
    expect(switched.notice).toContain("Demon Form requires Witch / Infernalist");
    expect(reconcileSkillChoices({ ...switched.choices, mainSkill: "Ice Strike" }, data, ids, true).choices).toMatchObject({ characterClass: "", ascendancy: "" });
    const incompatible = { ...locked, additionalSkills: [{ name: "Hollow Form", mode: "required" as const }] };
    expect(reconcileSkillChoices(incompatible, data, ids, true).choices).toEqual(incompatible);
    expect(fill({ ...main, characterClass: "Duelist" })).toMatchObject({ characterClass: "Duelist", ascendancy: "" });
    const extra = { ...initialChoices, additionalSkills: [{ name: "Demon Form", mode: "required" as const }] };
    const inferred = fill(extra);
    expect(inferred).toMatchObject({ characterClass: "Witch", ascendancy: "Infernalist", inferredCharacter: { characterClass: true, ascendancy: true } });
    const interest = { ...extra, additionalSkills: [{ name: "Demon Form", mode: "interested" as const }] };
    expect(fill(interest)).toEqual(interest);
    expect(fill({ ...inferred, additionalSkills: interest.additionalSkills })).toEqual(interest);
    expect(fill({ ...inferred, additionalSkills: [] })).toEqual(initialChoices);
    const fixed = { ...inferred, inferredCharacter: initialChoices.inferredCharacter };
    expect(fill({ ...fixed, additionalSkills: [] })).toMatchObject({ characterClass: "Witch", ascendancy: "Infernalist" });
    const partial = fill({ ...extra, characterClass: "Witch" });
    expect(fill({ ...partial, additionalSkills: [] })).toMatchObject({ characterClass: "Witch", ascendancy: "" });
    expect(fill({ ...main, additionalSkills: [{ name: "Hollow Form", mode: "required" }] })).toMatchObject({ characterClass: "", ascendancy: "" });
  });

  it("finds a common source when skills individually fit different ascendancies of the selected class", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const demon = data.objects.skills.find((skill) => skill.displayName === "Demon Form")!;
    const hollow = data.objects.skills.find((skill) => skill.displayName === "Hollow Form")!;
    data.rules.ascendancyLinks.set(demon.id, ["Infernalist", "Invoker"]);
    data.rules.ascendancyLinks.set(hollow.id, ["Infernalist", "Martial Artist"]);
    const choices = { ...initialChoices, characterClass: "Monk", mainSkill: "Demon Form", additionalSkills: [{ name: "Hollow Form", mode: "required" as const }] };
    const result = previewSkills(toBuildIntent(choices), data);
    if (!result.ok) throw new Error("Expected a valid input");
    expect(result.characterSources.common).toEqual([{ characterClass: "Witch", ascendancy: "Infernalist" }]);
    expect(result.characterSources.compatible).toEqual([]);
    expect(result.characterSources.blocking).toEqual(["No single required skill source matches the selected character."]);
  });

  it("keeps character choices open when the skill has another recorded source or cannot resolve", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const ids = new Set(data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id));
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

  it.each(["required", "interested"] as const)("removes the last skill-derived preference but keeps manual preferences (%s)", (mode) => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const selected = { ...initialChoices, mainSkill: "Ice Strike", additionalSkills: [{ name: "Alchemist's Boon", mode }] };
    const from = (choices: typeof initialChoices) => {
      const mapped = mapIntent(toBuildIntent(choices), data.objects, undefined, data.modifiers);
      return skillSuggestions([mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills], data);
    };
    expect(from(selected)).toContain("Aura");
    const preference = { mechanic: "Aura", weight: "high" as const };
    const ids = new Set(data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id));
    const removed = reconcileSkillChoices({ ...selected, additionalSkills: [], preferences: [{ ...preference, source: "skill" }] }, data, ids).choices;
    expect(from(removed)).not.toContain("Aura");
    expect(toBuildIntent(removed).preferences).toEqual([]);
    const manual = reconcileSkillChoices({ ...selected, additionalSkills: [], preferences: [{ ...preference, source: "manual" }] }, data, ids).choices;
    expect(toBuildIntent(manual).preferences).toEqual([preference]);
    const legacy = reconcileSkillChoices({ ...selected, additionalSkills: [], preferences: [preference] }, data, ids).choices;
    expect(toBuildIntent(legacy).preferences).toEqual([preference]);
  });
  it("reconciles overlapping skill suggestions and preserves their weights through main and additional skill changes", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const ids = new Set(data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id));
    const choices = { ...initialChoices, mainSkill: "Ice Strike", additionalSkills: [{ name: "Ancestral Cry", mode: "interested" as const }], preferences: [
      { mechanic: "Attack", weight: "high" as const, source: "skill" as const },
      { mechanic: "Strike", weight: "low" as const, source: "skill" as const },
      { mechanic: "Warcry", weight: "medium" as const, source: "skill" as const },
    ] };
    const changedMain = reconcileSkillChoices({ ...choices, mainSkill: "Demon Form" }, data, ids, true).choices;
    expect(changedMain.preferences).toEqual([choices.preferences[0], choices.preferences[2]]);
    const removedExtra = reconcileSkillChoices({ ...choices, additionalSkills: [] }, data, ids).choices;
    expect(removedExtra.preferences).toEqual([choices.preferences[0], choices.preferences[1]]);
    const removedBoth = reconcileSkillChoices({ ...changedMain, additionalSkills: [] }, data, ids).choices;
    expect(removedBoth.preferences).toEqual([]);
  });
  it("identifies duplicate names and resolved aliases without combining distinct preferences", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    expect([...duplicatePreferences(["Chaining", " chaining ", "Attack", "Attack speed"], data)]).toEqual([[1, 0]]);
    expect([...duplicatePreferences(["Projectile", "Projectiles"], data)]).toEqual([[1, 0]]);
    expect([...duplicatePreferences(["Chain", "Chaining"], data)]).toEqual([[1, 0]]);
    expect([...duplicatePreferences(["Pack", "Pack Companion"], data)]).toEqual([[1, 0]]);
    expect([...duplicatePreferences(["unknown term", " UNKNOWN TERM "], data)]).toEqual([[1, 0]]);
  });
  it("shows recognised Ice Strike tags without inventing Chain", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const suggestionsFor = (mainSkill: string) => skillSuggestions([mapIntent(toBuildIntent({ ...initialChoices, mainSkill }), data.objects).hard.mainSkill], data);
    const suggestions = suggestionsFor("Ice Strike");
    expect(suggestions).toContain("Cold");
    expect(suggestions).not.toContain("Chaining");
    expect(suggestionsFor("Icestrike")).toEqual([]);
    expect(suggestionsFor("Spark")).toContain("Lightning");
  });

  it("combines the main skill and both additional roles with equivalent tags listed once", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const mapped = mapIntent(toBuildIntent({ ...initialChoices, mainSkill: "Ice Strike", additionalSkills: [
      { name: "Spark", mode: "required", selection: { recordId: "Metadata/Items/Gems/SkillGemSpark", snapshotId: data.snapshotId } },
      { name: "Archmage", mode: "interested" },
    ] }), data.objects);
    const suggestions = skillSuggestions([mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills], data);
    expect(suggestions).toEqual(expect.arrayContaining(["Cold", "Lightning", "Persistent"]));
    expect(duplicatePreferences(suggestions, data).size).toBe(0);
  });

  it("gives same-name gem and unique skill records distinct readable labels", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const labels = skillOptionLabels(data.objects.skills.filter((skill) => ["Spark", "Decompose", "Leylines"].includes(skill.displayName)), data);
    expect(labels.get("Metadata/Items/Gems/SkillGemSpark")).toBe("Spark · Skill gem");
    expect(labels.get("Metadata/Items/Gem/SkillGemUniqueEarthboundTriggeredSpark")).toBe("Spark · Unique skill");
    expect(labels.get("Metadata/Items/Gems/SkillGemCorpseCloud")).toBe("Decompose · Wand skill");
    expect(labels.get("Metadata/Items/Gems/SkillGemCorpsewadeCorpseCloud")).toBe("Decompose · Item source");
    expect(labels.get("Metadata/Items/Gem/SkillGemAscendancyLeylines")).toBe("Leylines · Infiltrator skill");
  });

  it("changes candidate scores when preference weights change", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const input = { ...initialChoices, mainSkill: "Ice Strike", weapon: "Quarterstaves", preferences: [
      { mechanic: "AoE", weight: "low" as const }, { mechanic: "Attack", weight: "medium" as const },
    ] };
    const first = previewSkills(toBuildIntent(input), data, 1000);
    const second = previewSkills(toBuildIntent({ ...input, preferences: [
      { mechanic: "AoE", weight: "high" }, { mechanic: "Attack", weight: "medium" },
    ] }), data, 1000);
    if (!first.ok || !second.ok) throw new Error("Expected valid input");
    const row = first.ranking.rows.find((item) => item.matches.length === 2);
    expect(row).toBeDefined();
    expect(row!.score).toBe(3);
    expect(second.ranking.rows.find((item) => item.id === row!.id)?.score).toBe(6);
  });

  it("keeps a required Ice Strike and distinguishes a Hollow Palm possibility from a baseline mismatch", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    for (const [weapon, state] of [["Quarterstaves", "usable"], ["Unarmed", "unknown"], ["Dagger", "not-usable"]] as const) {
      const result = previewSkills(toBuildIntent({ ...initialChoices, mainSkill: "Ice Strike", weapon }), data, 1);
      if (!result.ok) throw new Error("Expected valid input");
      expect(result.ranking.locked).toMatchObject({ name: "Ice Strike", weapon: state });
      expect(result.ranking.locked?.warnings.some((warning) => warning.startsWith("CONFLICT:"))).toBe(state === "not-usable");
    }
  });

  it("reports uncertainty when only an unconfirmed weapon-pair rule rules out a required skill", () => {
    const data = readPreviewData(JSON.parse(readFileSync(file, "utf8")));
    const result = previewSkills(toBuildIntent({ ...initialChoices, mainSkill: "Chaos Bolt", weapon: "Spears" }), data, 1);
    if (!result.ok) throw new Error("Expected valid input");
    expect(result.ranking.locked).toMatchObject({ name: "Chaos Bolt", weapon: "unknown" });
    expect(result.ranking.locked?.warnings.some((warning) => warning.startsWith("CONFLICT:"))).toBe(false);
  });
});
