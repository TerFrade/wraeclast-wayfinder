import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { main as blueprintCli } from "../blueprint/blueprint-cli.js";
import { main as intentCli } from "../intent/intent-cli.js";
import { INTENT_SCHEMA_VERSION } from "../intent/schema.js";
import { main as rankCli } from "../rank/rank-cli.js";
import { previewSkills, readPreviewData, type PreviewData } from "./browser.js";
import { preparePreviewData } from "./prepare.js";
import { isEmptyRecord } from "./skill-visibility.js";

const fixture = JSON.parse(readFileSync(new URL("../rank/fixtures/lightning-bow.json", import.meta.url), "utf8"));
const unset = { mode: "engine_select", requestedName: null };
const REASONS: Record<string, string> = {
  "Flail Strike": "Flail Strike is not available in the game. Choose a different skill.",
  "Mace Strike": "Mace Strike is a basic weapon attack. Choose a skill from the list.",
  "Playtest Slam": "Playtest Slam is a test skill of the developers. Choose a different skill.",
};
const HERALD = "Metadata/Items/Gems/UniqueSkillGemHeraldOfIce";

const intentOf = (main: Record<string, unknown> | null, required: object[] = [], interested: object[] = []) => ({
  ...fixture,
  schemaVersion: INTENT_SCHEMA_VERSION,
  gamePatch: null,
  character: { class: unset, ascendancy: unset },
  weapon: unset,
  hardRequirements: [],
  exclusions: [],
  preferences: [],
  target: { mainSkill: main === null ? unset : { mode: "must_use", ...main } },
  requiredSkills: required,
  inspirationSkills: interested,
});

let data: PreviewData;
let folder: string;
beforeAll(() => {
  data = readPreviewData(JSON.parse(JSON.stringify(preparePreviewData({ allowUnverified: true }))));
  folder = mkdtempSync(join(tmpdir(), "refused-"));
}, 120_000);
afterAll(() => rmSync(folder, { recursive: true, force: true }));

function preview(input: unknown) {
  const result = previewSkills(input, data);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

/** The JSON output of a command-line tool that runs in this process. */
function output(cli: (argv: string[]) => number, input: unknown) {
  const file = join(folder, "intent.json");
  writeFileSync(file, JSON.stringify(input));
  let text = "";
  const write = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    text += String(chunk);
    return true;
  });
  try {
    expect(cli(["--file", file, "--allow-unverified", "--json"])).toBe(0);
  } finally {
    write.mockRestore();
  }
  return JSON.parse(text);
}

describe("a skill that no menu offers (D-088)", () => {
  const names = Object.keys(REASONS);
  // Each name is in each role one time.
  const rotations = names.map((_, start) => names.map((_name, index) => names[(start + index) % names.length]!));

  it.each(rotations)("%s, %s and %s are refused with the reason, on the page and in the three tools", (main, required, interested) => {
    const input = intentOf({ requestedName: main }, [{ requestedName: required }], [{ requestedName: interested }]);
    const refused = (name: string) => ({ requestedName: name, status: "unresolved", resolvedId: null, refused: true, reason: REASONS[name] });
    const page = preview(input);
    expect(page.mapped.hard.mainSkill).toMatchObject(refused(main));
    expect(page.mapped.hard.requiredSkills[0]).toMatchObject(refused(required));
    expect(page.mapped.inspiration.skills[0]).toMatchObject(refused(interested));
    expect(page.ranking.locked).toBeNull();

    const mapped = output(intentCli, input);
    expect(mapped.hard.mainSkill).toEqual(page.mapped.hard.mainSkill);
    expect(mapped.hard.requiredSkills).toEqual(page.mapped.hard.requiredSkills);
    expect(mapped.inspiration.skills).toEqual(page.mapped.inspiration.skills);

    const blueprint = JSON.stringify(output(blueprintCli, input));
    for (const name of names) expect(blueprint).toContain(REASONS[name]);

    const ranking = output(rankCli, input);
    expect(ranking.locked).toBeNull();
    expect(ranking.lockedProblem).toBe(page.ranking.lockedProblem);
    expect(JSON.stringify(ranking)).toContain(REASONS[main]);
  }, 120_000);

  it("refuses only the record without a description and types in its active parts, and the list leaves it out (D-105)", () => {
    const empty = data.objects.skills.filter(isEmptyRecord);
    expect(empty.map(({ displayName }) => displayName)).toEqual(["Removed Skill"]);
    const [removed] = empty as [(typeof empty)[number]];
    const result = previewSkills(intentOf({ requestedName: "Removed Skill" }, [{ requestedName: "Removed Skill" }]), data, 10_000);
    if (!result.ok) throw new Error("Expected valid input");
    const refused = { status: "unresolved", resolvedId: null, refused: true, reason: "Removed Skill has no description and no types in the game data. Choose a different skill." };
    expect(result.mapped.hard.mainSkill).toMatchObject(refused);
    expect(result.mapped.hard.requiredSkills[0]).toMatchObject(refused);
    expect(result.ranking.rows.length).toBeGreaterThan(300);
    expect(result.ranking.rows.map(({ id }) => id)).not.toContain(removed.id);
    // One text or one type in a part that the player uses is enough. The parts of a support do not count.
    const withPart = (change: object) => ({ ...removed, grantedSkills: [{ ...removed.grantedSkills[0]!, ...change }] });
    expect(isEmptyRecord(withPart({ description: "Text" }))).toBe(false);
    expect(isEmptyRecord(withPart({ activeSkillTypes: ["Spell"] }))).toBe(false);
    expect(isEmptyRecord({ ...removed, grantedSkills: [...removed.grantedSkills, { ...removed.grantedSkills[0]!, id: "Second", description: "Text" }] })).toBe(false);
    expect(isEmptyRecord({ ...removed, grantedSkills: [...removed.grantedSkills, { ...removed.grantedSkills[0]!, id: "SupportSecondPlayer", description: "Text" }] })).toBe(true);
    expect(isEmptyRecord({ ...removed, grantedSkills: [] })).toBe(false);
  }, 60_000);

  it("refuses a selected record too, not only a name", () => {
    const flail = data.objects.skills.find((skill) => skill.displayName === "Flail Strike")!;
    const selection = { recordId: flail.id, snapshotId: data.snapshotId };
    const { hard } = preview(intentOf({ requestedName: "Flail Strike", selection }, [{ requestedName: "Flail Strike", selection }])).mapped;
    expect(hard.mainSkill).toMatchObject({ refused: true, resolvedId: null });
    expect(hard.requiredSkills[0]).toMatchObject({ refused: true, resolvedId: null });
  });

  it("refuses a hidden duplicate only as a main skill, also in the tools, and accepts a request for a unique source", () => {
    const selection = { recordId: HERALD, snapshotId: data.snapshotId };
    expect(data.hiddenSkillVariants.has(HERALD)).toBe(true);
    const input = intentOf({ requestedName: "Herald of Ice", selection }, [], [{ requestedName: "Herald of Ice", selection }]);
    const page = preview(input);
    const reason = "Herald of Ice from this source can only be an additional skill. Choose the Herald of Ice from the main skill list.";
    expect(page.mapped.hard.mainSkill).toMatchObject({ status: "unresolved", resolvedId: null, refused: true, reason });
    expect(page.mapped.inspiration.skills[0]).toMatchObject({ status: "resolved", resolvedId: HERALD });
    const tool = output(intentCli, input);
    expect(tool.hard.mainSkill).toEqual(page.mapped.hard.mainSkill);
    expect(tool.inspiration.skills).toEqual(page.mapped.inspiration.skills);
    expect(JSON.stringify(output(blueprintCli, input))).toContain(reason);
    expect(JSON.stringify(output(rankCli, input))).toContain(reason);

    const normal = preview(intentOf({ requestedName: "Herald of Ice" })).mapped.hard.mainSkill;
    expect(normal).toMatchObject({ status: "resolved", resolvedId: HERALD.replace("/UniqueSkillGem", "/SkillGem") });
    const unique = preview(intentOf({ requestedName: "Herald of Ice", selection, sourceType: "unique" }));
    expect(unique.mapped.hard.mainSkill.reason).not.toMatch(/Choose/);
    expect(unique.mapped.hard.mainSkill).toMatchObject({ status: "not-checkable", sourceCheck: "not-checkable-yet" });
    expect(unique.mapped.hard.mainSkill.refused).toBeUndefined();
  }, 60_000);
});

describe("the rules for a selected skill", () => {
  const rule = (requestedMechanic: string) => ({ requestedMechanic, scope: ["skills"], semanticMatchRequired: false });
  const problems = (main: string, extra: object, required: object[] = [], interested: object[] = []) =>
    preview({ ...intentOf({ requestedName: main }, required, interested), ...extra }).ruleProblems;

  it("blocks on a Never use that the main skill has, with the evidence and the reviewed reason", () => {
    expect(problems("Ball Lightning", { exclusions: [rule("Lightning")] })).toMatchObject([{ kind: "never", role: "main", mechanic: "Lightning", evidence: "tag", reason: null, blocking: true }]);
    expect(problems("Ball Lightning", { exclusions: [rule("Fire")] })).toMatchObject([
      { evidence: "decision", reason: "The skill consumes a Fire Infusion to create Ignited Ground and a Fire explosion.", blocking: true },
    ]);
    const result = preview({ ...intentOf({ requestedName: "Ball Lightning" }), exclusions: [rule("Lightning")] });
    expect(result.ranking.locked?.warnings).toEqual([expect.stringMatching(/^CONFLICT: .*excluded "Lightning"/)]);
  });

  it("gives no reviewed reason for a different snapshot", () => {
    const other = { ...data, snapshotId: "other" };
    const result = previewSkills({ ...intentOf({ requestedName: "Ball Lightning" }), exclusions: [rule("Fire")] }, other);
    expect(result.ok && result.ruleProblems).toMatchObject([{ evidence: "decision", reason: null, blocking: true }]);
  });

  it("does not block on a Must that the main skill does not have, and a Must does not check the other skills", () => {
    expect(problems("Ball Lightning", { hardRequirements: [rule("Curse")] }, [{ requestedName: "Flame Wall" }])).toMatchObject([
      { kind: "must", role: "main", evidence: "none", blocking: false },
    ]);
    expect(problems("Ball Lightning", { hardRequirements: [rule("Lightning"), rule("Fire")] })).toEqual([]);
  });

  it.each([
    ["Raging Spirits", "Attack", "unsure"],
    ["Archmage", "Spell", "uses"],
    ["Archmage", "Channelling", "none"],
  ])("keeps the decision for %s with a Must %s: %s", (main, mechanic, evidence) => {
    expect(problems(main, { hardRequirements: [rule(mechanic)] })).toMatchObject([{ kind: "must", role: "main", evidence, blocking: false }]);
  });

  it("blocks on a required skill and only warns for an interested skill", () => {
    const flameWall = [{ requestedName: "Flame Wall" }];
    expect(problems("Arc", { exclusions: [rule("Fire")] }, flameWall)).toMatchObject([{ role: "required", skill: "Flame Wall", blocking: true }]);
    expect(problems("Arc", { exclusions: [rule("Fire")] }, [], flameWall)).toMatchObject([{ role: "interested", blocking: false }]);
  });

  it("agrees with the filter of the ranking for each skill of the list", () => {
    const all = Math.max(1, data.objects.skills.length);
    const listOf = (extra: object) => {
      const result = previewSkills({ ...intentOf(null), ...extra }, data, all);
      if (!result.ok) throw new Error("Expected a result");
      return result;
    };
    const everyId = listOf({}).ranking.rows.map((row) => row.id);
    for (const mechanic of ["Fire", "Spell", "Detonator"]) {
      const { ranking, rowProblems } = listOf({ exclusions: [rule(mechanic)] });
      const kept = new Set(ranking.rows.map((row) => row.id));
      const warned = ranking.rows.filter((row) => row.warnings.some((text) => text.includes(`excluded "${mechanic}"`) || text === `unsure: ${mechanic}`));
      expect([...rowProblems.keys()].sort()).toEqual(warned.map((row) => row.id).sort());
      expect([...rowProblems.values()].flat().every((problem) => !problem.blocking && problem.role === "suggested")).toBe(true);
      expect(kept.size).toBeLessThan(everyId.length);
    }
  });
});
