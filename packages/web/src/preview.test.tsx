import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { previewSkills, readPreviewData, type PreviewData } from "../../data/src/preview/browser.js";
import { mainSkillIssue } from "./feedback.js";
import { initialChoices, toBuildIntent, type BuildChoices } from "./form.js";
import { Preview } from "./preview.js";

const snapshot = new URL("../public/build/preview-data.json", import.meta.url);
let data: PreviewData;

function build(choices: BuildChoices, top?: number) {
  const result = previewSkills(toBuildIntent(choices), data, top);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

function render(choices: BuildChoices, result = build(choices)) {
  return renderToStaticMarkup(<Preview result={result} requestedMainSkill={choices.mainSkill}
    mainSkillMessage={mainSkillIssue(result, data.rules.weaponRequirements)} variantNames={new Set()} skillLabels={new Map()} />);
}

describe.skipIf(!existsSync(snapshot))("preview presentation with local data", () => {
  beforeAll(() => {
    data = readPreviewData(JSON.parse(readFileSync(snapshot, "utf8")));
  });

  it.each(["required", "interested"] as const)("keeps Holyflame Link in its %s role and reports no shown match", (mode) => {
    const preferences = [{ mechanic: "Link", weight: "medium" as const }];
    const baseline = build({ ...initialChoices, preferences }, 1000);
    const recordId = "Metadata/Items/Gem/SkillGemHolyflameLink";
    expect(baseline.ranking.rows.find((row) => row.id === recordId)?.matches).toEqual([
      expect.objectContaining({ preference: "Link" }),
    ]);

    const choices = { ...initialChoices, preferences, additionalSkills: [
      { name: "Holyflame Link", mode, selection: { recordId, snapshotId: data.snapshotId } },
    ] };
    const result = build(choices);
    expect(result.ranking.rows.map(({ id, score }) => [id, score])).toEqual(
      baseline.ranking.rows.filter(({ id }) => id !== recordId).slice(0, 15).map(({ id, score }) => [id, score]),
    );
    const markup = render(choices, result);
    expect(markup).toContain("Holyflame Link");
    expect(markup).toContain(mode === "required" ? "Must use" : "Interested in");
    expect(markup).toContain("Link</strong>:  No match among the skills shown.");
  });

  it("distinguishes a match outside the display limit from an unscorable preference", () => {
    const choices: BuildChoices = { ...initialChoices, preferences: [
      { mechanic: "Attack", weight: "high" },
      { mechanic: "Link", weight: "low" },
      { mechanic: "Unrecognised mechanic fixture", weight: "medium" },
    ] };
    const all = build(choices, 1000);
    const first = build(choices, 1);
    expect(all.ranking.rows.slice(1).some((row) => row.matches.some(({ preference }) => preference === "Link"))).toBe(true);
    expect(first.ranking.rows).toEqual(all.ranking.rows.slice(0, 1));

    const markup = render(choices, first);
    expect(markup).toContain("Attack</strong>:  Matches skills shown.");
    expect(markup).toContain("group-open:hidden");
    expect(markup).toContain("Link</strong>:  No match among the skills shown.");
    const disclosure = markup.indexOf("<details");
    expect(disclosure).toBeGreaterThan(0);
    expect(markup.slice(0, disclosure)).toContain("Unrecognised mechanic fixture</strong>:  The preview cannot score this preference.");
    expect(markup).toContain("(+4)");
  });

  it("shows source conditions for text-derived matches inside the skill disclosure without changing scores", () => {
    const choices: BuildChoices = { ...initialChoices, preferences: [
      { mechanic: "AoE", weight: "high" }, { mechanic: "Fire", weight: "high" },
    ] };
    const result = build(choices, 1000);
    const acid = result.ranking.rows.find(({ name }) => name === "Acidic Concoction");
    if (!acid) throw new Error("Expected Acidic Concoction");
    expect(acid.score).toBe(8);
    expect(acid.matches).toEqual(expect.arrayContaining([
      expect.objectContaining({ preference: "Fire", evidence: "added", points: 4 }),
    ]));
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [acid] } });
    expect(markup).toContain("cloud will explode if hit by a Detonator Skill");
    expect(markup).toContain("A hit on a poisoned enemy can create a gas cloud. A Detonator can explode the cloud for Fire damage.");
    expect(markup).toContain("matches a skill tag <span class=\"tabular-nums text-secondary-foreground\">(+4)</span>");
    expect(markup).toContain("target that is Poisoned");
    expect(markup).toContain("Matches can have conditions. The preview does not check them");
    expect(markup.indexOf("Skill description")).toBeGreaterThan(markup.indexOf("</summary>", markup.indexOf("Acidic Concoction")));
    expect(markup).not.toContain("[Detonator]");

    const differentSnapshot = render(choices, { ...result, ranking: { ...result.ranking, snapshot: { ...result.ranking.snapshot, snapshotId: "different-source" }, rows: [acid] } });
    expect(differentSnapshot).not.toContain("A hit on a poisoned enemy can create a gas cloud. A Detonator can explode the cloud for Fire damage.");
    expect(differentSnapshot).toContain("The preview cannot confirm the conditions for this match.");

    const ball = result.ranking.rows.find(({ name }) => name === "Ball Lightning");
    if (!ball) throw new Error("Expected Ball Lightning");
    const ballMarkup = render(choices, { ...result, ranking: { ...result.ranking, rows: [ball] } });
    expect(ballMarkup).toContain("Consumes a Fire Infusion");
    expect(ballMarkup).toContain("The skill consumes a Fire Infusion to create Ignited Ground and a Fire explosion.");

    const noDescription = new Map(result.labelsById);
    noDescription.set(acid.id, { ...noDescription.get(acid.id)!, descriptions: [] });
    const missingMarkup = render(choices, { ...result, labelsById: noDescription, ranking: { ...result.ranking, rows: [acid] } });
    expect(missingMarkup).toContain("No description is available in this snapshot.");
  });

  it("does not present an unreviewed text-match reason as confirmed", () => {
    const choices: BuildChoices = { ...initialChoices, preferences: [{ mechanic: "Fire", weight: "high" }] };
    const result = build(choices, 1000);
    const row = result.ranking.rows.find(({ name }) => name === "Blazing Vortex");
    if (!row) throw new Error("Expected Blazing Vortex");
    expect(row.matches).toEqual(expect.arrayContaining([expect.objectContaining({ evidence: "added" })]));
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [row] } });
    expect(markup).toContain("The preview cannot confirm the conditions for this match.");
    expect(markup).not.toContain("The skill deals this damage type.");
  });

  it("shows the skill description without a text-derived preference match", () => {
    const choices: BuildChoices = { ...initialChoices, preferences: [] };
    const result = build(choices, 1000);
    const acid = result.ranking.rows.find(({ name }) => name === "Acidic Concoction");
    if (!acid) throw new Error("Expected Acidic Concoction");
    expect(acid.matches).toEqual([]);
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [acid] } });
    expect(markup).toContain("Skill description");
    expect(markup).toContain("cloud will explode if hit by a Detonator Skill");
    expect(markup).not.toContain("Matches can have conditions. The preview does not check them");
  });

  it("treats blank source descriptions as unavailable", () => {
    const choices: BuildChoices = { ...initialChoices, preferences: [] };
    const altered: PreviewData = { ...data, objects: { ...data.objects, skills: data.objects.skills.map((skill) => skill.displayName !== "Acidic Concoction" ? skill : {
      ...skill, grantedSkills: skill.grantedSkills.map((grant) => ({ ...grant, description: "  " })),
    }) } };
    const result = previewSkills(toBuildIntent(choices), altered, 1000);
    if (!result.ok) throw new Error("Expected preview");
    const acid = result.ranking.rows.find(({ name }) => name === "Acidic Concoction");
    if (!acid) throw new Error("Expected Acidic Concoction");
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [acid] } });
    expect(markup).toContain("No description is available in this snapshot.");
  });

  it("retains the Main Skill on an equipment conflict and hides the ranked results", () => {
    const choices = { ...initialChoices, mainSkill: "Fulmination", weapon: "Dagger", offHand: "Wand" };
    const markup = render(choices);
    expect(markup).toContain("Required main skill");
    expect(markup).toContain("Fulmination");
    expect(markup).toContain("Blocking conflict");
    expect(markup).not.toContain("Skills to consider");
    expect(markup).not.toContain("Showing 0 of");
    expect(markup).toContain("Preview details");
    expect(markup).toContain(data.snapshotId);
  });

  it.each([
    ["Pestilent Volley", "Fire", "Knives lodged in a poisoned enemy create a gas cloud."],
    ["Rend", "Lightning", "The skill can consume a Power Charge"],
    ["Werewolf Pack", "Cold", "The summoned Werewolves deal Cold damage when they die."],
    ["Elemental Discharge", "Cold", "The recorded match has an unconfirmed condition."],
    ["Oil Barrage", "Lightning", "The skill can consume Power Charges to channel"],
    ["Fragmentation Rounds", "Cold", "when they hit a Frozen enemy or an Ice Crystal"],
    ["Concussive Trap", "Cold", "when it hits a Frozen enemy"],
    ["Concussive Trap", "Fire", "embers spread Ignite as Ignited Ground"],
    ["Comet", "Fire", "consume a Fire Infusion to cause a blast of ice and fire"],
    ["Firestorm", "Cold", "consume a Cold Infusion to rain ice bolts"],
    ["Firestorm", "Lightning", "consume a Lightning Infusion to cause lightning bolts"],
    ["Flame Wall", "Lightning", "consume a Lightning Infusion to add Lightning damage"],
    ["Frost Wall", "Lightning", "consume a Lightning Infusion to add a Lightning explosion"],
    ["Flame Breath", "Lightning", "consume a Power Charge to gain extra Lightning damage"],
    ["Blade Plunge", "Lightning", "Chaining Lightning beams can charge the blades"],
    ["Gas Arrow", "Detonator", "A Detonator can explode the gas cloud."],
    ["Oil Grenade", "Detonator", "A Detonator or Ignited Ground can ignite the Oil."],
  ])("explains the recorded %s match for %s", (skill, mechanic, explanation) => {
    const choices: BuildChoices = { ...initialChoices, preferences: [{ mechanic, weight: "high" }] };
    const result = build(choices, 1000);
    const row = result.ranking.rows.find(({ name }) => name === skill);
    if (!row) throw new Error(`Expected ${skill}`);
    expect(row.matches.some((match) => match.preference === mechanic)).toBe(true);
    expect(render(choices, { ...result, ranking: { ...result.ranking, rows: [row] } })).toContain(explanation);
  });

  it("shows separate acquisition badges for Alchemist's Boon without a generic weapon warning", () => {
    const choices = { ...initialChoices, weapon: "Dagger" };
    const result = build(choices, 1000);
    const boon = result.ranking.rows.find(({ name }) => name === "Alchemist's Boon");
    if (boon === undefined) throw new Error("Expected Alchemist's Boon in the ranked skills");
    expect(boon.weapon).toBe("unknown");
    expect(result.labelsById.get(boon.id)).toMatchObject({
      sources: ["Uncut Spirit Gem (Level 4)", "Lament Amulet"], needs: [], showUnknownWeapon: false,
    });

    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [boon] } });
    expect(markup).toContain("Uncut Spirit Gem (Level 4)</span>");
    expect(markup).toContain("Lament Amulet</span>");
    expect(markup).not.toContain("Weapon compatibility unknown");
    expect(markup).not.toContain("weapon: not stated");
  });

  it("keeps a stated weapon requirement even when a skill has a gem source", () => {
    const choices = { ...initialChoices, weapon: "Quarterstaff" };
    const result = build(choices, 1000);
    const ice = result.ranking.rows.find(({ name }) => name === "Ice Strike");
    if (ice === undefined) throw new Error("Expected Ice Strike in the ranked skills");

    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [ice] } });
    expect(markup).toContain("Quarterstaff</span>");
    expect(markup).toContain("Skill gem</span>");
  });

  it("uses a generic gem label when the uncut family has no source evidence", () => {
    const choices = { ...initialChoices, mainSkill: "Skeletal Frost Mage" };
    const result = build(choices);
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [] } });
    expect(markup).toContain("Skeletal Frost Mage");
    expect(markup).toContain("Skill gem</span>");
    expect(markup).not.toContain("Uncut Spirit Gem");
  });

  it("keeps the required Main Skill visible and blocks suggestions for a conflicting character", () => {
    const choices = { ...initialChoices, characterClass: "Duelist", ascendancy: "Knight", mainSkill: "Demon Form" };
    const result = build(choices);
    expect(result.characterSources.blocking).toEqual(["Demon Form requires Witch / Infernalist."]);
    expect(result.characterSources.common).toEqual([{ characterClass: "Witch", ascendancy: "Infernalist" }]);
    const markup = render(choices, result);
    expect(markup).toContain("Required main skill");
    expect(markup).toContain("Demon Form requires Witch / Infernalist.");
    expect(markup).not.toContain("Skills to consider");
    const fixed = { ...choices, characterClass: "Witch", ascendancy: "Infernalist" };
    expect(build(fixed).characterSources.blocking).toEqual([]);
    expect(render(fixed)).toContain("Skills to consider");
  });

  it.each(["required", "interested"] as const)("reports an exclusive source for an additional %s skill", (mode) => {
    const choices = { ...initialChoices, characterClass: "Duelist", ascendancy: "Knight", additionalSkills: [{ name: "Demon Form", mode }] };
    const result = build(choices);
    const markup = render(choices, result);
    expect(markup).toContain("Demon Form requires Witch / Infernalist.");
    expect(result.characterSources.blocking.length).toBe(mode === "required" ? 1 : 0);
    expect(markup.includes("Skills to consider")).toBe(mode === "interested");
  });

  it("blocks mutually exclusive required sources even when character choices are open", () => {
    const choices = { ...initialChoices, mainSkill: "Demon Form", additionalSkills: [{ name: "Hollow Form", mode: "required" as const }] };
    const result = build(choices);
    expect(result.characterSources.common).toEqual([]);
    expect(result.characterSources.blocking).toEqual(["The required skills need different ascendancies. Remove a conflicting skill or change an additional skill to Interested in."]);
    expect(render(choices, result)).not.toContain("Skills to consider");
  });
});
