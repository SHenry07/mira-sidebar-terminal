// Explicit foreground process. Only Mira's own loopback protocol, as used by
// ui-cli. No listener on a network port, no shell subprocess, no input API.
import {watch} from 'node:fs';
import {readFile, lstat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {available, launch, pendingRequest, plugin} from './terminal.mjs';

const port = Number(process.argv[2] ?? 4970);
const home = join(homedir(), '.mirasim');
const directory = join(home, 'plugins', 'storage', 'apps', 'plugin_' + plugin.replace('@','_'), 'storage');
const started = Date.now();
let socket, watcher, retry, timer, busy = false, closed = false, last = '';
function stop(code, message) {
  if (closed) return;
  closed = true;
  if (message) console.log(message);
  clearTimeout(retry);
  clearTimeout(timer);
  watcher?.close();
  socket?.close();
  process.exitCode = code;
}
async function connect() {
  if (typeof WebSocket !== 'function') throw Error('需要 Node.js 22.4 或更高版本。');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('端口无效。');
  const file = join(home, 'run', 'local-' + port + '.token');
  const meta = await lstat(file);
  if (!meta.isFile() || meta.size > 1024 || (process.getuid && (meta.uid !== process.getuid() || (meta.mode & 0o077)))) throw Error('本机连接文件不可用。');
  const token = (await readFile(file, 'utf8')).trim();
  if (!token) throw Error('本机连接文件为空。');
  socket = new WebSocket('ws://127.0.0.1:' + port + '/ws?token=' + encodeURIComponent(token));
  await new Promise((resolve,reject) => {
    const timeout = setTimeout(reject, 3000);
    socket.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, {once:true});
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(); }, {once:true});
  });
  socket.addEventListener('close', () => stop(1,'Mira 已断开，请重新启动本机助手。'));
  socket.addEventListener('error', () => stop(1,'本机连接失败。'));
}
// At most one outstanding operation. Ignore unrelated frame types.
function ask(frame, accepts) {
  return new Promise((resolve, reject) => {
    function finish(value) {
      socket.removeEventListener('message', receive);
      clearTimeout(timeout);
      value ? resolve(value) : reject(Error('未收到确认'));
    }
    function receive(event) {
      let f;
      try { f = JSON.parse(event.data); } catch { return; }
      if (accepts(f)) finish(f);
    }
    const timeout = setTimeout(() => { finish(); stop(1,'Mira 响应超时，已停止。'); }, 3000);
    socket.addEventListener('message', receive);
    socket.send(JSON.stringify(frame));
  });
}
async function call(action, args) {
  const reqId = randomUUID();
  const reply = await ask({type:'spaceAppCall',session:'cli',id:'plugin:'+plugin,reqId,action,args},
    f => f.type === 'spaceAppResult' && f.reqId === reqId);
  if (!reply.ok) throw Error('请在本机安装并启用插件。');
  return reply.data;
}
async function shell(op, args) {
  const answer = await ask({type:'shellOp',op,shell:'desktop',target:'main',args},
    f => f.type === 'shellOp' && f.op === op);
  if (!answer.ok || answer.shell !== 'desktop') throw Error('桌面端暂不可用。');
  if (op === 'info') return answer.info?.window?.focused === true;
  if (!answer.result?.ok || answer.result.window !== 'main') throw Error('当前窗口不可用。');
  return answer.result;
}
const ui = async (command, value) => (await shell('interact',{action:'ui',command,value})).data;
const request = async () => (await call('storage.get',{key:'request'})).value;
async function isCurrent(id, folder) {
  if (closed || pendingRequest(await request(), started, '') !== id) return false;
  const reqId = randomUUID();
  const index = await ask({type:'contribGet',reqId}, f => f.type === 'contributions' && f.reqId === reqId);
  return available(index.rows, folder);
}
async function handle() {
  if (busy || closed) return;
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
  } finally { busy = false; }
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
    if (e.code !== 'ENOENT') return stop(1,'无法监听本机插件目录。');
    retry = setTimeout(listen, 350);
  }
}
process.on('SIGINT', () => stop(0,'已停止。'));
process.on('SIGTERM', () => stop(0));
try {
  await connect();
  const me = await call('me');
  if (me.role !== 'owner' || !me.canWrite) throw Error('仅支持本机所有者。');
  console.log('右栏终端 · sunheng\n已连接本机 Mira。在会话页点击右栏的终端即可使用。\n请保持此窗口打开，按 Ctrl+C 停止。');
  await listen();
} catch {
  stop(1,typeof WebSocket === 'function' ? '请先打开本机 Mira，安装并启用右栏终端。请核对本机端口（默认 4970）。' : '需要 Node.js 22.4 或更高版本。');
}
