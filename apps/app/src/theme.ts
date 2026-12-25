export const theme = {
  colors: {
    background: "#140d10",
    surface: "#1f151a",
    surfaceAlt: "#291a21",
    border: "#3a2830",
    text: "#f7edf0",
    muted: "#b39aa5",
    accent: "#d4586f",
    accentText: "#1a0b10",
    success: "#6fbf8b",
    warning: "#e0a458",
    danger: "#e2685f",
    overlay: "rgba(8, 4, 6, 0.72)",
  },
  radius: { sm: 8, md: 12, lg: 18, pill: 999 },
  space: { xs: 4, sm: 8, md: 12, lg: 20, xl: 32 },
  font: { xs: 12, sm: 14, md: 16, lg: 20, xl: 26, xxl: 34 },
} as const;

/** Every sheet-style modal occupies this share of the viewport on mobile. */
export const MODAL_HEIGHT_RATIO = 0.85;
export const modalPanelHeight = (windowHeight: number) => Math.round(windowHeight * MODAL_HEIGHT_RATIO);

export const breakpoints = { desktop: 768, wide: 1100 } as const;
