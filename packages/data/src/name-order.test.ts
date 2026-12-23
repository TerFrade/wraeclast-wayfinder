import { describe, expect, it } from "vitest";
import { compareNames, compareSkills } from "./name-order.js";

/** The same order for each input order. */
function sorted(names: readonly string[]): string[] {
  const result = [...names].sort(compareNames);
  expect([...names].reverse().sort(compareNames)).toEqual(result);
  expect([...names].sort().sort(compareNames)).toEqual(result);
  return result;
}

describe("name order", () => {
  it("puts a small letter before a later capital letter", () => {
    expect(sorted(["Blade Vortex", "Blade of Night"])).toEqual(["Blade of Night", "Blade Vortex"]);
  });

  it("does not put signs or accents at the start or at the end of the alphabet", () => {
    const names = ["Zed", "Éclair", "Eclipse", "Navira's Oasis", "Navira, the Last Mirage", "Naviras", "Ice-Tipped Arrows", "Ice Strike", "Iceberg"];
    const result = sorted(names);
    expect(result.at(-1)).toBe("Zed");
    expect(result.slice(0, 2)).toEqual(["Éclair", "Eclipse"]);
    expect(result.indexOf("Ice-Tipped Arrows")).toBeLessThan(result.indexOf("Iceberg"));
    expect(result.indexOf("Navira's Oasis")).toBeLessThan(result.indexOf("Zed"));
  });

  it("separates names with the same letters, also names that the language treats as equal", () => {
    expect(sorted(["leap Slam", "Leap Slam", "Leap slam"])).toEqual(["leap Slam", "Leap slam", "Leap Slam"]);
    // The language order ignores this sign, so the character code decides.
    const [plain, soft] = ["Leap", "Le\u00adap"];
    expect(new Intl.Collator("en-GB").compare(plain!, soft!)).toBe(0);
    expect(sorted([soft!, plain!])).toEqual([plain, soft]);
  });

  it("uses the character code of the record ID for equal names", () => {
    const records = ["b", "B", "a"].map((id) => ({ name: "Spark", id }));
    const expected = ["B", "a", "b"];
    expect([...records].sort(compareSkills).map(({ id }) => id)).toEqual(expected);
    expect([...records].reverse().sort(compareSkills).map(({ id }) => id)).toEqual(expected);
    expect([{ name: "Spark", id: "a" }, { name: "Arc", id: "z" }].sort(compareSkills).map(({ id }) => id)).toEqual(["z", "a"]);
    expect(compareSkills(records[0]!, { ...records[0]! })).toBe(0);
  });
});
