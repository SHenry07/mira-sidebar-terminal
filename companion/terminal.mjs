import {setTimeout as sleep} from 'node:timers/promises';

export const plugin = 'sunheng-sidebar-terminal@direct';
export const key = plugin + '/app/terminal';
export const requestAge = 2500;

// Only the displayed document layer has this marker. A hidden tab remains
// mounted, so matching its title or its mere presence could close a file.
const activeLauncher = '[data-tile-kind="doc"]:has([data-testid="doc-tile-layer"] [data-plugin-app-doc="' + key + '"])';
const close = ' [data-doc-head] [role="tab"][aria-selected="true"] > span:last-child > button[aria-label]';
export const closeSelector = '[data-messenger-grid] ' + activeLauncher + close;
export const chatSelector = '[data-mx-stage="chats"] [data-messenger-panel="docs"]:not([data-leaving]):not([data-aside]) ' + activeLauncher + close;
export const parkedSelector = '[data-mx-stage="chats"] [data-mx-task-desk][data-mx-parked] ' + activeLauncher + close;
const sessions = '[data-messenger-rail] [data-mx-tab="tasks"]';
const more = '[data-messenger-rail] [data-mx-tab="more"]';
const inMore = '[data-mx-more-row="tasks"]';

export function pendingRequest(value, start, last, now = Date.now()) {
  const id = value?.id;
  if (typeof id !== 'string' || !/^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(id)) return null;
  if (Object.keys(value).length !== 2 || id === last || !Number.isSafeInteger(value.at)) return null;
  if (value.at < start || now - value.at > requestAge || value.at > now + 250) return null;
  return id;
}

export function available(rows, folder) {
  return rows.some(row => row.key === key && row.plugin?.id === plugin &&
    row.kind === 'app' && row.state === 'ready' && row.source === 'plugin' &&
    (!row.surfaces || row.surfaces.includes('desktop')) &&
    (!row.workspaces || (!!folder && row.workspaces.includes(folder))));
}

function groupOf(state) {
  return state?.groups?.find(g => g.active)?.id;
}
function shown(pane) {
  return pane?.kind === 'doc' && pane.docs?.[pane.docActive ?? 0] === key;
}
function folderOf(pane) {
  const path = pane?.workdir;
  return typeof path === 'string' && path && path.trim() === path ? path : null;
}
export function target(state) {
  const pane = state?.panes?.[state.activeIndex];
  const group = groupOf(state);
  if (!group || !shown(pane)) return null;
  const folder = folderOf(pane);
  if (pane.workdir && !folder) return null;
  if (pane.docs.length > 1 && state.panes.some(p => p !== pane && p.workdir !== folder)) return null;
  return {group, folder};
}

async function showSessions({exists, click, state, focused, valid}) {
  if (!await focused() || !await valid()) return null;
  if (await exists(sessions)) await click(sessions);
  else {
    if (!await exists(inMore)) await click(more + '[aria-expanded="false"]');
    for (let i = 0; i < 8 && !await exists(inMore); i++) await sleep(45);
    if (!await exists(inMore) || !await focused() || !await valid()) return null;
    await click(inMore);
  }
  // The grid only registers its commands once the Sessions view is live.
  for (let i = 0; i < 30; i++) {
    await sleep(50);
    const next = await state();
    if (groupOf(next)) return next;
  }
  return null;
}

async function focusOrOpen(ops, next, folder) {
  if (!await ops.focused() || !await ops.current(folder)) return 'context';
  const matches = p => !!folder && p?.kind === 'shell' && p.view === 'shell' && p.workdir === folder;
  if (matches(next.panes[next.activeIndex])) return 'focused';
  const index = next.panes.findIndex(matches);
  if (index >= 0) {
    await ops.ui('pane.focus', String(index));
    return 'focused';
  }
  // A fresh local grid can have no workdir on its empty first pane. For a
  // global install only, let the native command resolve the default itself.
  await ops.ui('grid.pane.terminal', folder ?? undefined);
  return 'opened';
}

export async function launch(ops) {
  const {state, click, focused, current, exists, valid} = ops;
  let grid = await state();
  if (!grid) {
    // Before the first visit to Sessions the launcher is beside the chat.
    // After a visit the retained grid may own the opener while it is hidden.
    const beside = await exists(chatSelector);
    const parked = await exists(parkedSelector);
    if (beside === parked || !await focused() || !await valid()) return 'context';
    if (beside) await click(chatSelector);
    grid = await showSessions(ops);
    if (!grid) return 'context';
    if (beside) {
      const active = grid.panes[grid.activeIndex];
      if (!active || shown(active) || (active.workdir && !folderOf(active))) return 'context';
      return focusOrOpen(ops, grid, folderOf(active));
    }
  }
  const before = target(grid);
  if (!before || !await focused() || !await current(before.folder)) return 'context';
  await click(closeSelector);
  for (let i = 0; i < 16; i++) {
    await sleep(35);
    const next = await state();
    if (groupOf(next) !== before.group) return 'context';
    if (shown(next.panes[next.activeIndex])) continue;
    return focusOrOpen(ops, next, before.folder);
  }
  return 'context';
}
