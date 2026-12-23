/**
 * For a button that a click replaces, moves away or gives a different action. The second click of a double click would press the
 * new button. detail is 0 for the keyboard, 1 for a single click and more for each fast click after it.
 */
export const onSingleClick =
  <E extends { detail: number; preventDefault: () => void }>(action?: (event: E) => void) =>
  (event: E) => {
    // Without the default action, a submit button does not submit the form.
    if (event.detail > 1) event.preventDefault();
    else action?.(event);
  };

/**
 * True when the page removed the control that the player used last, and the focus with it.
 * In Safari a click does not give a button the focus. So a missing focus alone does not show that the control went away.
 */
export const lostFocus = (
  used: { isConnected: boolean } | null,
  page: { activeElement: unknown; body: unknown } = document,
): boolean => used !== null && !used.isConnected && (page.activeElement === null || page.activeElement === page.body);

/**
 * Lets an action wait for the end of a mouse click. The commit of a field on blur can move the controls below it.
 * The blur comes before the mouse button goes up, so without the wait the click can miss its button.
 * view is the window. When it loses the focus, the page can miss the end of the click, so the wait also ends then.
 */
export function watchPress(
  target: EventTarget,
  view: EventTarget,
  later: (run: () => void) => void = (run) => setTimeout(run, 0),
) {
  let down = false;
  let waiting: (() => void)[] = [];
  const press = () => {
    down = true;
  };
  const release = () => {
    down = false;
    const actions = waiting;
    waiting = [];
    // The click event comes after the button goes up.
    if (actions.length > 0) later(() => actions.forEach((action) => action()));
  };
  const events = [
    ["mousedown", press],
    ["mouseup", release],
    // A drag gives no "mouseup".
    ["dragend", release],
  ] as const;
  for (const [name, listener] of events) target.addEventListener(name, listener, true);
  // Without capture: with it, the blur of each field in the page would also end the wait.
  view.addEventListener("blur", release);
  return {
    /** Runs the action now, or after the click when a mouse button is down. */
    run(action: () => void) {
      if (down) waiting.push(action);
      else action();
    },
    stop() {
      for (const [name, listener] of events) target.removeEventListener(name, listener, true);
      view.removeEventListener("blur", release);
    },
  };
}
