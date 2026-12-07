export declare const SWAP_MODEL_NAMES: Readonly<Record<string, string>>;
export declare function swapOfferName(modelId: string, catalog?: ReadonlyMap<string, { id?: string; name?: string }> | ReadonlyArray<{ id?: string; name?: string }> | null, offerName?: string): string;
export declare function parseTemplateSwapPrices(body: unknown): Map<string, { credits: number; model: string }>;
