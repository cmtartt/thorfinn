import assert from 'node:assert/strict';
import { test } from 'node:test';
import { privacyVersion } from '../../packs/privacy.ts';
import { setup } from './helpers.ts';

const t = setup((pack) => { pack.settings.inviteOnly = false; });

test('on an open site anyone can join, and invites do not exist', async () => {
  const form = (handle: string) => ({ handle, displayName: handle, confirmsMinimumAge: true, confirmsPrivacy: privacyVersion(t.pack.content.privacyNote) });
  assert.equal((await t.call('t-anyone', 'POST', '/signup', form('anyone'))).status, 201);
  assert.equal((await t.raw('POST', '/v1/signup', {}, form('nobody'))).status, 401, 'still needs a real sign-in');
  assert.equal((await t.call('t-young', 'POST', '/signup', { ...form('young'), confirmsMinimumAge: false })).status, 400);
  assert.equal((await t.call('t-hasty', 'POST', '/signup', { ...form('hasty'), confirmsPrivacy: 'nope' })).body.error, 'privacy_changed');
  assert.equal((await t.call('t-team', 'POST', '/signup', form(t.pack.content.officialAccountHandle))).body.error, 'handle_unavailable', 'nobody can pose as the team');
  const admin = await t.join('boss', 'admin');
  for (const method of ['GET', 'POST']) assert.equal((await t.call(admin, method, '/invites')).status, 404);
});
