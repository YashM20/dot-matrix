/**
 * For probes that open one of the site's menu buttons (src/hooks/useMenuButton.ts: the widget MORE, a card row's MORE,
 * DISPLAY ▾) and then press, click or screenshot an item. An open menu is held see-through, with presses passing
 * through it and its items running nothing, until its lazy placement module (src/hooks/menuWiring.ts) has placed it
 * (#598, #605). A script click on an item in that window is dropped, a real mouse press lands on whatever sits under
 * the menu, and a screenshot shows no menu: wait for `menuShown` first.
 */

/**
 * A JS expression: the menu matching `menu` (under `from`, an expression for an element; the document by default) is
 * open and shown, no longer held.
 */
export const menuShown = (menu: string, from = 'document') =>
  `(() => { const m = (${from})?.querySelector(${JSON.stringify(menu)}); return !!m && getComputedStyle(m).opacity !== '0' })()`
