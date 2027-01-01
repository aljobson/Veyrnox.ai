type Ids = ReadonlySet<string>;

// FlatList props that say which tiles are on screen as it scrolls: `onHalf` gets those at least half showing, `onAny`
// those with any part showing.
export function tilesOnScreen<T>(idOf: (item: T) => string, onHalf: (ids: Ids) => void, onAny: (ids: Ids) => void) {
    const report = (percent: number, tell: (ids: Ids) => void) => ({
        viewabilityConfig: { itemVisiblePercentThreshold: percent },
        onViewableItemsChanged: ({ viewableItems }: { viewableItems: { item: T }[] }) => tell(new Set(viewableItems.map(({ item }) => idOf(item)))),
    });
    return { viewabilityConfigCallbackPairs: [report(50, onHalf), report(1, onAny)] };
}
