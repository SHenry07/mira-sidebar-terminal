import test from 'node:test';
import assert from 'node:assert/strict';
import {key, launch, closeSelector, chatSelector, parkedSelector} from '../companion/terminal.mjs';

const folder = '/project/alpha';
const session = {kind:'session',workdir:folder};
const shell = {kind:'shell',view:'shell',workdir:folder};
const launcher = {kind:'doc',docs:[key],workdir:folder};
const grid = (...panes) => ({panes,activeIndex:0,groups:[{id:'grid',active:true}]});

async function fromMessages({beside=false, parked=false, states=[], hidden=false, allowed=true, valid=true, focused=true}) {
  const actions = [];
  let more = false, request = 0;
  const result = await launch({
    state: async () => !request++ ? null : states.shift(),
    valid: async () => valid, focused: async () => focused,
    current: async path => allowed && (path === folder || path === null),
    ui: async (...args) => actions.push(args),
    exists: async selector => {
      if (selector === chatSelector) return beside;
      if (selector === parkedSelector) return parked;
      if (selector.includes('data-mx-more-row')) return more;
      return !hidden;
    },
    click: async selector => {
      if (selector === closeSelector) actions.push('close-grid-launcher');
      else if (selector === chatSelector) actions.push('close-chat-launcher');
      else if (selector.includes('data-mx-tab="more"')) { more = true; actions.push('show-more'); }
      else if (selector.includes('"tasks"')) actions.push('sessions');
      else assert.fail('unexpected selector');
    },
  });
  return {result, actions};
}

test('first visit from chats waits for the grid and uses its active workspace', async () => {
  const r = await fromMessages({beside:true,states:[null,grid(session)]});
  assert.deepEqual(r.actions,['close-chat-launcher','sessions',['grid.pane.terminal',folder]]);
});
test('a retained grid owns its own launcher and existing shell', async () => {
  const r = await fromMessages({parked:true,states:[grid(launcher,session,shell),grid(session,shell)]});
  assert.deepEqual(r.actions,['sessions','close-grid-launcher',['pane.focus','1']]);
});
test('a hidden Sessions button is reachable through More', async () => {
  const r = await fromMessages({parked:true,hidden:true,states:[grid(launcher,shell),grid(shell)]});
  assert.deepEqual(r.actions,['show-more','sessions','close-grid-launcher']);
  assert.equal(r.result,'focused');
});
test('a new workspace without a pane folder defers to the native default only if allowed', async () => {
  const blank = grid({kind:'session',workdir:null});
  const r = await fromMessages({beside:true,states:[blank]});
  assert.deepEqual(r.actions.at(-1),['grid.pane.terminal',undefined]);
  const refused = await fromMessages({beside:true,states:[blank],allowed:false});
  assert.equal(refused.result,'context');
  assert.equal(refused.actions.some(Array.isArray),false);
});
test('no page, ambiguity, loss of focus, or a stale request cannot switch views',async () => {
  for(const opts of [{},{beside:true,parked:true},{beside:true,valid:false},{parked:true,focused:false}])
    assert.deepEqual((await fromMessages(opts)).actions,[]);
});
