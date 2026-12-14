// The macOS watcher starts this process only for changes to this plugin's
// own storage. A short idle grace period covers another click during startup.
import {watch} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {available, launch, pendingRequest} from './terminal.mjs';
import {connect, directory} from './host.mjs';

const port = Number(process.argv[2] ?? 4970);
const onDemand = process.argv[3] === '--on-demand';
const started = Date.now() - (onDemand ? 2500 : 0);
let connection, watcher, retry, timer, idle;
let busy = false, closed = false, queued = false, last = '';
function stop(code, message) {
  if (closed) return;
  closed = true;
  if (message && (!onDemand || code)) console.log(message);
  clearTimeout(retry);
  clearTimeout(timer);
  clearTimeout(idle);
  watcher?.close();
  connection?.close();
  process.exitCode = code;
}
const call = (...args) => connection.call(...args);
const shell = (...args) => connection.shell(...args);
const ui = async (command, value) => (await shell('interact',{action:'ui',command,value})).data;
const request = async () => (await call('storage.get',{key:'request'})).value;
async function isCurrent(id, folder) {
  if (closed || pendingRequest(await request(), started, '') !== id) return false;
  const reqId = randomUUID();
  const index = await connection.ask({type:'contribGet',reqId}, f => f.type === 'contributions' && f.reqId === reqId);
  return available(index.rows, folder);
}
async function handle() {
  if (closed) return;
  if (busy) { queued = true; return; }
  clearTimeout(idle);
  busy = true;
  try {
    const value = await request();
    const id = pendingRequest(value, started, last);
    if (!id) return;
    last = id;
    const me = await call('me');
    if (me.role !== 'owner' || !me.canWrite) return;
    const result = await launch({
      state: () => ui('workspace.state'),
      focused: () => shell('info'),
      current: folder => isCurrent(id, folder),
      click: selector => shell('interact',{action:'click',selector}),
      ui,
    });
    console.log(result === 'opened' ? '已打开终端。' : result === 'focused' ? '已切回终端。' : '请从本机的会话页打开。');
  } catch {
    console.log('未能打开。请检查插件、会话窗口、窗格容量和终端权限。');
  } finally {
    busy = false;
    if (queued) { queued = false; void handle(); }
    else if (onDemand) idle = setTimeout(() => stop(0), 12000);
  }
}
// Use directory notifications only as a wake-up. Read the request through
// the authenticated plugin API with its own user scope, never from a file.
async function listen() {
  if (closed) return;
  try {
    watcher = watch(directory, () => {
      clearTimeout(timer);
      timer = setTimeout(handle, 35);
    });
    watcher.on('error', () => stop(1,'插件目录不可用，请重新启动。'));
    await handle();
  } catch (e) {
    if (onDemand) return stop(1);
    if (e.code !== 'ENOENT') return stop(1,'无法监听本机插件目录。');
    retry = setTimeout(listen, 350);
  }
}
process.on('SIGINT', () => stop(0,'已停止。'));
process.on('SIGTERM', () => stop(0));
try {
  connection = await connect(port, () => stop(1,'Mira 连接已关闭。'));
  const me = await call('me');
  if (me.role !== 'owner' || !me.canWrite) throw Error('仅支持本机所有者。');
  if (!onDemand) console.log('右栏终端 · sunheng\n已连接本机 Mira。在会话页点击右栏的终端即可使用。\n请保持此窗口打开，按 Ctrl+C 停止。');
  await listen();
} catch {
  stop(1,onDemand ? '本机插件不可用。' : typeof WebSocket === 'function' ? '请先打开本机 Mira，安装并启用右栏终端。请核对本机端口（默认 4970）。' : '需要 Node.js 22.4 或更高版本。');
}
