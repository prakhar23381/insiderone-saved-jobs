// @ts-check
// Keyboard shortcuts. Ignored while typing in a field, except Escape.

/** The focused element, looking inside shadow roots. */
export function deepActiveElement() {
  /** @type {Element | null} */
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/** The job id of the focused item: walk up through shadow hosts to find data-job-id. */
export function focusedJobId() {
  /** @type {Node | null} */
  let node = deepActiveElement();
  while (node) {
    if (node instanceof HTMLElement && node.dataset.jobId) return node.dataset.jobId;
    node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode;
  }
  return null;
}

/**
 * @param {{ focusSearch: () => void, toggle: (id: string) => void, remove: (id: string) => void,
 *           cycleTheme: () => void, help: () => void }} actions
 */
export function installShortcuts(actions) {
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const active = deepActiveElement();
    const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || (active instanceof HTMLElement && active.isContentEditable);
    if (typing) return;
    const id = focusedJobId();
    switch (e.key) {
      case "/":
        e.preventDefault();
        return actions.focusSearch();
      case "s":
        if (id) actions.toggle(id);
        return;
      case "Delete":
      case "Backspace":
        if (id) {
          e.preventDefault();
          actions.remove(id);
        }
        return;
      case "t":
        return actions.cycleTheme();
      case "?":
        return actions.help();
    }
  });
}
