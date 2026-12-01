export const DEFAULT_EDITOR_WIDTH = 420;

const EDITOR_WIDTH_STORAGE_KEY = 'ui.editorWidth';
const MIN_EDITOR_WIDTH = 280;
const MIN_VIEWER_WIDTH = 200;

/** Keeps the editor at its minimum width, leaving the viewer its own. */
export function clampEditorWidth(width: number): number {
  const max = Math.max(MIN_EDITOR_WIDTH, window.innerWidth - MIN_VIEWER_WIDTH);
  return Math.round(Math.min(max, Math.max(MIN_EDITOR_WIDTH, width)));
}

/** The width saved last time, fitted to the current window. */
export function loadEditorWidth(): number {
  try {
    const stored = Number(localStorage.getItem(EDITOR_WIDTH_STORAGE_KEY));
    if (stored >= MIN_EDITOR_WIDTH) {
      return clampEditorWidth(stored);
    }
  } catch {}
  return DEFAULT_EDITOR_WIDTH;
}

export function saveEditorWidth(width: number) {
  try {
    localStorage.setItem(EDITOR_WIDTH_STORAGE_KEY, String(width));
  } catch {}
}

/** Narrower windows show one pane at a time (Editor / Preview / G-code). */
export const NARROW_WIDTH = 768;
/** The G-code panel's narrowest (as `clampGcodeWidth` keeps it). */
const MIN_GCODE_PANEL = 220;
/** What the dividers between the panes take (px). */
const DIVIDERS = 12;

/**
 * The widths the editor and the G-code panel (null: closed) are shown at
 * in a window `windowWidth` wide, from the widths they were given: as
 * given while the preview keeps `MIN_VIEWER_WIDTH`, else narrowed —
 * the G-code panel first, then the editor — down to their own minimums.
 */
export function fitPanels(
  editor: number,
  gcode: number | null,
  windowWidth: number,
): { editor: number; gcode: number | null } {
  let over = editor + (gcode ?? 0) + DIVIDERS + MIN_VIEWER_WIDTH - windowWidth;
  let fittedGcode = gcode;
  if (over > 0 && gcode !== null) {
    const give = Math.min(over, Math.max(0, gcode - MIN_GCODE_PANEL));
    fittedGcode = gcode - give;
    over -= give;
  }
  let fittedEditor = editor;
  if (over > 0) {
    fittedEditor = Math.max(MIN_EDITOR_WIDTH, editor - over);
  }
  return { editor: Math.round(fittedEditor), gcode: fittedGcode };
}
