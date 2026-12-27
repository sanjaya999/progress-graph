import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextRequest } from '../social/linkPrompt.ts';

const state = { active: true, ready: true, call: false, locked: false };
const now = Date.now();
const [first, second] = ['one','two'].map(id => ({ id, createdAt: new Date(now).toISOString() }));
test('requests at launch and live arrivals are ordered, dismissible and expire', () => {
  assert.equal(nextRequest([],[],now,state), undefined);
  assert.equal(nextRequest([first],[],now,state),first);
  assert.equal(nextRequest([first,second],[],now,state),first);
  assert.equal(nextRequest([first,second],['one'],now,state),second);
  assert.equal(nextRequest([second],[],now,state),second);
  assert.equal(nextRequest([first],['one'],now,state),undefined);
  assert.equal(nextRequest([first],[],now+600000,state),undefined);
  assert.equal(nextRequest([{...first,expiresAt:first.createdAt}],[],now,state),undefined);
});
test('wait for unlock, a ready identity, foreground and the end of calls', () => {
  for (const override of [{locked:true},{ready:false},{active:false},{call:true}]) {
    assert.equal(nextRequest([first],[],now,{...state,...override}),undefined);
    assert.equal(nextRequest([first],[],now,state),first);
  }
});
