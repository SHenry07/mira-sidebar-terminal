import {setTimeout as wait} from 'node:timers/promises';
import {spawnSync} from 'node:child_process';
import {mkdir, readFile, writeFile, unlink, rename, rmdir, lstat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {directory} from '../companion/host.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const files = ['start.mjs','host.mjs','terminal.mjs'];
const domain = 'gui/' + process.getuid();
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const label = 'com.sunheng.mira.sidebar-terminal';
const plist = join(homedir(), 'Library', 'LaunchAgents', label + '.plist');
const app = join(homedir(), 'Library', 'Application Support', 'Sunheng Sidebar Terminal');
const launch = (...args) => spawnSync('/bin/launchctl',args,{stdio:'ignore'}).status === 0;

export function configuration(port) {
  const args = [process.execPath, join(app,'start.mjs'), String(port), '--on-demand'];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${args.map(a=>'<string>'+escape(a)+'</string>').join('')}</array>
<key>EnvironmentVariables</key><dict>
<key>HOME</key><string>${escape(homedir())}</string>
<key>ELECTRON_RUN_AS_NODE</key><string>1</string>
</dict>
<key>WatchPaths</key><array><string>${escape(directory)}</string></array>
<key>ProcessType</key><string>Interactive</string>
<key>ThrottleInterval</key><integer>1</integer>
</dict></plist>
`;
}

async function privateDir(path) {
  await mkdir(path,{recursive:true, mode:0o700});
  const meta = await lstat(path);
  if (!meta.isDirectory() || meta.uid !== process.getuid() || (meta.mode & 0o022)) throw Error('目录不可用，请检查本机目录权限。');
}
async function absentOK(op) {
  try { return await op(); } catch(e) { if (e.code !== 'ENOENT') throw e; }
}
async function replace(path, data) {
  const temp = path + '.' + process.pid;
  await writeFile(temp, data, {mode:0o600,flag:'wx'});
  await rename(temp,path);
}
function unload() {
  if (!launch('print',domain+'/'+label)) return;
  if (!launch('bootout',domain+'/'+label)) throw Error('无法停止现有右栏终端服务。');
}

// bootout may return before launchd releases the previous registration.
async function register() {
  for (const delay of [0, 100, 250, 500, 1000, 2000]) {
    if (delay) await wait(delay);
    if (launch('bootstrap',domain,plist) && launch('print',domain+'/'+label)) return true;
  }
  return false;
}

export async function installAgent(port) {
  await privateDir(app);
  await privateDir(dirname(plist));
  await privateDir(directory);
  const old = await absentOK(()=>readFile(plist));
  const saved = new Map();
  for (const file of files) saved.set(file,await absentOK(()=>readFile(join(app,file))));
  unload();
  try {
    for (const file of files) await replace(join(app,file),await readFile(join(root,'companion',file)));
    await replace(plist,configuration(port));
    if (!await register()) throw Error('系统未允许注册按需任务，请检查「系统设置 → 通用 → 登录项与扩展」。');
  } catch (error) {
    for (const [name,data] of saved) {
      if (data) await replace(join(app,name),data);
      else await absentOK(()=>unlink(join(app,name)));
    }
    if (old) { await replace(plist,old); await register(); }
    else await absentOK(()=>unlink(plist));
    throw error;
  }
}

export async function removeAgent() {
  unload();
  await absentOK(()=>unlink(plist));
  for (const name of files) await absentOK(()=>unlink(join(app,name)));
  try { await rmdir(app); } catch (e) { if (!['ENOENT','ENOTEMPTY'].includes(e.code)) throw e; }
}
