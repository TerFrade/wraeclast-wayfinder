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
