// Dates, money and files, written one way everywhere.

export const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** A date-only value is a LOCAL day: "2026-12-31" must not slide to the 30th. */
const toDate = (d: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T00:00:00` : d);

export function day(d: string | null | undefined): string {
  if (!d) return 'Not set';
  const x = toDate(d);
  const sameYear = x.getFullYear() === new Date().getFullYear();
  return x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

export const dayTime = (d: string) => `${day(d)}, ${toDate(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;

/** Today as YYYY-MM-DD in this computer's time. */
export function isoDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const mins = Math.floor((Date.now() - toDate(iso).getTime()) / 60000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  return day(iso);
}

/** "5 h", "2 days": how long something has been waiting. */
export function waited(hours: number): string {
  if (hours < 1) return 'Under 1 h';
  if (hours < 48) return `${Math.floor(hours)} h`;
  return `${Math.floor(hours / 24)} days`;
}
export const hoursSince = (iso: string) => (Date.now() - toDate(iso).getTime()) / 3600000;

export const digits = (s: string) => s.replace(/\D/g, '');

/** Opens WhatsApp on this number. Ten digits are an Indian mobile. */
export function whatsapp(phone: string | null | undefined): string | null {
  const d = digits(phone ?? '');
  if (d.length < 10) return null;
  return `https://wa.me/${d.length === 10 ? `91${d}` : d}`;
}

/** Saves rows as a file Excel opens. A cell that starts like a formula is kept as text. */
export function downloadCsv(name: string, rows: Record<string, string | number | null | undefined>[]) {
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]);
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${isoDay()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
