// Only for tests: a second function for the order model of supports.ts, and generated sets for the comparison.
// It uses its own way to read an expression and to find the orders. Do not change it to the code of supports.ts.
import type { State } from "./ailments.js";
import type { SupportRecord, TypedPart } from "./supports.js";

type ReferenceSupport = Pick<SupportRecord, "id" | "allowedTypes" | "excludedTypes" | "addedTypes" | "addedMinionTypes"> & { minions: { state: State } };

/** Reads the expression from its end, as a list of trees. */
function values(expression: readonly string[], types: readonly string[]): boolean[] {
  let at = expression.length;
  const tree = (): boolean => {
    at -= 1;
    const word = expression[at]!;
    if (word === "NOT") return !tree();
    if (word !== "AND" && word !== "OR") return types.indexOf(word) >= 0;
    const right = tree();
    const left = tree();
    return word === "AND" ? left && right : left || right;
  };
  const out: boolean[] = [];
  while (at > 0) out.push(tree());
  return out;
}
const passes = (one: ReferenceSupport, types: readonly string[]): boolean =>
  !values(one.excludedTypes, types).some((value) => value) && (one.allowedTypes.length === 0 || values(one.allowedTypes, types).some((value) => value));

export function referenceSet(parts: readonly TypedPart[], supports: readonly ReferenceSupport[]): { state: State; order: string[] } {
  // Two worlds for the first open question about the Minions.
  const open = supports.findIndex(({ minions }) => minions.state === "not known");
  if (open >= 0) {
    const world = (state: State): { state: State; order: string[] } => referenceSet(parts, supports.map((one, n) => (n === open ? { ...one, minions: { state } } : one)));
    const [no, yes] = [world("no"), world("yes")];
    return no.state === yes.state ? no : { state: "not known", order: [] };
  }
  const fits = (one: ReferenceSupport, part: TypedPart, by: readonly ReferenceSupport[]): boolean => {
    const own = part.types!.concat(...by.map(({ addedTypes }) => addedTypes));
    const withMinions = own.concat(part.minionTypes, ...by.map(({ addedMinionTypes }) => addedMinionTypes));
    return passes(one, own) || (part.minionTypes.length > 0 && one.minions.state === "yes" && passes(one, withMinions));
  };
  const good: string[][] = [];
  let doubtful = false;
  // "on" has the supports of each part so far.
  const walk = (left: readonly ReferenceSupport[], order: readonly string[], on: readonly (readonly ReferenceSupport[])[]): void => {
    if (left.length === 0) {
      const end = (self: boolean): boolean => supports.every((one) => parts.some((part, n) => on[n]!.includes(one) && fits(one, part, self ? on[n]! : on[n]!.filter((other) => other.id !== one.id))));
      if (end(false)) good.push([...order]);
      else if (end(true)) doubtful = true;
      return;
    }
    for (const one of left) {
      const next = on.map((list, n) => (fits(one, parts[n]!, list) ? [...list, one] : list));
      if (next.some((list, n) => list.length > on[n]!.length)) walk(left.filter((other) => other !== one), [...order, one.id], next);
    }
  };
  walk(supports, [], parts.map(() => []));
  good.sort((a, b) => (a.join() < b.join() ? -1 : 1));
  return good.length > 0 ? { state: "yes", order: good[0]! } : { state: doubtful ? "not known" : "no", order: [] };
}

/** The same numbers on each run. */
export function seeded(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * limit);
  };
}

export function* generatedSets(count: number, seed = 41): Generator<{ parts: TypedPart[]; supports: ReferenceSupport[] }> {
  const random = seeded(seed);
  const types = ["A", "B", "C", "D"];
  const some = (from: readonly string[], one: number): string[] => from.filter(() => random(one) === 0);
  const pick = (from: readonly string[]): string => from[random(from.length)]!;
  for (let n = 0; n < count; n += 1) {
    const ids = ["w", "x", "y", "z"].slice(0, 1 + random(4));
    const marks = ids.map((id) => `By-${id}`);
    const words = [...types, ...marks];
    const expression = (): string[] => {
      const [a, b, c] = [pick(words), pick(words), pick(words)];
      return [[a], [a, b, "AND"], [a, b, "OR"], [a, b], [a, b, "NOT", "AND"], [a, b, c, "AND", "OR"], [a, b, c, "NOT", "AND"]][random(7)]!;
    };
    const parts = Array.from({ length: 1 + random(2) }, (_, at) => ({ id: `part${at}`, types: some(types, 2), minionTypes: random(3) === 0 ? some(types, 2) : [] }));
    const supports = ids.map((id): ReferenceSupport => ({
      id,
      allowedTypes: random(3) === 0 ? [] : expression(),
      // The form "X and not supported by me" is frequent in the data.
      excludedTypes: [[], [pick(types), `By-${id}`, "NOT", "AND"], expression()][random(3)]!,
      addedTypes: [...some(types, 3), ...(random(2) === 0 ? [`By-${id}`] : [])],
      addedMinionTypes: random(2) === 0 ? [pick(types)] : [],
      minions: { state: (["yes", "no", "not known"] as const)[random(3)]! },
    }));
    // The input is not in alphabetical order.
    yield { parts, supports: random(2) === 0 ? supports : [...supports].reverse() };
  }
}
