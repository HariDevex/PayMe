import test from 'node:test';
import assert from 'node:assert/strict';
import { generateToken, hashPassword, hashToken, verifyPassword } from '../../server/services/password.js';

test('hashPassword produces a verifiable scrypt hash with random salt', async () => {
  const a = await hashPassword('correct horse battery');
  const b = await hashPassword('correct horse battery');
  assert.match(a, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(a, b);
  assert.equal(await verifyPassword('correct horse battery', a), true);
  assert.equal(await verifyPassword('wrong password', a), false);
});

test('hashPassword rejects short passwords', async () => {
  await assert.rejects(() => hashPassword('short'), /at least 8/);
});

test('verifyPassword rejects malformed hashes', async () => {
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
  assert.equal(await verifyPassword('anything', ''), false);
  assert.equal(await verifyPassword('anything', 'scrypt$zz$zz'), false);
});

test('tokens are random and hash deterministically', () => {
  const a = generateToken();
  const b = generateToken();
  assert.equal(a.length, 64);
  assert.notEqual(a, b);
  assert.equal(hashToken(a), hashToken(a));
  assert.notEqual(hashToken(a), hashToken(b));
});
