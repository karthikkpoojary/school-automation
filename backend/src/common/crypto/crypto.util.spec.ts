import {
  computeTotpCode,
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  hashPassword,
  verifyPassword,
  verifyTotpCode,
} from './crypto.util';

describe('crypto.util', () => {
  it('hashes and verifies passwords with scrypt timing-safe check', () => {
    const hash = hashPassword('EduOps@2026!');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('EduOps@2026!', hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('encrypts and decrypts tenant secrets with AES-256-GCM', () => {
    const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const ciphertext = encryptSecret('rzp_live_secret_xyz', key);
    expect(ciphertext).not.toContain('rzp_live_secret_xyz');
    expect(decryptSecret(ciphertext, key)).toBe('rzp_live_secret_xyz');
  });

  it('generates and validates RFC-6238 TOTP codes', () => {
    const secret = generateTotpSecret();
    const code = computeTotpCode(secret);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code)).toBe(true);
    expect(verifyTotpCode(secret, '000000')).toBe(false);
  });
});
