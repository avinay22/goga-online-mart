import { COMMON_PASSWORDS_RAW, COMMON_PASSWORD_CORES } from './common-passwords.js';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
const RAW = new Set(COMMON_PASSWORDS_RAW);
const CORES = new Set(COMMON_PASSWORD_CORES);
const LEET: Record<string, string> = { '@': 'a', '4': 'a', '0': 'o', '1': 'i', '!': 'i', '3': 'e', '$': 's', '5': 's', '7': 't' };
const letters = (s: string) => s.replace(/[^a-z]/g, '');
const unleet = (s: string) => [...s].map((c) => LEET[c] ?? c).join('');

export type PasswordProblem = 'length' | 'classes' | 'phone' | 'common' | 'repeated';

/** Returns the first problem with a customer password, or null when it is acceptable. */
export function passwordProblem(password: string, phone: string): PasswordProblem | null {
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return 'length';
  if (!/\p{Lu}/u.test(password) || !/\p{Ll}/u.test(password) || !/\p{N}/u.test(password)
    || !/[^\p{L}\p{N}\s\p{C}]/u.test(password)) return 'classes';
  const digits = phone.replace(/\D/g, '');
  const national = digits.startsWith('91') && digits.length > 10 ? digits.slice(2) : digits.slice(-10);
  if (national.length >= 10 && password.replace(/\D/g, '').includes(national)) return 'phone';
  if (/^(.)\1+$/.test(password)) return 'repeated';
  const lower = password.toLowerCase();
  // Also look through trailing/leading digits and symbols ("P@ssw0rd1!" -> "p@ssw0rd" -> "password").
  const noTail = lower.replace(/[^a-z]+$/, '');
  const trimmed = noTail.replace(/^[^a-z]+/, '');
  for (const form of new Set([lower, unleet(lower), unleet(noTail), unleet(trimmed)]))
    if (RAW.has(form) || CORES.has(letters(form))) return 'common';
  return null;
}

export const PASSWORD_MESSAGE =
  'Use 8-128 characters with an uppercase letter, a lowercase letter, a number and a special character. ' +
  'Do not use your phone number or a common password.';
