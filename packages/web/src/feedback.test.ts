import { describe, expect, it } from "vitest";
import { buildStatus, disabledReasonId, liveBlockers, offHandUnavailable, type Submission } from "./feedback.js";
import { initialChoices, toBuildIntent } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { previewSkillList } from "./skill-list.js";

const weaponTypes = [
  { id: "Warstaff", name: "Quarterstaves", keywordId: "Quarterstaff" },
  { id: "Dagger", name: "Daggers", keywordId: "Dagger" },
  { id: "Bow", name: "Bows", keywordId: "Bow" },
  { id: "Staff", name: "Staves", keywordId: "Staff" },
  { id: "Talisman", name: "Talismans", keywordId: "Talisman" },
  { id: "Sceptre", name: "Sceptres", keywordId: "Sceptre" },
];

describe("reason for a disabled preview button", () => {
  const id = (live: ReturnType<typeof liveBlockers>) =>
    disabledReasonId({ ready: true, characterConflict: false, equipmentConflictField: undefined, live });

  it("points to the main skill field only when the source is the only blocker", () => {
    const data = loadLocalPreviewData();
    const source = liveBlockers({ ...initialChoices, mainSkill: "Lightning Bolt" }, data, false);
    expect(source).toEqual({ blocked: true, sourceNeeded: true, notice: undefined });
    expect(id(source)).toBe("mainSkill-message");
    const both = liveBlockers({ ...initialChoices, mainSkill: "Lightning Bolt", weapon: "Nope" }, data, false);
    expect(both).toMatchObject({ blocked: true, sourceNeeded: true, notice: expect.stringContaining("Nope") });
    expect(id(both)).toBe("live-conflict");
  });

  it("does not count the main skill while the player edits it, and keeps the other blocker visible", () => {
    const data = loadLocalPreviewData();
    const source = liveBlockers({ ...initialChoices, mainSkill: "Lightning Bolt" }, data, true);
    expect(source).toEqual({ blocked: false, sourceNeeded: false, notice: undefined });
    expect(id(source)).toBeUndefined();
    const other = liveBlockers({ ...initialChoices, mainSkill: "Lightning Bolt", weapon: "Nope" }, data, true);
    expect(other).toMatchObject({ blocked: true, sourceNeeded: false, notice: expect.stringContaining("Nope") });
    expect(id(other)).toBe("live-conflict");
  });

  it("points to the reason that the page shows first", () => {
    const live = { blocked: true, sourceNeeded: false, notice: "Reason" };
    expect(disabledReasonId({ ready: false, characterConflict: true, equipmentConflictField: "weapon", live })).toBe(
      "preview-status",
    );
    expect(disabledReasonId({ ready: true, characterConflict: true, equipmentConflictField: "weapon", live })).toBe(
      "character-conflict",
    );
    expect(disabledReasonId({ ready: true, characterConflict: false, equipmentConflictField: "offHand", live })).toBe(
      "offHand-message",
    );
  });
});

describe("off-hand availability", () => {
  it("disables the off-hand for the listed Quarterstaff names", () => {
    expect(offHandUnavailable("Quarterstaff", weaponTypes)).toBe(true);
    expect(offHandUnavailable("Quarterstaves", weaponTypes)).toBe(true);
  });

  it("keeps permitted and conditional off-hands available", () => {
    for (const name of ["Daggers", "Bows", "Staves", "Talismans"]) {
      expect(offHandUnavailable(name, weaponTypes)).toBe(false);
    }
  });

  it("keeps the control available while the player types an incomplete name", () => {
    expect(offHandUnavailable("Quarterst", weaponTypes)).toBe(false);
  });
});

describe("status of the build", () => {
  it("names the data status first, and then the status of the last preview", () => {
    const data = loadLocalPreviewData();
    const ready = (choices: Partial<typeof initialChoices>): Submission => {
      const result = previewSkillList(toBuildIntent({ ...initialChoices, ...choices }), data);
      if (!result.ok) throw new Error("Expected valid input");
      return { status: "ready", result };
    };
    const matching = ready({ preferences: [{ mechanic: "Fire", weight: "medium" }] });
    const blocked = { tone: "problem", text: "Preview blocked. Review the conflicts." };
    expect(buildStatus("loading", matching, true)).toEqual({ tone: "info", text: "Loading the game data snapshot." });
    expect(buildStatus("unavailable", matching, false)).toMatchObject({
      tone: "problem",
      text: expect.stringContaining("Game data unavailable."),
    });
    expect(buildStatus("ready", { status: "initial" }, false).text).toBe("Choose your inputs, then preview skills.");
    expect(buildStatus("ready", { status: "edited" }, false).text).toBe("Choices changed. Update preview.");
    expect(buildStatus("ready", { status: "invalid", errors: [] }, false)).toMatchObject({
      tone: "problem",
      text: expect.stringContaining("Some choices need attention."),
    });
    expect(buildStatus("ready", matching, false)).toEqual({ tone: "ok", text: "No conflict found." });
    // A live conflict counts before the first preview also.
    expect(buildStatus("ready", { status: "initial" }, true)).toEqual(blocked);
    expect(buildStatus("ready", ready({ mainSkill: "Lightning Bolt" }), false)).toEqual(blocked);
  });
});
