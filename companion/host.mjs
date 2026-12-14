// Local Mira desktop protocol, shared with the installer. No remote endpoints.
import {readFile, lstat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {plugin} from './terminal.mjs';

const home = join(homedir(), '.mirasim');
export const directory = join(home, 'plugins', 'storage', 'apps', 'plugin_' + plugin.replace('@','_'), 'storage');

export async function connect(port, onClose) {
  if (typeof WebSocket !== 'function') throw Error('需要 Node.js 22.4 或更高版本。');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('端口无效。');
  const file = join(home, 'run', 'local-' + port + '.token');
  const meta = await lstat(file);
  if (!meta.isFile() || meta.size > 1024 || (process.getuid && (meta.uid !== process.getuid() || (meta.mode & 0o077)))) throw Error('本机连接文件不可用。');
  const token = (await readFile(file, 'utf8')).trim();
  if (!token) throw Error('本机连接文件为空。');
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/ws?token=' + encodeURIComponent(token));
  await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => { socket.close(); reject(); }, 3000);
    socket.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, {once:true});
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(); }, {once:true});
  });
  socket.addEventListener('close', onClose);
  socket.addEventListener('error', onClose);
  return { ask, call, shell, close: () => socket.close() };

  // At most one outstanding operation. Ignore unrelated frame types.
  function ask(frame, accepts, timeoutMs = 3000) {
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
      const timeout = setTimeout(() => { finish(); socket.close(); }, timeoutMs);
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
    if (answer.result?.window !== 'main') throw Error('请使用本机主窗口。');
    if (!answer.result.ok) {
      const detail = answer.result.error ?? '';
      if (args.command === 'workspace.state' && detail.includes('unknown ui command')) return {data:null};
      const code = detail.includes('terminal capability') ? 'permission'
        : detail.includes('stage is full') ? 'full' : 'window';
      throw Object.assign(Error('当前窗口无法完成操作。'), {code});
    }
    return answer.result;
  }
}
