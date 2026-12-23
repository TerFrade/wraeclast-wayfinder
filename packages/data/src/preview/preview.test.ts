import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { main as rankCli } from "../rank/rank-cli.js";
import { serializeRanking } from "../rank/rank.js";
import { previewSkills, readPreviewData, type PreviewData, type PreviewDataFile } from "./browser.js";
import { preparePreviewData } from "./prepare.js";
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

function preview(input: unknown, top = 10_000) {
  const result = previewSkills(input, data, top);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

describe("build preview transport", () => {
  it("reads the older preview file with class-level source labels", () => {
    const { uncutGemSources: _uncutGemSources, ...legacy } = wire;
    const old = readPreviewData({
      ...legacy,
      schemaVersion: "3.1",
      itemSources: legacy.itemSources.map(([id, { itemNames: _itemNames, ...source }]) => [id, source]),
    });
    const result = previewSkills({ ...base, target: { mainSkill: required("Alchemist's Boon") } }, old);
    if (!result.ok || result.ranking.locked === null) throw new Error("Expected the required skill");
    expect(result.labelsById.get(result.ranking.locked.id)?.sources).toEqual(["Skill gem", "Granted by amulet"]);
    // An old file has no effect links. The engine then stops, and does not say that no skill matches.
    const { skillEffects: _skillEffects, ...noEffects } = wire;
    const effect = { ...base, preferences: [{ mechanic: "Fire Resistance", weight: "high" }] };
    expect(() => previewSkills(effect, readPreviewData({ ...noEffects, schemaVersion: "3.1" }))).toThrow(/no skill effect links/);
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
    expect(() => readPreviewData({ ...wire, schemaVersion: "3.2" })).toThrow();
    const { skillSources: _skillSources, ...noSources } = wire;
    expect(() => readPreviewData(noSources)).toThrow(/no skill sources/);
    const { skillEffects: _skillEffects, ...noEffects } = wire;
    expect(() => readPreviewData(noEffects)).toThrow(/no skill effect links/);
    expect(previewSkills({ ...base, acquisitionMode: "invalid" }, data)).toMatchObject({
      ok: false,
      errors: [expect.objectContaining({ path: "acquisitionMode" })],
    });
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
