import { describe, expect, it } from "vitest";
import { parseBuildIntent } from "../../data/src/intent/schema.js";
import { initialChoices, toBuildIntent } from "./form.js";

describe("the build form", () => {
  it("accepts both acquisition modes with optional fields blank", () => {
    for (const acquisitionMode of ["ssf", "trade"] as const) {
      const input = toBuildIntent({ ...initialChoices, acquisitionMode });
      expect(parseBuildIntent(input).ok).toBe(true);
      expect(input.acquisitionMode).toBe(acquisitionMode);
      expect(input.target.mainSkill).toEqual({ mode: "engine_select", requestedName: null });
      expect(input.offHand).toBeUndefined();
    }
  });

  it("preserves required choices separately from weighted preferences", () => {
    const input = toBuildIntent({
      ...initialChoices,
      mainSkill: " Spark ",
      weapon: "Dagger",
      offHand: "Sceptre",
      preferences: [{ mechanic: "Attack speed", weight: "high" }],
    });
    expect(input.target.mainSkill).toEqual({ mode: "must_use", requestedName: "Spark" });
    expect(input.weapon).toEqual({ mode: "must_use", requestedName: "Dagger" });
    expect(input.offHand).toEqual({ mode: "must_use", requestedName: "Sceptre" });
    expect(input.preferences).toEqual([{ mechanic: "Attack speed", weight: "high" }]);
  });

  it("lets the existing schema report an added but blank preference", () => {
    const input = toBuildIntent({ ...initialChoices, preferences: [{ mechanic: " ", weight: "medium" }] });
    expect(parseBuildIntent(input)).toMatchObject({ ok: false, errors: [{ path: "preferences[0].mechanic" }] });
  });
});
