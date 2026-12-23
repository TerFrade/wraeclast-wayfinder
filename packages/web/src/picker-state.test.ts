import { describe, expect, it } from "vitest";
import { pickerMatches } from "./picker.js";
import { FIRST_ROWS, isNearEnd, pickerValueAfterInputEvent, ROWS_AHEAD, rowsAfterMore, visibleDividers } from "./picker-state.js";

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

describe("dividers between the parts of a menu", () => {
  const options = ["A", "B", "C", "D", "E", "F"];
  const dividers = (visible: string, starts: string[]) => [...visibleDividers(options, new Set(visible), starts)];

  it("puts one divider before the first visible choice of each part", () => {
    expect(dividers("ABCDEF", ["C", "E"])).toEqual(["C", "E"]);
    expect(dividers("AD", ["C"])).toEqual(["D"]);
    // The part in the middle has no visible choice.
    expect(dividers("AF", ["C", "E"])).toEqual(["F"]);
  });

  it("has no divider without two visible parts", () => {
    expect(dividers("ABCDEF", [])).toEqual([]);
    expect(dividers("ABCDEF", ["A"])).toEqual([]);
    expect(dividers("CD", ["C", "E"])).toEqual([]);
    expect(dividers("", ["C"])).toEqual([]);
  });
});

describe("rows of a long menu", () => {
  it("loads all choices step by step and then stops", () => {
    for (const total of [0, 1, FIRST_ROWS - 1, FIRST_ROWS, FIRST_ROWS + 1, 406]) {
      let count = FIRST_ROWS;
      let steps = 0;
      while (rowsAfterMore(count, total) !== count) {
        count = rowsAfterMore(count, total);
        steps++;
      }
      expect(count).toBeGreaterThanOrEqual(total);
      expect(steps).toBe(Math.max(0, Math.ceil(total / FIRST_ROWS) - 1));
    }
    expect(ROWS_AHEAD).toBeLessThan(FIRST_ROWS);
  });

  it("loads more before the player reaches the end", () => {
    const at = (scrollTop: number) => isNearEnd({ scrollTop, clientHeight: 240, scrollHeight: 2000 });
    expect(at(0)).toBe(false);
    expect(at(1280)).toBe(false);
    expect(at(1281)).toBe(true);
    expect(at(1760)).toBe(true);
  });
});
