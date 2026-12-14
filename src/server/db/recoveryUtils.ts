import crypto from 'node:crypto';

export const RECOVERY_CODE_TTL_MS = 15 * 60 * 1000;
export const MAX_RECOVERY_ATTEMPTS = 5;

export function generateRecoveryCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashRecoveryCode(code: string, secret: string): string {
  const normalized = code.trim();
  return crypto.createHmac('sha256', secret).update(normalized).digest('hex');
}

export function verifyRecoveryCodeHash(
  candidateCode: string,
  expectedHash: string,
  secret: string,
): boolean {
  const clean = candidateCode.trim();
  if (!/^\d{6}$/.test(clean) || !expectedHash) return false;
  const candidateHash = hashRecoveryCode(clean, secret);
  const candidateBuf = Buffer.from(candidateHash, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (candidateBuf.length === 0 || candidateBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}
