import { beforeAll, describe, expect, it } from "vitest";
import { makeBlueprint } from "../blueprint/blueprint.js";
import { mapIntent } from "../intent/map.js";
import { INTENT_SCHEMA_VERSION, parseBuildIntent } from "../intent/schema.js";
import { loadToolData } from "./load-tool-data.js";
import { rankSkills, type Ranking } from "./rank.js";

// D-099, decision 8, with the real data: "Shock" as a preference.
let data: ReturnType<typeof loadToolData>;
beforeAll(() => { data = loadToolData({ allowUnverified: true }); }, 60_000);

const choice = { mode: "engine_select", requestedName: null };
function rank(preferences: { mechanic: string; weight: string }[], main?: string): Ranking {
  const parsed = parseBuildIntent({
    schemaVersion: INTENT_SCHEMA_VERSION, acquisitionMode: "ssf", character: { class: choice, ascendancy: choice }, weapon: choice, offHand: choice, unarmed: { mode: "engine_select" },
    target: { mainSkill: main === undefined ? choice : { mode: "must_use", requestedName: main } },
    requiredSkills: [], inspirationSkills: [], hardRequirements: [], exclusions: [], preferences,
    playstyle: { manualCombatActionLimit: null, preferSimpleRotation: false, clearFocus: "low", bossFocus: "low", defensivePreference: "balanced" },
    campaign: { scope: "start_to_endgame", generateMilestones: true, allowTemporaryBridgeSetup: true }, playerDescription: "",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const { objects, modifiers, rules } = data;
  return rankSkills(makeBlueprint(parsed.intent, mapIntent(parsed.intent, objects, undefined, modifiers), objects, rules), objects, { ...rules, top: 10_000 });
}
/** The score and the evidence of each record with the name. */
const found = (ranking: Ranking, name: string) => ranking.rows.filter((row) => row.name === name).map(({ score, matches }) => [score, matches.map(({ evidence }) => evidence)]);

describe("an ailment preference with the real data", () => {
  it.each([["low", 1], ["medium", 2], ["high", 4]] as const)("gives %s, %i, one time to a skill that can cause Shock or uses it", (weight, points) => {
    const ranking = rank([{ mechanic: "Shock", weight }], "Arc");
    expect(found(ranking, "Lightning Arrow")).toEqual([[points, ["causes"]]]);
    expect(found(ranking, "Herald of Thunder")).toEqual([[points, ["uses"]], [points, ["uses"]]]);
    // Thunderstorm can cause Shock and makes it easier for others.
    expect(data.rules.skillAilments.get(data.objects.skills.find(({ displayName }) => displayName === "Thunderstorm")!.id)).toMatchObject({ causes: expect.arrayContaining(["Shock"]), uses: expect.arrayContaining(["Shock"]) });
    expect(found(ranking, "Thunderstorm")).toEqual([[points, ["causes"]]]);
  });

  it("gives no points to a skill that only mentions Shock or has only the word 'shockwave'", () => {
    const ranking = rank([{ mechanic: "Shock", weight: "high" }]);
    const mentions = data.objects.skills.find(({ displayName }) => displayName === "Elemental Siphon")!;
    expect(mentions.keywords.some(({ id }) => id === "Shock")).toBe(true);
    expect(found(ranking, "Elemental Siphon")).toEqual([[0, []]]);
    expect(found(ranking, "Boneshatter")).toEqual([[0, []]]);
    expect(found(ranking, "Shockwave Totem")).toEqual([[0, []]]);
  });

  it("gives no points for a 'not known' fact and does not stop", () => {
    const ranking = rank([{ mechanic: "Ignite", weight: "high" }, { mechanic: "Shock", weight: "low" }]);
    expect(found(ranking, "Detonate Minion")).toEqual([[0, []]]);
    expect(ranking.preferences.map(({ used, evidence }) => [used, evidence])).toEqual([[true, "causes"], [true, "causes"]]);
  });
});
