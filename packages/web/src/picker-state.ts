// The combobox may emit input-clear when its menu closes, even after a selection.
// Only a user's edit should replace the controlled text.
export function pickerValueAfterInputEvent(current: string, next: string, reason: string): string {
  return reason === "input-change" ? next : current;
}
