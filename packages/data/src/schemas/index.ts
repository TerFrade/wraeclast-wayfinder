// Schema registry. One rule list for each source id.

import { rules as gggSkilltree } from "./ggg-skilltree.js";
import { rules as pobDataPoe2 } from "./pob-data-poe2.js";
import { rules as repoePoe2 } from "./repoe-poe2.js";
import type { SchemaRule } from "./types.js";

export type { SchemaRule } from "./types.js";

export const SCHEMA_RULES: Readonly<Record<string, readonly SchemaRule[]>> = {
  "ggg-skilltree": gggSkilltree,
  "repoe-poe2": repoePoe2,
  "pob-data-poe2": pobDataPoe2,
};

/** First rule that matches the path. Undefined means: no schema. */
export function findRule(sourceId: string, relPath: string): SchemaRule | undefined {
  return (SCHEMA_RULES[sourceId] ?? []).find((r) => r.pattern.test(relPath));
}
