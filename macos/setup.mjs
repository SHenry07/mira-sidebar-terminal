import {connect} from '../companion/host.mjs';
import {key, plugin} from '../companion/terminal.mjs';
import {installAgent, removeAgent} from './agent.mjs';
import {mkdtemp, mkdir, copyFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const port = Number(process.argv[3] || 4970);

async function installPage(host) {
  // Install only the manifest, icon and sandboxed page. No working tree,
  // installer, local developer files or executables go into Mira.
  const parent = await mkdtemp(join(tmpdir(), 'sidebar-terminal-'));
  const source = join(parent,'sunheng-sidebar-terminal');
  try {
    await mkdir(join(source,'pro.mira','ui'), {recursive:true});
    for (const f of ['plugin.json','pro.mira/icon.svg','pro.mira/ui/terminal.html']) {
      await copyFile(join(root,f),join(source,f));
    }
    const update = await host.ask({type:'installPlugin',source},
      f => f.type === 'plugins' || (f.type === 'pluginStatus' && f.phase === 'error'),30000);
    const row = update.plugins?.find(p => p.id === plugin);
    if (!row) throw Error('安装未完成，请确认本机已开放 Mira 插件。');
    if (!row.enabled) throw Error('插件已停用。请在 Mira 中启用后重新安装。');
    const me = await host.call('me');
    if (me.role !== 'owner' || !me.canWrite) throw Error('请在自己的本机空间安装。');
  } finally { await rm(parent,{recursive:true,force:true}); }
}

async function pin(host) {
  const door = 'app:'+key;
  const check = async selector => {
    const result = await host.shell('interact',{action:'read',selector}).catch(() => null);
    return result?.matched === 1;
  };
  const click = selector => host.shell('interact',{action:'click',selector});
  const visible = '[data-mx-side-door="'+door+'"]';
  const menu = '[data-mx-side-door="more"]';
  const item = '[data-mx-side-pin="'+door+'"]:not([data-on])';
  await sleep(350);
  if (await check(visible)) return true;
  if (!await check(menu+'[aria-expanded="false"]')) return false;
  await click(menu+'[aria-expanded="false"]');
  try {
    await sleep(200);
    if (await check(item)) await click(item);
    await sleep(160);
    return await check(visible);
  } finally { await click(menu+'[aria-expanded="true"]').catch(()=>{}); }
}

async function setup() {
  if (process.argv[2] === 'remove') {
    await removeAgent();
    console.log('已移除本机按需任务及程序。请在 Mira 的插件列表卸载「右栏终端」。');
    return;
  }
  if (process.argv[2] !== 'install') throw Error('请双击安装器。');
  const host = await connect(port,()=>{}).catch(()=>{throw Error('请先打开本机 Mira，再运行安装器。');});
  try {
    await host.shell('interact',{action:'ui',command:'workspace.state'}).catch(()=>{
      throw Error('请在 Mira 本机主窗口切到「会话」页后重试。');
    });
    await installPage(host);
    await installAgent(port);
    const pinned = await pin(host).catch(()=>false);
    console.log(pinned ? '已安装并钉到右栏。' : '已安装。请在右栏「工具箱」将「终端」钉到右栏。');
    console.log('可以关闭本窗口。回到 Mira 会话中，单击右栏终端即可输入命令。');
  } finally { host.close(); }
}

setup().catch(error => {
  console.error(error?.code ? '安装操作失败，请检查本机目录权限和 Mira 状态。' : error?.message || '请检查本机 Mira 是否已打开。');
  process.exitCode = 1;
});
