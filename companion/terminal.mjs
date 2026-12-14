export const plugin = 'sunheng-sidebar-terminal@direct';
export const key = plugin + '/app/terminal';

// Only the active tab containing this exact plugin. Never close a pane by its
// number, or close a file sharing a tab strip with this launcher.
const tile = '[data-messenger-grid] [data-tile-kind="doc"][data-glide-front]:has([data-plugin-app-doc="' + key + '"])';
const tab = '[role="tab"][aria-selected="true"]';
const titles = ['右栏终端 · 终端', '右栏终端 · Terminal', 'Sidebar Terminal · Terminal'];
export const closeSelector = titles.map(title =>
  tile + ' ' + tab + '[title^="' + title + '"] button:has(svg.lucide-x)'
).join(', ');

export function pendingRequest(value, start, last, now = Date.now()) {
  const id = value?.id;
  if (typeof id !== 'string' || !/^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(id)) return null;
  if (Object.keys(value).length !== 2 || id === last || !Number.isSafeInteger(value.at)) return null;
  if (value.at < start || now - value.at > 2500 || value.at > now + 250) return null;
  return id;
}

// The right rail can show a project-scoped app even in other projects.
// Double-check the host's effective index at the moment of use.
export function available(rows, folder) {
  return rows.some(row => row.key === key && row.plugin?.id === plugin &&
    row.kind === 'app' && row.state === 'ready' && row.source === 'plugin' &&
    (!row.surfaces || row.surfaces.includes('desktop')) &&
    (!row.workspaces || row.workspaces.includes(folder)));
}

export function target(state) {
  const pane = state?.panes?.[state.activeIndex];
  const group = state?.groups?.find(g => g.active)?.id;
  if (!group || pane?.kind !== 'doc' || pane.docs?.[pane.docActive ?? 0] !== key) return null;
  const folder = pane.workdir;
  if (typeof folder !== 'string' || !folder.trim() || folder !== folder.trim()) return null;
  // A tab stack keeps its original folder. Do not guess which project the
  // launcher came from if another pane could have supplied a different one.
  if (pane.docs.length > 1 && state.panes.some(p => p !== pane && p.workdir !== folder)) return null;
  return {group, folder};
}

export async function launch({state, click, ui, focused, current}) {
  const before = target(await state());
  if (!before || !await focused() || !await current(before.folder)) return 'context';
  await click(closeSelector);
  // The tab may share its tile with other documents. Wait for the close to
  // commit, then obtain fresh indices, even if the document was the first tile.
  for (let i = 0; i < 10; i++) {
    await new Promise(resolve => setTimeout(resolve, 35));
    const next = await state();
    if (next?.groups?.find(g => g.active)?.id !== before.group) return 'context';
    if (target(next)) continue;
    if (!await focused() || !await current(before.folder)) return 'context';
    const matches = p => p.kind === 'shell' && p.view === 'shell' && p.workdir === before.folder;
    if (matches(next.panes[next.activeIndex])) return 'focused';
    const index = next.panes.findIndex(matches);
    if (index >= 0) {
      await ui('pane.focus', String(index));
      return 'focused';
    }
    // The path comes only from the live workbench. The page supplies no
    // directory, program, terminal ID, text or command-line arguments.
    await ui('grid.pane.terminal', before.folder);
    return 'opened';
  }
  return 'context';
}
