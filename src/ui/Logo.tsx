// The Transformica mark, as vectors (the same drawing as the website's).
// `light` is the version for dark ground.

import { useId } from 'react';

const T = 'M0 87.19V80.42C0 42.42 33.95 0 84.15 0H472.84L397.14 87.19H280.42V222.86L188.52 330.6V87.19Z';
const A = 'M464.93 65.69A66.94 66.94 0 0 0 568.62 89.17V424.59H476.64V182.74L270.94 424.59H157.89Z';
const FOLD = 'M315.05 240.92Q395.95 191.12 476.64 182.74L270.94 424.59H157.89Z';

export function LogoMark({ size = 34, light = false }: { size?: number; light?: boolean }) {
  const id = useId().replace(/:/g, '');
  const c = light
    ? { t: ['#EFEFF1', '#FFFFFF'], a: ['#7FA6FF', '#3A64F5'], f: ['#2E5CF6', '#2647C8'], d: ['#17C98F', '#5EE6B8'] }
    : { t: ['#1E1B3A', '#2F2D5E'], a: ['#4A87E1', '#2F49A6'], f: ['#233C9C', '#2E4FAC'], d: ['#0BA28C', '#1DE0AC'] };
  return (
    <svg viewBox="0 0 569 425" width={size} height={(size * 425) / 569} role="img" aria-label="Transformica">
      <defs>
        <linearGradient id={`${id}t`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={c.t[0]} /><stop offset="1" stopColor={c.t[1]} /></linearGradient>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c.a[0]} /><stop offset="1" stopColor={c.a[1]} /></linearGradient>
        <linearGradient id={`${id}f`} x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c.f[0]} /><stop offset="1" stopColor={c.f[1]} /></linearGradient>
        <linearGradient id={`${id}d`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={c.d[0]} /><stop offset="1" stopColor={c.d[1]} /></linearGradient>
      </defs>
      <path d={T} fill={`url(#${id}t)`} />
      <path d={A} fill={`url(#${id}a)`} />
      <path d={FOLD} fill={`url(#${id}f)`} />
      <circle cx="525.11" cy="39.32" r="39.09" fill={`url(#${id}d)`} />
    </svg>
  );
}
