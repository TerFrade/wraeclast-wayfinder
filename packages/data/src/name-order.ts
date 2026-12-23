// The order of the skill names that the player sees (D-087). The ranking and the skill menus use it.
// Do not use it for IDs or for internal lists.

/** A fixed language, so that the order does not depend on the language of the computer. */
const english = new Intl.Collator("en-GB");
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Normal English alphabetical order. The character code decides between two names that this order cannot separate. */
export const compareNames = (a: string, b: string): number => english.compare(a, b) || byCode(a, b);

/** The order of two skill records: the name, and then the record ID. */
export const compareSkills = (a: { name: string; id: string }, b: { name: string; id: string }): number => compareNames(a.name, b.name) || byCode(a.id, b.id);
