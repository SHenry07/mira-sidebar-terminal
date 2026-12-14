import test from 'node:test';
import assert from 'node:assert/strict';

test('the macOS job is only woken for the terminal plugin, without running at login', {skip: process.platform !== 'darwin'}, async () => {
  const {configuration} = await import('../macos/agent.mjs');
  const {spawnSync} = await import('node:child_process');
  const {directory} = await import('../companion/host.mjs');
  const xml = configuration(4970);
  const out = spawnSync('/usr/bin/plutil',['-convert','json','-o','-','--','-'],{input:xml,encoding:'utf8'});
  assert.equal(out.status,0);
  const job = JSON.parse(out.stdout);
  assert.equal(job.Label,'com.sunheng.mira.sidebar-terminal');
  assert.deepEqual(job.WatchPaths,[directory]);
  assert.ok(directory.endsWith('/plugin_sunheng-sidebar-terminal_direct/storage'));
  assert.equal(job.RunAtLoad,undefined);
  assert.equal(job.KeepAlive,undefined);
  assert.deepEqual(job.ProgramArguments.slice(-2),['4970','--on-demand']);
  assert.equal(job.ProgramArguments[0],process.execPath);
  assert.equal(job.EnvironmentVariables.ELECTRON_RUN_AS_NODE,'1');
});
