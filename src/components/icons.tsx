/** Small line icon set (16px, 1.5 stroke). Inline so there is no icon dependency. */
const paths: Record<string, React.ReactNode> = {
  flow: <><circle cx="4" cy="4" r="2" /><circle cx="12" cy="12" r="2" /><path d="M6 4h3a3 3 0 0 1 3 3v3" /></>,
  script: <><path d="M4 2h6l3 3v9H4z" /><path d="M10 2v3h3M6 8h5M6 11h4" /></>,
  assets: <><circle cx="6" cy="5" r="2.2" /><path d="M2.5 13c.6-2.4 2-3.6 3.5-3.6S8.9 10.6 9.5 13" /><rect x="10" y="3" width="4" height="4" rx="1" /><path d="M10 10h4v4h-4z" /></>,
  board: <><rect x="2" y="3" width="12" height="7" rx="1" /><path d="M2 13h3M6.5 13h3M11 13h3" /></>,
  cut: <><rect x="2" y="4" width="12" height="8" rx="1.5" /><path d="M7 6.5v3l2.5-1.5z" /></>,
  settings: <><circle cx="8" cy="8" r="2" /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" /></>,
  library: <><path d="M3 2.5v11M6 2.5v11M9 3l3.5 10.2" /></>,
  home: <><path d="M2.5 7 8 2.5 13.5 7v6.5h-11z" /><path d="M6.5 13.5v-4h3v4" /></>,
  plus: <path d="M8 3v10M3 8h10" />,
  sparkle: <path d="M8 2.5 9.3 6.7 13.5 8 9.3 9.3 8 13.5 6.7 9.3 2.5 8l4.2-1.3z" />,
  image: <><rect x="2" y="3" width="12" height="10" rx="1.5" /><circle cx="6" cy="6.5" r="1.2" /><path d="m3 12 3.5-3.5L9 11l2-2 2 2" /></>,
  video: <><rect x="2" y="4" width="9" height="8" rx="1.5" /><path d="m11 7 3-2v6l-3-2" /></>,
  upload: <><path d="M8 11V3M5 6l3-3 3 3" /><path d="M3 11v2h10v-2" /></>,
  check: <path d="m3 8.5 3 3 7-7" />,
  trash: <><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9" /></>,
  copy: <><rect x="5" y="5" width="8" height="8" rx="1.5" /><path d="M3 10.5V3h7.5" /></>,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  send: <path d="M2.5 8 13.5 3 10 13.5 7.5 8.5z" />,
  edit: <path d="M3 13h2.5L13 5.5 10.5 3 3 10.5zM9.5 4l2.5 2.5" />,
  play: <path d="M5 3.5v9l7-4.5z" />,
  pause: <path d="M5 3.5v9M11 3.5v9" />,
  chevron: <path d="m6 4 4 4-4 4" />,
  mic: <><rect x="6" y="2" width="4" height="7" rx="2" /><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2" /></>,
  refresh: <><path d="M13 4v3h-3" /><path d="M12.6 7A4.8 4.8 0 1 0 12 11" /></>,
  download: <><path d="M8 3v8M5 8l3 3 3-3" /><path d="M3 13h10" /></>,
  print: <><path d="M4.5 6V2.5h7V6" /><rect x="2.5" y="6" width="11" height="5" rx="1" /><path d="M4.5 9.5h7v4h-7z" /></>,
  at: <><circle cx="8" cy="8" r="2.6" /><path d="M10.6 8v1.1a1.9 1.9 0 0 0 3.8 0V8A6.4 6.4 0 1 0 11 13.4" /></>,
  inbox: <><path d="M2.5 9.5 4 3.5h8l1.5 6v3h-11z" /><path d="M2.5 9.5h3.2l.8 1.5h3l.8-1.5h3.2" /></>,
  gallery: <><rect x="2" y="2" width="5" height="5" rx="1" /><rect x="9" y="2" width="5" height="5" rx="1" /><rect x="2" y="9" width="5" height="5" rx="1" /><rect x="9" y="9" width="5" height="5" rx="1" /></>,
  wand: <><path d="M3 13 10.5 5.5" /><path d="M11 2v2M14 5h-2M12.6 3.4l-1 1" /></>,
  chat: <><path d="M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z" /></>,
  clock: <><circle cx="8" cy="8" r="5.5" /><path d="M8 4.8V8l2.2 1.4" /></>,
  minus: <path d="M3.5 8h9" />,
  alert: <><path d="M8 2.2 14 13H2z" /><path d="M8 6v3.2M8 11.4v.1" /></>,
  shield: <><path d="M8 2 13 3.8v3.7c0 3-2.1 5.2-5 6.3-2.9-1.1-5-3.3-5-6.3V3.8z" /><path d="m5.8 8 1.5 1.5 3-3" /></>,
  info: <><circle cx="8" cy="8" r="5.5" /><path d="M8 7.2v3.4M8 5.1v.1" /></>,
  diff: <><path d="M8 2.5v11M4 5h3M5.5 3.5v3M9 11h3M10.5 9.5v3" /></>,
};

export function Icon({ name, size = 16 }: { name: keyof typeof paths | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
