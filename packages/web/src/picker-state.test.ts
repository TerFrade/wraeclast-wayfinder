import { describe, expect, it } from "vitest";
import { pickerValueAfterInputEvent } from "./picker-state.js";

describe("combobox input changes", () => {
  it("keeps selected and typed values when the menu closes", () => {
    expect(pickerValueAfterInputEvent("Ice Strike", "", "input-clear")).toBe("Ice Strike");
    expect(pickerValueAfterInputEvent("Ice Strike", "", "input-change")).toBe("");
    expect(pickerValueAfterInputEvent("", "Ice", "input-change")).toBe("Ice");
  });
});
