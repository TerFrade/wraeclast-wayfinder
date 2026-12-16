// Read the JSON file that a user gives to a command.

import { readFileSync } from "node:fs";

/** Some editors put a byte order mark (BOM) at the start of a UTF-8 file. JSON.parse does not accept it. */
export function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
}
