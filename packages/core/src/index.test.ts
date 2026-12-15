import { expect, test } from "vitest";
import { CORE_VERSION } from "./index.js";

test("core exports a version constant", () => {
  expect(CORE_VERSION).toBe("0.0.0");
});
