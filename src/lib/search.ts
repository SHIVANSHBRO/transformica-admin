import { Profile, displayName } from '../types';
import { digits } from './format';

/** Every word typed must appear in the name, the email or the phone number. */
export function matchesPerson(m: Profile, email: string | null, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = `${displayName(m)} ${email ?? ''}`.toLowerCase();
  const phone = digits(m.phone ?? '');
  // Digits only, so "98765 43210", "+91 9876543210" and "919876543210" all find
  // the same member, however the number is spaced.
  const number = /^[\d\s+()-]+$/.test(q) ? digits(q) : '';
  if (number.length >= 3 && phone.includes(number.length > 10 ? number.slice(-10) : number)) return true;
  return words.every((w) => {
    const d = digits(w);
    return hay.includes(w) || (d.length >= 3 && phone.includes(d.length > 10 ? d.slice(-10) : d));
  });
}
