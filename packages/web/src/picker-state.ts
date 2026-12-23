// The combobox may emit input-clear when its menu closes, even after a selection.
// Only a user's edit should replace the controlled text.
export function pickerValueAfterInputEvent(current: string, next: string, reason: string): string {
  return reason === "input-change" ? next : current;
}

/** An open menu starts with this number of rows and gets the same number again near its end. */
export const FIRST_ROWS = 40;
/** The arrow keys load more rows when this number of rows, or fewer, is left. */
export const ROWS_AHEAD = 10;

export const rowsAfterMore = (count: number, total: number): number => (count >= total ? count : count + FIRST_ROWS);

/** Less than two heights of the menu are left below the part that the player sees. */
export const isNearEnd = ({
  scrollTop,
  clientHeight,
  scrollHeight,
}: Pick<HTMLElement, "scrollTop" | "clientHeight" | "scrollHeight">): boolean =>
  scrollHeight - scrollTop - clientHeight < 2 * clientHeight;

/**
 * The visible choices that have a divider above them. Each start is the first option of a new part of the menu.
 * A part without a visible choice gets no divider.
 */
export function visibleDividers(
  options: readonly string[],
  visible: ReadonlySet<string>,
  starts: readonly string[],
): Set<string> {
  const dividers = new Set<string>();
  let part = 0;
  let lastVisiblePart: number | undefined;
  for (const option of options) {
    if (starts.includes(option)) part++;
    if (!visible.has(option)) continue;
    if (lastVisiblePart !== undefined && lastVisiblePart !== part) dividers.add(option);
    lastVisiblePart = part;
  }
  return dividers;
}
