import { describe, expect, it } from "vitest";
import { pickerMatches } from "./picker.js";
import { pickerValueAfterInputEvent } from "./picker-state.js";

describe("combobox input changes", () => {
  it("keeps selected and typed values when the menu closes", () => {
    expect(pickerValueAfterInputEvent("Ice Strike", "", "input-clear")).toBe("Ice Strike");
    expect(pickerValueAfterInputEvent("Ice Strike", "", "input-change")).toBe("");
    expect(pickerValueAfterInputEvent("", "Ice", "input-change")).toBe("Ice");
  });
});

describe("choices of the open menu", () => {
  const menu = ["Attack", "Fire"];
  const search = ["Attack", "Fire", "Attack Speed", "Bleeding"];
  it("finds the search names only when the player types", () => {
    expect(pickerMatches(menu, search, "", false)).toEqual(menu);
    expect(pickerMatches(menu, search, "  ", false)).toEqual(menu);
    expect(pickerMatches(menu, search, " attack", false)).toEqual(["Attack", "Attack Speed"]);
    expect(pickerMatches(menu, search, "attack", true)).toEqual(menu);
    expect(pickerMatches(menu, undefined, "bleed", false)).toEqual([]);
  });
});
