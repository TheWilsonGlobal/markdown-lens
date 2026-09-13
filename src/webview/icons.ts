/**
 * Toolbar icons, inlined verbatim from md-reader's src/images/*.svg.
 *
 * They are inlined as strings rather than imported as files so the webview
 * bundle stays a single self-contained script - the CSP only whitelists
 * dist/, and one fewer round trip is one fewer thing to misconfigure.
 */

/** md-reader src/images/icon_side.svg */
export const SIDE_ICON =
  '<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="m810.7 85.3h-597.4c-70.7 0-128 57.3-128 128v597.3c0 70.7 57.3 128 128 128h597.3c70.7 0 128-57.3 128-128v-597.3c.1-70.7-57.2-128-127.9-128zm-469.4 768h-128c-23.6 0-42.7-19.1-42.7-42.7v-597.3c0-23.6 19.1-42.7 42.7-42.7h128zm512-42.6c0 23.6-19.1 42.7-42.7 42.7h-384v-682.7h384c23.6 0 42.7 19.1 42.7 42.7z"/></svg>'

/** md-reader src/images/icon_code.svg */
export const CODE_ICON =
  '<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="m305.6 225.6c-17.6-17.6-43.2-17.6-59.2 0l-227.2 235.2c-25.6 30.4-25.6 72 0 97.6l225.6 235.2c8 8 20.8 12.8 30.4 12.8s20.8-4.8 30.4-12.8c17.6-17.6 17.6-43.2 0-59.2l-217.6-222.4 217.6-225.6c17.6-17.6 17.6-43.2 0-60.8zm696 235.2-227.2-235.2c-17.6-17.6-43.2-17.6-59.2 0s-17.6 43.2 0 59.2l217.6 227.2-217.6 225.6c-17.6 17.6-17.6 43.2 0 59.2 8 8 17.6 12.8 30.4 12.8s20.8-4.8 30.4-12.8l225.6-235.2c28.8-28.8 28.8-70.4 0-100.8zm-388.8-230.4c-20.8-8-46.4 4.8-56 25.6l-174.4 486.4c-8 20.8 4.8 46.4 25.6 56 4.8 0 8 4.8 12.8 4.8 17.6 0 33.6-12.8 38.4-30.4l179.2-491.2c8-20.8-4.8-46.4-25.6-51.2z"/></svg>'

/**
 * Exit to the text editor. Traced from VS Code's `go-to-file` codicon so the
 * button reads as "leave this view for the real editor" rather than as another
 * in-preview toggle.
 */
export const OPEN_SOURCE_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M9.5 1.1 13.9 5.5 14 6v8l-1 1H4l-1-1v-2h1v2h8V7H8V3H4v3H3V2l1-1h5.5zM9 2v4h4L9 2zM1.5 8h5l.5.5v3l-.5.5h-5l-.5-.5v-3l.5-.5zM2 11h4V9H2v2z"/></svg>'

/** md-reader src/images/icon_go_top.svg */
export const GO_TOP_ICON =
  '<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="m550.83614777 257.95911111c-9.70903666-9.70903666-24.27259221-14.56355555-38.83614777-14.56355556s-29.12711111 4.8545189-38.83614777 14.56355556l-237.87140778 233.01688888c-19.41807445 19.41807445-19.41807445 53.39970333 0 77.67229668s58.25422222 19.41807445 77.67229667 0l145.63555555-145.63555555v500.01540664c0 29.12711111 19.41807445 48.54518557 48.54518443 48.54518558s48.54518557-19.41807445 48.54518557-48.54518558v-500.01540664l145.63555555 145.63555555c19.41807445 19.41807445 58.25422222 19.41807445 77.67229668 0s19.41807445-53.39970333 0-77.67229668zm247.58044444-208.74429668h-577.68770332c-29.12711111 0-48.54518557 19.41807445-48.54518556 48.54518556s19.41807445 48.54518557 48.54518556 48.54518558h577.68770332c29.12711111 0 48.54518557-19.41807445 48.54518557-48.54518558s-24.27259221-48.54518557-48.54518557-48.54518556z"/></svg>'

/**
 * Explorer twistie, traced from VS Code's `chevron-right` codicon.
 *
 * The sidebar previously drew its disclosure marker as a CSS border triangle.
 * A real chevron is what the explorer shows, and a stroke-based glyph keeps
 * the same weight as the surrounding UI at any zoom, which a solid triangle
 * does not.
 */
export const CHEVRON_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M5.7 13.7 5 13l5-5-5-5 .7-.7L11.4 8z"/></svg>'

/**
 * Width toggle, after VS Code's `screen-full` codicon: arrows pushing outward
 * to the edges. The button flips between a centered reading column and the
 * full window width, so an expand glyph reads correctly in both states.
 */
export const WIDTH_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M3.8 8 6 5.8 5.3 5 2.3 8l3 3 .7-.8zm6.4 0L8 5.8 8.7 5l3 3-3 3-.7-.8zM1 2h1v12H1zm13 0h1v12h-1z"/></svg>'

/**
 * Font-size control, after VS Code's `text-size` codicon: a large A beside a
 * small one. Opens the zoom slider rather than toggling anything itself.
 */
export const FONT_SIZE_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M5.2 2h1.6l3.2 9H8.6l-.7-2.1H4.1L3.4 11H1.9zm.8 1.9L4.5 7.8h3zM11.4 7h1.2l2.4 6h-1.3l-.5-1.4h-2.4L10.3 13H9zm.6 1.5-.8 2.2h1.6z"/></svg>'

/**
 * Find toggle, after VS Code's `search` codicon: a magnifier. Shows and hides
 * the outline's filter box rather than performing a search itself.
 */
export const SEARCH_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M10.28 9.53a5 5 0 1 1 .75-.75l3.6 3.59-.75.75zM10 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0" clip-rule="evenodd"/></svg>'

/**
 * Collapse-all, after VS Code's `collapse-all` codicon: a folder-tree whose
 * branches fold up into the root, drawn as two chevrons pointing at each
 * other above a stack of rows.
 *
 * The outline's fold toggle used to be a bare `+`/`-` character. A text glyph
 * sits on the font's baseline rather than the button's optical centre, so it
 * never lined up with the magnifier beside it, and at 14px it read as a
 * zoom control rather than a tree action.
 */
export const COLLAPSE_ALL_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M9 9h5v1H9zm0 3h5v1H9zm0-6h5v1H9zM5.5 2.5 8 5l-.7.7-1.3-1.3v7.2l1.3-1.3.7.7-2.5 2.5L3 11l.7-.7L5 11.6V4.4L3.7 5.7 3 5z"/></svg>'

/**
 * Expand-all, after VS Code's `expand-all` codicon: the same tree with the
 * arrows pushing apart. Shown when everything is folded, so the glyph always
 * describes what the next press does rather than the current state.
 */
export const EXPAND_ALL_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M9 9h5v1H9zm0 3h5v1H9zm0-6h5v1H9zM5.5 1.5 8 4l-.7.7-1.3-1.3v9.2l1.3-1.3.7.7-2.5 2.5L3 12l.7-.7 1.3 1.3V3.4L3.7 4.7 3 4z"/></svg>'
