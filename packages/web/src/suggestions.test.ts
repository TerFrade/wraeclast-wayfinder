import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { previewSkills, readPreviewData } from "../../data/src/preview/browser.js";
import { initialChoices, toBuildIntent } from "./form.js";
import { duplicatePreferences, skillSuggestions } from "./suggestions.js";

const file = new URL("../public/build/preview-data.json", import.meta.url);
describe.skipIf(!existsSync(file))("skill suggestions from the local snapshot", () => {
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
    const suggestions = skillSuggestions("Ice Strike", data);
    expect(suggestions).toContain("Cold");
    expect(suggestions).not.toContain("Chaining");
    expect(skillSuggestions("Icestrike", data)).toEqual([]);
    expect(skillSuggestions("Spark", data)).toEqual([]);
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
});
