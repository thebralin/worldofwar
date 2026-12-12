import { flagDesign, flagShapes } from './flags';
// Линейные иконки интерфейса (стиль D).
const P: Record<string, string> = {
  gold: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v8M9.5 10h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4',
  prod: 'M4 20V10l5 3V10l5 3V6h6v14z',
  flask: 'M10 3h4M11 3v6l-5 9a2 2 0 0 0 1.8 3h8.4a2 2 0 0 0 1.8-3l-5-9V3',
  men: 'M9 5a3 3 0 1 0 0 6a3 3 0 1 0 0-6M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 6.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M16 14c2.8 0 5 2.2 5 5',
  pause: 'M9 5v14M15 5v14',
  play: 'M8 5l11 7-11 7z',
  minus: 'M6 12h12',
  plus: 'M6 12h12M12 6v12',
  crown: 'M4 18h16M5 18 4 8l5 4 3-6 3 6 5-4-1 10',
  coins: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6',
  hand: 'M3 12h4l3-3h4l3 3h4M7 12l4 4a2 2 0 0 0 3 0l3-4',
  sword: 'M14 4h6v6L9 21l-6-6zM5 13l6 6',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  close: 'M6 6l12 12M18 6L6 18',
  chevDown: 'M6 9l6 6 6-6',
  chevRight: 'M9 6l6 6-6 6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  horse: 'M5 20l2-6-2-3 4-6 7 1 3 4-2 2-3-1-1 3 2 6',
  cat: 'M4 20h16M7 20l3-8h4l3 8M10 12L6 5M5 5h3',
  spear: 'M12 2l2.5 5h-5zM12 7v15M8.5 19h7',
  bow: 'M7 3c6 3 6 15 0 18M7 3v18M4 12h15M16 9l3 3-3 3',
  peak: 'M3 20l6-11 4 6 3-4 5 9z',
  para: 'M3 11a9 7 0 0 1 18 0zM3 11l9 8 9-8M12 11v8M9 21h6',
  atom: 'M12 10.5a1.5 1.5 0 1 0 0.01 0M10.5 9.4L7.4 4.1A9 9 0 0 1 16.6 4.1L13.5 9.4M14 12.6l6.1 0.2a9 9 0 0 1-4.6 7.9L12.5 15.5M10 12.6l-6.1 0.2a9 9 0 0 0 4.6 7.9L11.5 15.5',
  sail: 'M12 3v13M12 4l7 11h-7M4 19h16l-2 2H6z',
  cargo: 'M3 14h18l-2 5H5zM6 14V9h5v5M13 14V7h5v7',
  sub: 'M3 14c0-2 3-4 9-4s9 2 9 4-3 4-9 4-9-2-9-4zM11 10V6h3v4',
  carrier: 'M2 13h20l-3 5H5zM14 13V8h4v5M4 11h9',
  anchor: 'M12 5a2 2 0 1 0 0.01 0M12 7v14M8 10h8M4 13c0 4 4 8 8 8s8-4 8-8',
  check: 'M5 12l5 5 9-10',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  // ---- технологии ----
  tent: 'M3 20h18M5 20l7-14 7 14M9 20l3-5 3 5',
  hammer: 'M4 20l9-9M11 9l5-5 4 4-5 5zM14 6l4 4',
  city: 'M3 20h18M5 20V10h5v10M10 20V5h6v15M16 20v-8h3v8M12 8h2M12 11h2M12 14h2',
  drop: 'M12 3c3 5 6 8 6 12a6 6 0 0 1-12 0c0-4 3-7 6-12z',
  book: 'M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z',
  wall: 'M3 6h18v12H3zM3 10h18M3 14h18M9 6v4M15 6v4M6 10v4M12 10v4M18 10v4M9 14v4M15 14v4',
  temple: 'M3 20h18M4 8h16M12 3l8 5H4zM6 8v12M10 8v12M14 8v12M18 8v12',
  scroll: 'M6 3h10l3 3v15H6zM9 9h7M9 13h7M9 17h4',
  scales: 'M12 4v16M8 20h8M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z',
  ship: 'M3 15h18l-3 5H6zM12 3v12M12 4l6 8h-6',
  helmet: 'M5 15a7 7 0 0 1 14 0v4H5zM12 8v11M5 15h14',
  gear: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  castle: 'M4 20V9h3V6h2v3h2V6h2v3h2V6h2v3h3v11zM10 20v-5h4v5',
  banner: 'M5 21V4M5 4h12l-3 4 3 4H5',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 1 1 2 2 3 2 0-2-1-4 0-6z',
  cannon: 'M3 13l12-6 2 4-12 6zM7 18a2.5 2.5 0 1 0 0.01 0M17 9l4-2',
  star: 'M12 3l3 5 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1z',
  chart: 'M4 4v16h16M7 15l4-5 3 3 5-7',
  cross: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  rifle: 'M3 16l15-9 2 2-15 9zM8 14l1 4h3l-1-5',
  train: 'M6 4h12v11H6zM6 10h12M8 18l-2 3M16 18l2 3M4 21h16',
  factory: 'M3 20V11l5 3v-3l5 3V5h4v15zM3 20h18',
  cap: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6',
  tank: 'M3 16h18v3H3zM5 16v-4h10v4M15 13h6M8 12V9h5v3',
  plane: 'M12 2v20M3 12l9-3 9 3M8 20l4-2 4 2',
  bolt: 'M13 2L5 14h6l-1 8 8-12h-6z',
  radio: 'M12 10v11M8 21h8M8 7a5 5 0 0 1 8 0M5 4a9 9 0 0 1 14 0',
  truck: 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 18a2 2 0 1 0 0.01 0M17 18a2 2 0 1 0 0.01 0',
  rocket: 'M12 2c3 3 4 7 4 11l-4 4-4-4c0-4 1-8 4-11zM8 13l-3 4h4M16 13l3 4h-4M12 17v4',
  satellite: 'M9 9l6 6M4 8l4-4 4 4-4 4zM12 16l4-4 4 4-4 4zM15 3a6 6 0 0 1 6 6',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
};

export function Icon({ name, color = 'currentColor', size = 16, width = 1.8 }: { name: string; color?: string; size?: number; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} stroke-width={width} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={P[name]} />
    </svg>
  );
}

export function Flag({ cid, color, w = 54, h = 36 }: { cid: string; color: string; w?: number; h?: number }) {
  const d = flagDesign(cid, color);
  return (
    <svg width={w} height={h} viewBox="0 0 54 36" aria-hidden="true" class="flag">
      <rect width="54" height="36" fill={color} />
      {flagShapes(d).map((sh) => sh.tag === 'rect' ? <rect {...sh.attrs} /> : sh.tag === 'circle' ? <circle {...sh.attrs} /> : <path {...sh.attrs} />)}
      <rect x="0.5" y="0.5" width="53" height="35" fill="none" stroke="#000" stroke-opacity="0.6" />
    </svg>
  );
}
