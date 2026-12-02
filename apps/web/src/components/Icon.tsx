import type { CSSProperties } from 'react';
const paths = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  panel: 'M3 4h18v16H3zM9 4v16m7-11-3 3 3 3',
  inbox: 'M4 5h16l2 10v4H2v-4L4 5zM2 15h6l2 2h4l2-2h6',
  megaphone: 'm3 10 13-5v14L3 14v-4zm4 5 2 6h3l-2-5m9-7 3-2m-3 8 3 2',
  receipt: 'M5 3l2 2 3-2 2 2 3-2 2 2 2-2v18l-2-2-2 2-3-2-2 2-3-2-2 2zM8 9h8m-8 4h5',
  briefcase: 'M3 7h18v13H3zM9 7V4h6v3m-12 6h18m-10-1v3h2v-3',
  scanner: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m5-8v8m4-8v8m4-8v8',
  lock: 'M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4m-4 4v3',
  plug: 'M8 3v5m8-5v5m-11 0h14m-12 0v3a5 5 0 0 0 10 0V8m-5 8v5',
  history: 'M3 12a9 9 0 1 1 3 7M3 6v6h6m3-5v5l4 2',
  beach: 'M3 12a9 9 0 0 1 18 0H3zm9-9v18m-3 0h6',
  building: 'M4 21V8l8-4 8 4v13M2 21h20m-13-9h1m4 0h1m-6 4h1m4 0h1',
  card: 'M3 5h18v14H3zM3 10h18m-14 5h3',
  sync: 'M20 7v5h-5m-11 5v-5h5M5 9a8 8 0 0 1 14-1m0 7a8 8 0 0 1-14 1',
  offline: 'M3 9a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0m-9 4a4 4 0 0 1 6 0m-3 4h.01M3 3l18 18',
  moon: 'M20.5 14.5A9 9 0 0 1 9.5 3.5a9 9 0 1 0 11 11z',
  archive: 'M3 4h18v5H3zM5 9v11h14V9m-10 4h6',
  id: 'M3 5h18v14H3zM7 15h4m-3-5h2m4 0h4m-4 4h4',
  phone:
    'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  mail: 'M3 6h18v12H3zm0 0 9 7 9-7',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zm9-13 4 4',
  chat: 'M4 4h16v12H9l-5 4V4zm4 5h8m-8 3h5',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2zM7 14h3m4 0h3m-10 4h3',
  users:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  tooth: 'M12 4C8-1 2 3 3 8c1 4 2 13 5 13 2 0 1-8 4-8s2 8 4 8c3 0 4-9 5-13 1-5-5-9-9-4z',
  file: 'M14 2H5v20h14V7zM14 2v6h5M8 12h8m-8 4h8',
  layers: 'M12 3 2 8l10 5 10-5-10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  referral: 'M4 7h12m-4-4 4 4-4 4M20 17H8m4-4-4 4 4 4',
  spark: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3zM20 2v4m-2-2h4',
  wallet: 'M3 5h16v4H3V5zm0 4v11h18V9H3zm13 4h5v4h-5z',
  shield: 'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6l-9-4zM8 12l3 3 5-6',
  settings:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM9 3l1-1h4l1 3 3 1 3 1v4l-2 2 1 3-2 3-3-1-2 3h-4l-1-3-3-1-3-1v-4l2-2-1-3 2-3 3 1z',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  plus: 'M12 5v14M5 12h14',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'm5 12 4 4L19 6',
  clock: 'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  chevron: 'm9 5 7 7-7 7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  logout: 'M9 3H3v18h6m5-14 5 5-5 5m-7-5h12',
  heart: 'M20 4c-3-3-7 0-8 2C11 4 7 1 4 4s-1 7 8 16c9-9 11-13 8-16z',
  info: 'M12 11v6m0-10v.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  alert: 'm12 3 10 18H2L12 3zM12 9v5m0 3v.01',
  chart: 'M3 3v18h18M7 16v-5m5 5V7m5 9v-8',
  sun: 'M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0z',
};
export type IconName = keyof typeof paths;
export function Icon({
  name,
  size = 20,
  style,
}: {
  name: IconName;
  size?: number;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      <path d={paths[name]} />
    </svg>
  );
}
