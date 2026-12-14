// The macOS watcher starts this process only for changes to this plugin's
// own storage. A short idle grace period covers another click during startup.
import {watch} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {available, launch, pendingRequest, requestAge} from './terminal.mjs';
import {connect, directory} from './host.mjs';

const port = Number(process.argv[2] ?? 4970);
const onDemand = process.argv[3] === '--on-demand';
const started = Date.now() - (onDemand ? requestAge : 0);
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
const valid = async id => !closed && pendingRequest(await request(), started, '') === id;
async function isCurrent(id, folder) {
  if (!await valid(id)) return false;
  const reqId = randomUUID();
  const index = await connection.ask({type:'contribGet',reqId}, f => f.type === 'contributions' && f.reqId === reqId);
  return available(index.rows, folder);
}

async function report(id, code) {
  // Only short diagnoses, never paths, workspace contents or terminal text.
  if (!id) return;
  await call('storage.set',{key:'result',value:{id,code}}).catch(()=>{});
  // The native verb may refuse after the launcher's tab has already closed.
  // Use the plugin's own caption in that case, respecting its 2s rate limit.
  const notices = {
    permission:['无权限','当前空间未开放终端权限'],
    full:['已满','请先关闭一个不用的窗格，再点终端'],
    window:['重试','请在本机主窗口重新打开终端'],
    context:['重试','请检查前台窗口及插件的项目范围'],
  };
  if (!notices[code]) return;
  const [short,line] = notices[code];
  const tell = () => call('status.set',{app:'terminal',short,line});
  try { await tell(); } catch {
    // Only retry for the same request. Do not hold up a second click.
    void wait(2100).then(async () => {
      if (!closed && !busy && last === id) {
        busy = true;
        try { if ((await request())?.id === id) await tell(); }
        finally { busy = false; if (queued) { queued = false; void handle(); } }
      }
    }).catch(()=>{});
  }
}

async function handle() {
  if (closed) return;
  if (busy) { queued = true; return; }
  clearTimeout(idle);
  busy = true;
  let id;
  try {
    const value = await request();
    // A setup test must never open a shell or manipulate UI.
    if (value?.probe === true) {
      const probe = pendingRequest({id:value.id, at:value.at}, started, last);
      if (probe) {
        last = probe;
        await report(probe,'ready');
      }
      return;
    }
    id = pendingRequest(value, started, last);
    if (!id) return;
    last = id;
    const me = await call('me');
    if (me.role !== 'owner' || !me.canWrite) return await report(id,'owner');
    const result = await launch({
      state: () => ui('workspace.state'),
      focused: () => shell('info'),
      valid: () => valid(id),
      current: folder => isCurrent(id, folder),
      exists: async selector => {
        const r = await shell('interact',{action:'read',selector}).catch(()=>null);
        return r?.matched === 1;
      },
      click: selector => shell('interact',{action:'click',selector}),
      ui,
    });
    if (result === 'context') await report(id, result);
    else await call('status.set',{app:'terminal',short:'终端',line:'打开本机工作区终端'}).catch(()=>{});
    console.log(result === 'opened' ? '已打开终端。' : result === 'focused' ? '已切回终端。' : '当前窗口或工作区不可用。');
  } catch (error) {
    await report(id, ['permission','full'].includes(error?.code) ? error.code : 'window');
    console.log('请检查前台窗口、插件作用域、终端权限和窗格容量。');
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
  if (!onDemand) console.log('右栏终端 · sunheng\n已连接本机 Mira。在消息或会话页点击右栏「终端」即可。\n请保持此窗口打开，按 Ctrl+C 停止。');
  await listen();
} catch {
  stop(1,onDemand ? '本机插件不可用。' : typeof WebSocket === 'function' ? '请先打开本机 Mira，安装并启用右栏终端。请核对本机端口（默认 4970）。' : '需要 Node.js 22.4 或更高版本。');
}
