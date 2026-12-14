import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateRecoveryCode,
  hashRecoveryCode,
  verifyRecoveryCodeHash,
} from './recoveryUtils.ts';

test('generateRecoveryCode menghasilkan kode 6 digit numerik yang valid', () => {
  for (let i = 0; i < 25; i++) {
    const code = generateRecoveryCode();
    assert.match(code, /^\d{6}$/);
    const num = Number.parseInt(code, 10);
    assert.ok(num >= 100000 && num <= 999999);
  }
});

test('verifyRecoveryCodeHash menerima kode cocok dan menolak kode salah atau format tidak valid', () => {
  const secret = 'test-signing-secret-alhasra';
  const code = '482913';
  const hash = hashRecoveryCode(code, secret);

  assert.equal(verifyRecoveryCodeHash('482913', hash, secret), true);
  assert.equal(verifyRecoveryCodeHash(' 482913 ', hash, secret), true);
  assert.equal(verifyRecoveryCodeHash('482914', hash, secret), false);
  assert.equal(verifyRecoveryCodeHash('abcdef', hash, secret), false);
  assert.equal(verifyRecoveryCodeHash('12345', hash, secret), false);
  assert.equal(verifyRecoveryCodeHash('482913', hash, 'wrong-secret'), false);
});
