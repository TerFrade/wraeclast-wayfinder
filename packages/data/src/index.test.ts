import { expect, test } from "vitest";
import { DATA_VERSION, versionSchema } from "./index.js";

test("data version passes the schema", () => {
  expect(versionSchema.parse(DATA_VERSION)).toBe("0.0.0");
});
