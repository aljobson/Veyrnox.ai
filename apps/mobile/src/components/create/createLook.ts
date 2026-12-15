/** The numbers of the website's Create forms, in points. Every Create screen reads them from here and nowhere else. */
export const CREATE_LOOK = {
    boxRadius: 24,
    tabRadius: 16,
    tabItemRadius: 12,
    pill: 999,
    icon: 20,
    buttonHeight: 52,
    disabledOpacity: 0.4,
    textMin: 96,
    textMax: 240,
    /** The text area never takes more than this share of the window, so a small phone keeps room for the options. */
    textShare: 0.3,
} as const;
/** The tallest the text area may grow before it scrolls. */
export const promptTextMax = (windowHeight: number) =>
    Math.min(CREATE_LOOK.textMax, Math.max(CREATE_LOOK.textMin, Math.round(windowHeight * CREATE_LOOK.textShare)));
