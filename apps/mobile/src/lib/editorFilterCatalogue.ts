type Rgb = readonly [red: number, green: number, blue: number];
/**
 * How far a filter moves the picture from its normal look at full strength.
 * `black`, `low`, `high` and `white` move red, green and blue in the blackest, dark, bright and whitest parts.
 */
export type FilterRecipe = { brightness?: number; contrast?: number; saturate?: number; hue?: number; black?: Rgb; low?: Rgb; high?: Rgb; white?: Rgb };
export const FILTER_GROUPS = ['clean', 'cinema', 'warm', 'stylised', 'mono'] as const;
export type FilterGroup = (typeof FILTER_GROUPS)[number];

const RECIPES = {
    clean: {
        natural: { brightness: .03, contrast: .08, saturate: .08 },
        crisp: { brightness: .02, contrast: .22, saturate: .08, hue: -3 },
        bright: { brightness: .08, contrast: .04, saturate: .06, low: [.03, .03, .03] },
        airy: { brightness: .05, contrast: -.08, saturate: -.06, black: [.04, .045, .05], high: [.02, .02, .03] },
        portrait: { brightness: .03, contrast: .02, saturate: -.04, low: [.03, .012, .005], high: [.015, .005, -.01] },
        vivid: { contrast: .12, saturate: .35 },
        fresh: { brightness: .03, contrast: .06, saturate: .14, low: [-.01, .01, .02], high: [-.01, .015, .02] },
    },
    cinema: {
        tealOrange: { contrast: .12, saturate: .12, low: [-.06, .015, .05], high: [.06, .01, -.06] },
        film: { contrast: .06, saturate: -.12, black: [.035, .03, .04], low: [-.01, 0, .015], high: [.03, .015, -.025], white: [-.02, -.03, -.06] },
        epic: { contrast: .28, saturate: .1, low: [-.02, -.01, .01], high: [.02, .01, 0] },
        moody: { brightness: -.06, contrast: .16, saturate: -.22, low: [-.02, -.005, .015], high: [-.01, -.015, -.02] },
        midnight: { brightness: -.1, contrast: .12, saturate: -.15, low: [-.04, -.01, .06], high: [-.06, -.02, .04] },
        matte: { contrast: -.1, saturate: -.1, black: [.07, .07, .075], white: [-.04, -.04, -.04] },
        forest: { contrast: .08, saturate: -.05, low: [-.03, .02, -.01], high: [.01, .025, -.03] },
    },
    warm: {
        warm: { brightness: .04, contrast: .1, saturate: .18, hue: 8 },
        golden: { brightness: .04, contrast: .06, saturate: .14, low: [.03, .01, -.03], high: [.05, .025, -.07], white: [0, -.01, -.06] },
        sunset: { contrast: .1, saturate: .2, low: [.05, -.015, .01], high: [.06, 0, -.06] },
        honey: { brightness: .03, contrast: -.02, saturate: .04, low: [.035, .018, -.03], high: [.03, .015, -.05] },
        cosy: { brightness: -.02, contrast: .04, saturate: -.06, black: [.03, .015, 0], low: [.03, .005, -.025], high: [.02, 0, -.05] },
        desert: { contrast: .1, saturate: -.1, low: [.03, .01, -.02], high: [.06, .03, -.06] },
        peach: { brightness: .04, contrast: -.04, saturate: .02, low: [.04, .01, .01], high: [.03, -.005, -.015] },
    },
    stylised: {
        ice: { brightness: .03, contrast: .08, saturate: -.1, low: [-.04, 0, .05], high: [-.05, 0, .04] },
        retro: { contrast: -.04, saturate: -.18, black: [.05, .03, .02], high: [.04, .015, -.06], white: [-.02, -.04, -.1] },
        vintage: { contrast: -.08, saturate: -.3, black: [.07, .05, .045], low: [.02, .01, -.01], high: [.03, .015, -.05], white: [-.03, -.05, -.12] },
        dream: { brightness: .06, contrast: -.14, saturate: .08, black: [.06, .04, .08], high: [.02, -.005, .03] },
        pastel: { brightness: .08, contrast: -.16, saturate: -.12, black: [.06, .06, .07] },
        neon: { contrast: .18, saturate: .45, low: [.03, -.04, .07], high: [.02, -.02, .05] },
        cyber: { contrast: .16, saturate: .2, hue: -6, low: [-.02, -.02, .08], high: [.05, -.04, .04] },
        pop: { contrast: .24, saturate: .5 },
        bleach: { brightness: .04, contrast: .3, saturate: -.5 },
        faded: { contrast: -.18, saturate: -.2, black: [.08, .08, .08] },
    },
    mono: {
        mono: { contrast: .16, saturate: -1 },
        noir: { brightness: -.05, contrast: .45, saturate: -1 },
        silver: { brightness: .08, contrast: .04, saturate: -1 },
        smoke: { contrast: -.16, saturate: -1, black: [.07, .07, .07] },
        ink: { brightness: -.02, contrast: .8, saturate: -1 },
    },
} as const satisfies Record<FilterGroup, Record<string, FilterRecipe>>;

type Recipes = typeof RECIPES;
export type FilterId = { [Group in FilterGroup]: keyof Recipes[Group] }[FilterGroup];
/** Every filter in the order it is shown. */
export const FILTERS: readonly { id: FilterId; group: FilterGroup; recipe: FilterRecipe }[] =
    FILTER_GROUPS.flatMap(group => Object.entries(RECIPES[group]).map(([id, recipe]) => ({ id: id as FilterId, group, recipe })));
