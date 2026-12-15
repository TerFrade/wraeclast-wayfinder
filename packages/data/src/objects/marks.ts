// Link mark resolution (D-038). One function for every place where a mark resolves: gem text, quality text, keyword definitions and tag display.
// A rule that fits 0 keys, or more than 1 key, does not apply. Ambiguity never picks one key.

import { MARK_ALIASES, type MarkAlias } from "./mark-aliases.js";

export const MARK_RULES = ["exact", "case-insensitive", "plural-s", "alias", "passive"] as const;
export type MarkRule = (typeof MARK_RULES)[number];

/** A passive node of the ggg-skilltree export that has a string ID. */
export interface PassiveNode {
  /** The string ID of the node, for example passive_keystone_mind_over_matter. */
  id: string;
  /** The numeric node ID (the `skill` field), for example 45918. */
  nodeId: number;
  name: string;
}

export type MarkResolution =
  | { rule: "exact" | "case-insensitive" | "plural-s" | "alias"; key: string }
  | { rule: "passive"; nodeId: number; name: string };

export interface MarkResolver {
  /** null means the mark does not resolve. */
  resolve(mark: string): MarkResolution | null;
}

export function makeMarkResolver(keywordKeys: Iterable<string>, nodes: readonly PassiveNode[], aliases: readonly MarkAlias[] = MARK_ALIASES): MarkResolver {
  const keys = new Set(keywordKeys);
  const byLower = new Map<string, string[]>();
  for (const k of keys) {
    const l = k.toLowerCase();
    byLower.set(l, [...(byLower.get(l) ?? []), k]);
  }
  const nodesById = new Map<string, PassiveNode[]>();
  for (const n of nodes) nodesById.set(n.id, [...(nodesById.get(n.id) ?? []), n]);
  const aliasByMark = new Map(aliases.map((a) => [a.mark, a.key]));

  /** The one key that fits ignoring case, or null when 0 or more than 1 key fit. */
  const oneIgnoringCase = (text: string): string | null => {
    const hit = byLower.get(text.toLowerCase());
    return hit !== undefined && hit.length === 1 ? hit[0]! : null;
  };

  return {
    resolve(mark: string): MarkResolution | null {
      if (keys.has(mark)) return { rule: "exact", key: mark };
      const ci = oneIgnoringCase(mark);
      if (ci !== null) return { rule: "case-insensitive", key: ci };
      if (mark.length > 1 && mark.endsWith("s")) {
        const stripped = mark.slice(0, -1);
        const pl = keys.has(stripped) ? stripped : oneIgnoringCase(stripped);
        if (pl !== null) return { rule: "plural-s", key: pl };
      }
      const al = aliasByMark.get(mark);
      if (al !== undefined && keys.has(al)) return { rule: "alias", key: al };
      const nd = nodesById.get(mark);
      if (nd !== undefined && nd.length === 1) return { rule: "passive", nodeId: nd[0]!.nodeId, name: nd[0]!.name };
      return null;
    },
  };
}
