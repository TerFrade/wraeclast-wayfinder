import { describe, expect, it } from "vitest";
import { isQuarantined, QUARANTINE, quarantineReason } from "./quarantine.js";
import { findSource } from "./sources.js";

describe("quarantine list", () => {
  it("flags the confirmed PoE1 files of the pob source", () => {
    expect(isQuarantined("pob-data-poe2", "pob-data/poe2/Crucible.json")).toBe(true);
    expect(isQuarantined("pob-data-poe2", "pob-data/poe2/TimelessJewelData/LegionPassives.json")).toBe(true);
    expect(isQuarantined("pob-data-poe2", "pob-data/poe2/EnchantmentHelmet.json")).toBe(true);
  });

  it("does not flag other files, other sources or open files", () => {
    expect(isQuarantined("pob-data-poe2", "pob-data/poe2/QuestRewards.json")).toBe(false);
    expect(isQuarantined("pob-data-poe2", "pob-data/poe2/ModMaster.json")).toBe(false);
    expect(isQuarantined("pob-data-poe2", "pob-data/poe2/LiquidEmotions.json")).toBe(false);
    expect(isQuarantined("repoe-poe2", "pob-data/poe2/Crucible.json")).toBe(false);
  });

  it("gives a reason for each entry and uses known source ids", () => {
    expect(QUARANTINE).toHaveLength(9);
    for (const e of QUARANTINE) {
      expect(e.reason.length).toBeGreaterThan(0);
      expect(findSource(e.sourceId)).toBeDefined();
      expect(quarantineReason(e.sourceId, e.path)).toBe(e.reason);
    }
    expect(quarantineReason("pob-data-poe2", "nothing.json")).toBeUndefined();
  });

  it("has no duplicate entries", () => {
    expect(new Set(QUARANTINE.map((e) => `${e.sourceId}/${e.path}`)).size).toBe(QUARANTINE.length);
  });
});
