import { describe, expect, it } from "vitest";
import { offHandUnavailable } from "./feedback.js";

const weaponTypes = [
  { id: "Warstaff", name: "Quarterstaves", keywordId: "Quarterstaff" },
  { id: "Dagger", name: "Daggers", keywordId: "Dagger" },
  { id: "Bow", name: "Bows", keywordId: "Bow" },
  { id: "Staff", name: "Staves", keywordId: "Staff" },
  { id: "Talisman", name: "Talismans", keywordId: "Talisman" },
  { id: "Sceptre", name: "Sceptres", keywordId: "Sceptre" },
];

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
