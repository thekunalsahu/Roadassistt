// Crisp vector SVG icons for dynamic RoadAssist UI (navigation maneuvers, map controls, pins)

const svgWrap = (body, size = 18, cls = "") =>
  `<svg class="ui-svg ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  pin: svgWrap('<path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z"/><circle cx="12" cy="11" r="2.2"/>', 16),
  search: svgWrap('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16),
  warning: svgWrap('<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>', 15),
  voiceOn: svgWrap('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>', 16),
  voiceOff: svgWrap('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>', 16),
  fullscreen: svgWrap('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>', 18),
  collapse: svgWrap('<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>', 18),
  directions: svgWrap('<path d="M9 18v-5a3 3 0 0 1 3-3h7"/><polyline points="15 6 19 10 15 14"/>', 17),
  clock: svgWrap('<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>', 15),
  straight: svgWrap('<line x1="12" y1="19" x2="12" y2="5"/><polyline points="6 11 12 5 18 11"/>', 16),
  turnLeft: svgWrap('<path d="M17 19v-6a3 3 0 0 0-3-3H6"/><polyline points="10 6 6 10 10 14"/>', 16),
  turnRight: svgWrap('<path d="M7 19v-6a3 3 0 0 1 3-3h8"/><polyline points="14 6 18 10 14 14"/>', 16),
  uturn: svgWrap('<path d="M17 19V9a5 5 0 0 0-10 0v7"/><polyline points="3 12 7 16 11 12"/>', 16),
  roundabout: svgWrap('<circle cx="12" cy="11" r="4"/><path d="M12 15v5"/><path d="M15.5 8.5 19 5"/><polyline points="15 5 19 5 19 9"/>', 16),
  arrive: svgWrap('<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>', 16),
};

export function maneuverIconSvg(step) {
  const mod = step?.maneuver?.modifier || "";
  const type = step?.maneuver?.type || "";
  if (type === "arrive") return ICONS.arrive;
  if (type === "roundabout" || type === "rotary" || type === "exit roundabout" || type === "exit rotary" || type === "roundabout turn") {
    return ICONS.roundabout;
  }
  if (mod.includes("uturn")) return ICONS.uturn;
  if (mod.includes("left")) return ICONS.turnLeft;
  if (mod.includes("right")) return ICONS.turnRight;
  return ICONS.straight;
}
