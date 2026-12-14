import test from 'node:test';
import assert from 'node:assert/strict';
import {available, key, launch, pendingRequest, plugin, target} from '../companion/terminal.mjs';

const alpha = '/Users/test/Alpha Space';
const beta = '/Users/test/beta';
const group = {id:'one',active:true};
const open = {kind:'doc',workdir:alpha,docs:[key]};
const chat = {kind:'session',workdir:alpha};
const term = {kind:'shell',view:'shell',workdir:alpha};
function layout(...panes) {
  return {groups:[group],activeIndex:0,panes};
}
async function run(after, options={}) {
  const actions = [];
  const result = await launch({
    state: async () => actions.length ? after : layout(open,chat),
    click: async selector => {assert.ok(selector.includes(key));actions.push('close launcher');},
    ui: async (...args) => actions.push(args),
    current: async () => true, focused: async () => true,
    ...options,
  });
  return {actions,result};
}
test('only accept a fresh, new request without parameters', () => {
  const id = 'a'.repeat(32);
  const value = {id,at:10000};
  assert.equal(pendingRequest(value, 9000, '', 10100), id);
  for (const bad of [null,{}, {...value,at:8000}, {...value,at:11001}, {...value,cwd:beta}, {...value,input:'x'}])
    assert.equal(pendingRequest(bad,9000,'',10100),null);
  assert.equal(pendingRequest(value,9000,id,10100),null);
  assert.equal(pendingRequest(value,9000,'',13000),null);
});
test('require a ready desktop app in the active project', () => {
  const row = {key,plugin:{id:plugin},state:'ready',kind:'app',source:'plugin',workspaces:[alpha]};
  assert.equal(available([row],alpha),true);
  assert.equal(available([row],beta),false);
  for (const bad of [{state:'off'},{state:'pending'},{state:'needs-approval'},{surfaces:['phone']},{key:'other'}])
    assert.equal(available([{...row,...bad}],alpha),false);
});
test('leave unrelated tabs and ambiguous workspace stacks untouched', () => {
  assert.equal(target(layout({...open,docs:['notes.md',key]})),null);
  assert.equal(target(layout({...open,docs:[key,'notes.md']},{...chat,workdir:beta})),null);
  assert.equal(target(layout(chat,open)),null);
});
test('reuse a shell in the same folder instead of a TUI or another project', async () => {
  const other = {...term,workdir:beta};
  const tui = {...chat,view:'term'};
  assert.deepEqual((await run(layout(chat,other,tui,term))).actions,['close launcher',['pane.focus','3']]);
  assert.deepEqual((await run(layout(chat,other,tui))).actions,['close launcher',['grid.pane.terminal',alpha]]);
  assert.deepEqual((await run(layout(term))).actions,['close launcher']);
});
test('abort if focus, identity or the active group changes', async () => {
  assert.deepEqual((await run(layout(chat),{focused:async()=>false})).actions,[]);
  assert.deepEqual((await run(layout(chat),{current:async()=>false})).actions,[]);
  assert.deepEqual((await run({...layout(chat),groups:[{id:'other',active:true}]})).actions,['close launcher']);
});
