import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { main as rankCli } from "../rank/rank-cli.js";
import { skillSourceWays } from "../rank/needs.js";
import { serializeRanking } from "../rank/rank.js";
import { checkSkillAscendancies, exclusiveSources } from "./character.js";
import { previewSkills, readPreviewData, type PreviewOptions, type PreviewData, type PreviewDataFile } from "./browser.js";
import { preparePreviewData } from "./prepare.js";
import { requireCombinationSkills } from "../mechanics/combinations.js";
import { combinationSkills, loadAilmentFacts, skillAilmentsOf } from "../mechanics/load.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { serializeBlueprint } from "../blueprint/blueprint.js";

const fixture = JSON.parse(readFileSync(new URL("../rank/fixtures/lightning-bow.json", import.meta.url), "utf8"));
const unset = { mode: "engine_select", requestedName: null };
const required = (name: string) => ({ mode: "must_use", requestedName: name });
const base = {
  ...fixture,
  schemaVersion: "2g.1",
  gamePatch: null,
  character: { class: unset, ascendancy: unset },
  weapon: unset,
  hardRequirements: [],
  exclusions: [],
  preferences: [],
};

let data: PreviewData;
let wire: PreviewDataFile;
beforeAll(() => {
  wire = JSON.parse(JSON.stringify(preparePreviewData({ allowUnverified: true })));
  data = readPreviewData(wire);
}, 120_000);

function preview(input: unknown, top = 10_000, options?: PreviewOptions) {
  const result = previewSkills(input, data, top, options);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

describe("build preview transport", () => {
  it("names the Uncut Spirit Gem of Alchemist's Boon for the pinned patch", () => {
    // The source is bound to one patch label (prepare.ts). A new patch removes it until a person looks at it again.
    expect(wire.uncutGemSources).toEqual([["Metadata/Items/Gem/SkillGemAlchemistsBoon", "Uncut Spirit Gem (Level 4)"]]);
  });

  it("reads the older preview file with class-level source labels", () => {
    const { uncutGemSources: _uncutGemSources, ...legacy } = wire;
    const old = readPreviewData({
      ...legacy,
      schemaVersion: "3.1",
      itemSources: legacy.itemSources.map(([id, { itemNames: _itemNames, ...source }]) => [id, source]),
    });
    const result = previewSkills({ ...base, target: { mainSkill: required("Alchemist's Boon") } }, old);
    if (!result.ok || result.ranking.locked === null) throw new Error("Expected the required skill");
    const boon = old.objects.skills.find((skill) => skill.id === result.ranking.locked!.id)!;
    const { itemGrants: grants, ascendancyLinks: links, itemSources: sources } = old.rules;
    expect(skillSourceWays(boon, { grants, links, sources }, old.uncutGemSources)).toEqual(["Skill gem", "Granted by amulet"]);
    // An old file has no effect links. The engine then stops, and does not say that no skill matches.
    const { skillEffects: _skillEffects, ...noEffects } = wire;
    const effect = { ...base, preferences: [{ mechanic: "Fire Resistance", weight: "high" }] };
    expect(() => previewSkills(effect, readPreviewData({ ...noEffects, schemaVersion: "3.1" }))).toThrow(/no skill effect links/);
    // The same for the ailment facts. An input without an ailment preference does not need them.
    const { skillAilments: _skillAilments, ...noAilments } = wire;
    expect(() => previewSkills({ ...base, preferences: [{ mechanic: "Shock", weight: "high" }] }, readPreviewData({ ...noAilments, schemaVersion: "3.1" }))).toThrow(/no ailment facts/);
    expect(previewSkills(base, readPreviewData({ ...noAilments, schemaVersion: "3.1" }))).toMatchObject({ ok: true });
    const { combinationSkills: _combinationSkills, ...noCombinations } = wire;
    expect(() => requireCombinationSkills(readPreviewData({ ...noCombinations, schemaVersion: "3.1" }).combinationSkills)).toThrow(/no combination facts/);
  });

  it.each([
    ["Spark", ["Metadata/Items/Gems/SkillGemSpark", "Metadata/Items/Gem/SkillGemUniqueEarthboundTriggeredSpark"]],
    ["Decompose", ["Metadata/Items/Gems/SkillGemCorpseCloud", "Metadata/Items/Gems/SkillGemCorpsewadeCorpseCloud"]],
  ])("retains distinct selected source records for %s", (name, ids) => {
    const records = ids.map((id) => data.objects.skills.find((skill) => skill.id === id));
    expect(records.every((record) => record?.displayName === name && !data.hiddenSkillVariants.has(record.id))).toBe(true);
    const skills = ids.map((recordId) => ({ requestedName: name, selection: { recordId, snapshotId: data.snapshotId } }));
    const result = preview({ ...base, schemaVersion: "3b.1", requiredSkills: skills });
    expect(result.mapped.hard.requiredSkills.map((skill) => skill.resolvedId)).toEqual(ids);
    const stale = preview({ ...base, schemaVersion: "3b.1", requiredSkills: [{ ...skills[0], selection: { ...skills[0]!.selection, snapshotId: "wrong snapshot" } }] });
    expect(stale.mapped.hard.requiredSkills[0]).toMatchObject({ status: "unresolved", resolvedId: null });
    expect(JSON.parse(serializeBlueprint(stale.blueprint)).requiredSkills.items[0].selection).toEqual({ recordId: skills[0]!.selection.recordId, snapshotId: "wrong snapshot" });
  });

  it("keeps monster-only Spark effects out of the player gem set", () => {
    expect(data.objects.skills.some((skill) => skill.id === "VaalZealotLightningSpark" || skill.grantsSkills.includes("VaalZealotLightningSpark"))).toBe(false);
  });

  it("uses the selected record identity independently of display text", () => {
    const selection = { recordId: "Metadata/Items/Gems/SkillGemSpark", snapshotId: data.snapshotId };
    const result = preview({ ...base, schemaVersion: "3b.1", requiredSkills: [{ requestedName: "Old skill name", selection }] });
    expect(result.mapped.hard.requiredSkills[0]).toMatchObject({ status: "resolved", resolvedId: selection.recordId, resolvedName: "Spark" });
    const missing = preview({ ...base, schemaVersion: "3b.1", requiredSkills: [{ requestedName: "Spark", selection: { ...selection, recordId: "missing" } }] });
    expect(missing.mapped.hard.requiredSkills[0]).toMatchObject({ status: "unresolved", resolvedId: null });
  });
  it.each(["requiredSkills", "inspirationSkills"])("omits Ancestral Cry from suggestions when selected in %s", (role) => {
    const rows = preview(base).ranking.rows;
    const selected = rows.find((row) => row.name === "Ancestral Cry");
    expect(selected).toBeDefined();
    const result = preview({ ...base, schemaVersion: "3b.1", [role]: [{ requestedName: "Ancestral Cry" }] });
    const choices = role === "requiredSkills" ? result.mapped.hard.requiredSkills : result.mapped.inspiration.skills;
    expect(choices[0]).toMatchObject({ requestedName: "Ancestral Cry", resolvedId: selected!.id });
    const expected = rows.filter((row) => row.id !== selected!.id);
    expect(result.ranking.rows).toEqual(expected);
    expect(preview({ ...base, schemaVersion: "3b.1", [role]: [{ requestedName: "Ancestral Cry" }] }, 15).ranking.rows).toEqual(expected.slice(0, 15));
  });

  describe("with the option that keeps the selected skills", () => {
    const keep = { keepSelectedSkills: true };
    const rowIds = (input: unknown, options?: PreviewOptions) => preview(input, undefined, options).ranking.rows.map((row) => row.id);
    const idOf = (name: string) => data.objects.skills.find((skill) => skill.displayName === name)!.id;

    it.each(["requiredSkills", "inspirationSkills"])("does not change the list when the player selects a skill in %s", (role) => {
      const input = { ...base, schemaVersion: "3b.1", weapon: required("Bow"), preferences: [{ mechanic: "Fire", weight: "high" }] };
      const selected = { ...input, [role]: [{ requestedName: "Ancestral Cry" }] };
      const kept = preview(selected, undefined, keep);
      expect(kept.ranking.rows).toEqual(preview(input).ranking.rows);
      expect(kept.labelsById.get(idOf("Ancestral Cry"))?.label).toBe("Ancestral Cry");
      expect(rowIds(selected, { keepSelectedSkills: false })).toEqual(rowIds(selected));
      expect(rowIds(selected)).not.toContain(idOf("Ancestral Cry"));
    });

    it("changes nothing when no skill is selected, and does not put the main skill in the list", () => {
      const input = { ...base, target: { mainSkill: required("Arc") } };
      expect(preview(input, undefined, keep)).toEqual(preview(input));
      expect(rowIds(input, keep)).not.toContain(idOf("Arc"));
    });

    it("keeps a selected record that the duplicate rule hides", () => {
      const unique = data.objects.skills.find((skill) => skill.id.endsWith("/UniqueSkillGemHeraldOfIce"))!.id;
      const input = { ...base, schemaVersion: "3b.1", inspirationSkills: [{ requestedName: "Herald of Ice", selection: { recordId: unique, snapshotId: data.snapshotId } }] };
      expect(rowIds(base, keep)).not.toContain(unique);
      expect(rowIds(input)).not.toContain(unique);
      const kept = rowIds(input, keep);
      expect(kept.filter((id) => id !== unique)).toEqual(rowIds(base));
      expect(kept).toContain(unique);
    });

    it("does not keep a selected skill that the weapon, a Never use or a Must removes", () => {
      const input = { ...base, schemaVersion: "3b.1", inspirationSkills: [{ requestedName: "Ice Strike" }] };
      const rule = (requestedMechanic: string) => ({ requestedMechanic, scope: ["skills"], semanticMatchRequired: false });
      expect(rowIds(input, keep)).toContain(idOf("Ice Strike"));
      expect(rowIds({ ...input, weapon: required("Bow") }, keep)).not.toContain(idOf("Ice Strike"));
      expect(rowIds({ ...input, exclusions: [rule("Cold")] }, keep)).not.toContain(idOf("Ice Strike"));
      expect(rowIds({ ...input, hardRequirements: [rule("Fire")] }, keep)).not.toContain(idOf("Ice Strike"));
    });
  });

  it("gives the exclusive ascendancy of a skill, with the rule of the character check", () => {
    const idOf = (name: string) => data.objects.skills.find((skill) => skill.displayName === name)!.id;
    expect(exclusiveSources(idOf("Hollow Form"), data)).toEqual([{ characterClass: "Monk", ascendancy: "Martial Artist" }]);
    expect(exclusiveSources(idOf("Arc"), data)).toBeNull();
    expect(exclusiveSources("no such record", data)).toBeNull();
    // An ascendancy and a unique item both grant it, so the ascendancy is not the only source.
    expect(data.rules.ascendancyLinks.has(idOf("Life Remnants"))).toBe(true);
    expect(exclusiveSources(idOf("Life Remnants"), data)).toBeNull();
    const linked = [...data.rules.ascendancyLinks.keys()];
    const skills = linked.map((recordId) => ({ requestedName: "x", selection: { recordId, snapshotId: data.snapshotId } }));
    const { mapped } = preview({ ...base, schemaVersion: "3b.1", inspirationSkills: skills });
    expect(checkSkillAscendancies(mapped, data).interested.map((entry) => entry?.sources ?? null)).toEqual(linked.map((id) => exclusiveSources(id, data)));
    // An ascendancy that the data does not know gives no source, also when another one is known.
    const unknown = { ...data, rules: { ...data.rules, ascendancyLinks: new Map([[idOf("Hollow Form"), ["Martial Artist", "No such ascendancy"]]]) } };
    expect(exclusiveSources(idOf("Hollow Form"), unknown)).toBeNull();
  });

  it("keeps an unresolved required skill visible without changing the candidate ranking", () => {
    const result = preview({ ...base, schemaVersion: "3b.1", requiredSkills: [{ requestedName: "Unknown skill name" }] });
    expect(result.mapped.hard.requiredSkills[0]).toMatchObject({ requestedName: "Unknown skill name", status: "unresolved" });
    expect(result.blueprint.blocking).toEqual([]);
    expect(result.ranking.rows.map((row) => row.id)).toEqual(preview(base).ranking.rows.map((row) => row.id));
  });
  it("retains patch provenance and requires opt-in at preparation", () => {
    expect(() => preparePreviewData()).toThrow(/patch not verified/i);
    const { ranking } = preview(base);
    expect(ranking.snapshot.snapshotId).toBe(data.snapshotId);
    expect(ranking.snapshot.hasUnverifiedPatch).toBe(true);
    expect(ranking.rows.length).toBeGreaterThan(0);
  });

  it("rejects invalid data and returns field errors for invalid Build Intent", () => {
    expect(() => readPreviewData(undefined)).toThrow();
    expect(() => readPreviewData({ schemaVersion: "unknown" })).toThrow();
    expect(() => readPreviewData({ ...wire, schemaVersion: "3.8" })).toThrow();
    const { skillSources: _skillSources, ...noSources } = wire;
    expect(() => readPreviewData(noSources)).toThrow(/no skill sources/);
    const { skillEffects: _skillEffects, ...noEffects } = wire;
    expect(() => readPreviewData(noEffects)).toThrow(/no skill effect links/);
    const { skillAilments: _skillAilments, ...noAilments } = wire;
    expect(() => readPreviewData(noAilments)).toThrow(/no ailment facts/);
    const { combinationSkills: _combinationSkills, ...noCombinations } = wire;
    expect(() => readPreviewData(noCombinations)).toThrow(/no combination facts/);
    const { noWeaponRequirement: _noWeaponRequirement, ...noList } = wire;
    expect(() => readPreviewData(noList)).toThrow(/no list of skills without a weapon requirement/);
    expect(readPreviewData({ ...noList, schemaVersion: "3.1" }).noWeaponRequirement.size).toBe(0);
    const { weaponTexts: _weaponTexts, ...noTexts } = wire;
    expect(() => readPreviewData(noTexts)).toThrow(/no weapon texts/);
    expect(readPreviewData({ ...noTexts, schemaVersion: "3.1" }).weaponTexts.size).toBe(0);
    const { buildTags: _buildTags, ...noBuildTags } = wire;
    expect(() => readPreviewData(noBuildTags)).toThrow(/no build tags/);
    expect(readPreviewData({ ...noBuildTags, schemaVersion: "3.1" }).rules.buildTags).toBeUndefined();
    const { sampleGuides: _sampleGuides, ...noGuides } = wire;
    expect(wire.schemaVersion).toBe("3.10");
    expect(() => readPreviewData(noGuides)).toThrow(/no sample guides/);
    expect(readPreviewData({ ...noGuides, schemaVersion: "3.1" }).sampleGuides).toBeUndefined();
    const { campaign: _campaign, ...noCampaign } = wire;
    expect(() => readPreviewData(noCampaign)).toThrow(/no campaign rewards/);
    expect(readPreviewData({ ...noCampaign, schemaVersion: "3.1" }).campaign).toBeUndefined();
    expect(previewSkills({ ...base, acquisitionMode: "invalid" }, data)).toMatchObject({
      ok: false,
      errors: [expect.objectContaining({ path: "acquisitionMode" })],
    });
  });

  it("has the same ailment and combination facts as the loader", () => {
    const facts = loadAilmentFacts(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }), data.objects.skills);
    // The page data is JSON, so it does not keep a field with no value.
    const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
    expect(json([...requireCombinationSkills(data.combinationSkills)])).toEqual(json([...combinationSkills(data.objects.skills, facts)]));
    expect(json([...data.rules.skillAilments!])).toEqual(json([...skillAilmentsOf(facts)]));
  });

  it("rejects a preview file that mixes data snapshots", () => {
    const { modifiers } = wire;
    expect(() => readPreviewData({ ...wire, modifiers: { ...modifiers, patch: "8.8.8" } })).toThrow(/same snapshot/);
    expect(() => readPreviewData({ ...wire, modifiers: { ...modifiers, sources: [] } })).toThrow(/same snapshot/);
    expect(() => readPreviewData({
      ...wire,
      modifiers: { ...modifiers, hasUnverifiedPatch: !modifiers.hasUnverifiedPatch },
    })).toThrow(/patch verification status/);
  });

  it("keeps a required skill when it conflicts and explains an ambiguous name", () => {
    const weapon = required("Dagger");
    const { ranking } = preview({ ...base, weapon, offHand: required("Buckler"), target: { mainSkill: required("Fulmination") } });
    expect(ranking.locked).toMatchObject({ name: "Fulmination", weapon: "not-usable" });
    expect(ranking.locked?.warnings.join(" ")).toContain("CONFLICT");
    const ambiguous = preview({ ...base, target: { mainSkill: required("Spark") } }).ranking;
    expect(ambiguous.locked).toBeNull();
    expect(ambiguous.lockedProblem).toContain("Spark");
  });

  it("preserves off-hand filtering, evidence and unknown preferences", () => {
    const input = {
      ...base,
      weapon: required("Dagger"),
      preferences: ["Attack speed", "Area of Effect", "Projectilezs"].map((mechanic) => ({ mechanic, weight: "high" })),
    };
    expect(preview(input).ranking.weapon.equipmentPair).toBeNull();
    const sceptre = preview({ ...input, offHand: required("Sceptre") }).ranking;
    const buckler = preview({ ...input, offHand: required("Buckler") }).ranking;
    const wand = preview({ ...input, offHand: required("Wand") }).ranking;
    expect(sceptre.preferences.map(({ used }) => used)).toEqual([true, true, false]);
    expect(sceptre.rows.some(({ name }) => name === "Fulmination")).toBe(true);
    expect(buckler.rows.some(({ name }) => name === "Fulmination")).toBe(false);
    expect(sceptre.rows.some(({ name }) => name === "Galvanic Field")).toBe(false);
    expect(wand.weapon.equipmentPair?.state).toBe("conflict");
    expect(wand.blocking.length).toBeGreaterThan(0);
  });

  it("can return an empty candidate pool", () => {
    const empty = { ...data, objects: { ...data.objects, skills: [] } };
    expect(previewSkills(base, empty)).toMatchObject({ ok: true, ranking: { rows: [] } });
  });

  it("groups evidenced Herald variants for display and keeps unique-only skills", () => {
    const all = preview(base).ranking.rows;
    expect(all.filter((row) => row.name === "Herald of Ice")).toHaveLength(1);
    expect(all.find((row) => row.name === "Herald of Ice")?.id).toContain("/SkillGemHeraldOfIce");
    expect(preview({ ...base, target: { mainSkill: required("Herald of Ice") } }).ranking.locked?.id).toContain("/SkillGemHeraldOfIce");
    expect(all.some((row) => row.name === "Arctic Cyclone")).toBe(true);
    expect(data.objects.skills.some((skill) => skill.id.includes("UniqueSkillGemHeraldOfIce"))).toBe(true);
    const normalId = data.objects.skills.find((skill) => skill.id.endsWith("/SkillGemHeraldOfIce"))!.id;
    const unavailableNormal = previewSkills(base, { ...data, unavailableSkillIds: new Set([normalId]) }, 10_000);
    if (!unavailableNormal.ok) throw new Error(JSON.stringify(unavailableNormal.errors));
    expect(unavailableNormal.ranking.rows.find((row) => row.name === "Herald of Ice")?.id).toContain("/UniqueSkillGemHeraldOfIce");
    const differentRequirements = { ...data, rules: { ...data.rules, weaponRequirements: new Map([...data.rules.weaponRequirements, [normalId, "Bow"]]) } };
    const withDagger = previewSkills({ ...base, weapon: required("Dagger") }, differentRequirements, 10_000);
    if (!withDagger.ok) throw new Error(JSON.stringify(withDagger.errors));
    expect(withDagger.ranking.rows.find((row) => row.name === "Herald of Ice")?.id).toContain("/UniqueSkillGemHeraldOfIce");
    const lockedConflict = previewSkills({ ...base, weapon: required("Dagger"), target: { mainSkill: required("Herald of Ice") } }, differentRequirements, 10_000);
    if (!lockedConflict.ok) throw new Error(JSON.stringify(lockedConflict.errors));
    expect(lockedConflict.ranking.locked).toMatchObject({ id: normalId, weapon: "not-usable" });
    expect(lockedConflict.ranking.rows.find((row) => row.name === "Herald of Ice")?.id).toContain("/UniqueSkillGemHeraldOfIce");
    const uniqueId = data.objects.skills.find((skill) => skill.id.endsWith("/UniqueSkillGemHeraldOfIce"))!.id;
    const normal = data.objects.skills.find((skill) => skill.id === normalId)!;
    const weaponRequirements = new Map(data.rules.weaponRequirements);
    weaponRequirements.delete(normalId);
    weaponRequirements.set(uniqueId, "Bow");
    const poe2dbRequirements = new Map(data.rules.poe2dbRequirements);
    poe2dbRequirements.delete(normalId);
    const weaponLists = new Map(data.rules.weaponLists);
    normal.grantsSkills.forEach((id) => weaponLists.set(id, ["Unmapped weapon"]));
    const uncertain = previewSkills({ ...base, weapon: required("Bow") }, { ...data, rules: { ...data.rules, weaponRequirements, poe2dbRequirements, weaponLists } }, 10_000);
    if (!uncertain.ok) throw new Error(JSON.stringify(uncertain.errors));
    expect(uncertain.ranking.rows.find((row) => row.id === normalId)?.weapon).toBe("unknown");
    expect(uncertain.ranking.rows.find((row) => row.id === uniqueId)?.weapon).toBe("usable");
    const withInspiration = preview({ ...base, target: { mainSkill: required("Herald of Ice") }, inspirationSkills: [{ requestedName: "Herald of Ice" }] });
    expect(withInspiration.mapped.inspiration.skills[0]?.status).toBe("ambiguous");
    const explicit = preview({ ...base, target: { mainSkill: { ...required("Herald of Ice"), sourceType: "unique" } } });
    expect(explicit.mapped.hard.mainSkill.status).toBe("not-checkable");
  });

  it("hides skills with unavailable weapon requirements before slicing and preserves unknowns", () => {
    const all = preview(base);
    const full = previewSkills(base, { ...data, unavailableSkillIds: new Set() }, 10_000);
    if (!full.ok) throw new Error(JSON.stringify(full.errors));
    const flail = data.objects.skills.find((skill) => skill.displayName === "Flail Strike")!;
    expect(data.unavailableSkillIds.has(flail.id)).toBe(true);
    expect(all.ranking.rows.some((row) => row.id === flail.id)).toBe(false);
    expect(all.ranking.rows.some((row) => row.name === "Axe Slash")).toBe(false);
    expect(all.ranking.rows.some((row) => row.name === "Claw Stab")).toBe(false);
    expect(all.ranking.rows.some((row) => row.name === "Spear Throw")).toBe(true);
    const expected = full.ranking.rows.filter((row) => !data.unavailableSkillIds.has(row.id));
    expect(preview(base, 15).ranking.rows).toEqual(expected.slice(0, 15));
    expect(all.ranking.counts.ranked).toBe(expected.length);
    expect(all.hiddenUnavailable).toBeGreaterThan(0);

    const refused = preview({ ...base, target: { mainSkill: required("Flail Strike") } });
    expect(refused.ranking.locked).toBeNull();
    expect(refused.mapped.hard.mainSkill).toMatchObject({ refused: true, reason: "Flail Strike is not available in the game. Choose a different skill." });
  });

  it("uses only closed weapon evidence and reevaluates after an availability change", () => {
    const [axe] = wire.objects.skills.filter((skill) => skill.displayName === "Axe Slash");
    const [part] = axe!.grantsSkills;
    const withList = (ids: string[]) => readPreviewData({ ...wire, weaponLists: [...wire.weaponLists, [part, ids]] });
    expect(withList(["One Handed Axe"]).unavailableSkillIds.has(axe!.id)).toBe(true);
    expect(withList(["One Handed Axe", "Staff"]).unavailableSkillIds.has(axe!.id)).toBe(false);
    expect(withList(["One Handed Axe", "UnknownType"]).unavailableSkillIds.has(axe!.id)).toBe(false);

    const flail = wire.objects.skills.find((skill) => skill.displayName === "Flail Strike")!;
    const objects = {
      ...wire.objects,
      weaponTypes: wire.objects.weaponTypes.map((weapon) => weapon.id === "Flail"
        ? { ...weapon, inGame: { ...weapon.inGame, state: "in-game" } }
        : weapon),
    };
    expect(readPreviewData({ ...wire, objects }).unavailableSkillIds.has(flail.id)).toBe(false);
  });

  it("matches the rank CLI JSON after transport with the browser availability filter disabled", () => {
    const input = {
      ...base,
      weapon: required("Dagger"),
      offHand: required("Buckler"),
      target: { mainSkill: required("Fulmination") },
      preferences: [{ mechanic: "Attack speed", weight: "high" }, { mechanic: "Area of Effect", weight: "medium" }],
    };
    const temp = mkdtempSync(join(tmpdir(), "wayfinder-preview-"));
    const file = join(temp, "intent.json");
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    try {
      writeFileSync(file, JSON.stringify(input));
      expect(rankCli(["--file", file, "--allow-unverified", "--top", "20", "--json"])).toBe(0);
      const result = previewSkills(input, { ...data, unavailableSkillIds: new Set() }, 20, { includeAllSkillRecords: true });
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      expect(write.mock.calls[0]?.[0]).toBe(serializeRanking(result.ranking));
    } finally {
      write.mockRestore();
      rmSync(temp, { recursive: true });
    }
  });
});
