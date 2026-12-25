/** Stroke icons on a 24 unit grid. */
const PATHS = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  more: 'M4.5 7h15M4.5 12h15M4.5 17h15',
  close: 'M6 6l12 12M18 6 6 18',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20',
  chevron: 'm9 6 6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'm5 12 5 5L20 7',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  unlock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1.2',
  reset: 'M4 5v5h5M4.6 10a8 8 0 1 1-.4 4',
  shuffle: 'M3 7h3.5l9 10H21M3 17h3.5l2.6-2.9M12.6 10.2 15.5 7H21M18 4l3 3-3 3M18 14l3 3-3 3',
  dice: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01',
  library: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  look: 'M12 3a9 9 0 1 0 0 18c1.6 0 2-1 1.6-2.2-.5-1.5.3-2.8 2-2.8H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10ZM7.5 12h.01M9.5 7.8h.01M14.5 7.8h.01',
  shape: 'm12 3 8 5-2 10-6 3-6-3L4 8zM4 8l8 3 8-3M12 11v10',
  surface: 'm12 4 9 4.5-9 4.5-9-4.5zM3 12.5 12 17l9-4.5M3 16.5 12 21l9-4.5',
  material: 'm12 3 8 7-8 11L4 10zM4 10h16M9 10l3 11 3-11-3-7z',
  floor: 'M8 5h8l5 14H3zM12 5v14M5.5 12h13',
  light: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4',
  scene: 'M3 19 8 9l4 4 3-6 6 12zM2 19h20',
  sculpt: 'm14 4 6 6-9 9-7 1 1-7zM12 6l6 6',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.2 3.2 0 1 0 0 6.4A3.2 3.2 0 0 0 12 10Z',
  frame: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M12 9.5v5M9.5 12h5',
  compare: 'M12 3v18M10 5H4v14h6M14 5h6v14h-6M17 9v6',
  turntable: 'M3 13c0 2.5 4 4.5 9 4.5s9-2 9-4.5-4-4.5-9-4.5M14 5.5l-3 3 3 3',
  wireframe: 'm12 3 9 6-3.5 11h-11L3 9zM3 9h18M12 3 6.5 20M12 3l5.5 17',
  open: 'M3 19V5h6l2 3h9v3M3 19l3-8h16l-3 8z',
  save: 'M12 4v11M7.5 11l4.5 4.5L16.5 11M4 19.5h16',
  cube: 'm12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9h.01',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  gauge: 'M4 18a9 9 0 1 1 16 0M12 14l4-5',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.8h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5.5M12 7.8h.01',
  mirror: 'M12 3v18M9 7 3 18h6zM15 7l6 11h-6z',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z',
  mass: 'M12 3.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM6.5 12.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM17.5 12.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  grab: 'M12 20V8M7.5 12.5 12 8l4.5 4.5M4 4h16',
  vertex: 'M4 18 12 7l8 11zM12 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  inflate: 'M3 18c4 0 4-9 9-9s5 9 9 9M12 3v3M10.5 4.5h3',
  carve: 'M3 8c4 0 4 9 9 9s5-9 9-9M10.5 5h3',
  opening: 'M4 20V12a8 8 0 0 1 16 0v8M8.5 20v-7.5a3.5 3.5 0 0 1 7 0V20',
  ledge: 'M4 5h6v7h10v8M10 12v8',
  plateau: 'M3 20 7 9h10l4 11M9 5h6M12 2v5',
  crack: 'm13 3-4 6 4 3-3 4 2 5M13 12l5 3',
  smooth: 'M3 9c3-3 6 3 9 0s6-3 9 0M3 16h18',
  flatten: 'M3 15h18M7 15c1-5 9-5 10 0M12 4v4M10 6l2 2 2-2M3 19h18',
  chip: 'M4 20V9l5-5h11v16zM4 9h5V4',
  pickaxe: 'M5 7c5-4 11-3 15 3-5-3-9-4-15-3ZM12.5 6.5 5 20',
  hammer: 'M7 4h9l2 2.5L16 9H7zM11.5 9v12',
  drill: 'M4 6h9v8H4zM13 8h3v4h-3M16 9.2l5 .8-5 .8M6 14l1 6h3l-.5-6',
  beam: 'M3 9h7v5H3zM5 14v5h3v-5M10 11.5h7M20 11.5h.01M18 7.5l1-1.5M18 15.5l1 1.5M20.5 9l1.5-.7M20.5 14l1.5.7',
  sliders: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1M15 5v4M9 10v4M17 15v4',
  gather: 'M12 3v9M8.5 8.5 12 12l3.5-3.5M4 14l2 6h12l2-6'
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): string {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
}

export function isIconName(name: string): name is IconName {
  return Object.hasOwn(PATHS, name);
}
