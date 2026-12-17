export declare const SWAP_MODEL_NAMES: Readonly<Record<string, string>>;
export declare function swapOfferName(modelId: string, catalog?: ReadonlyMap<string, { id?: string; name?: string }> | ReadonlyArray<{ id?: string; name?: string }> | null, offerName?: string): string;
export declare function parseTemplateSwapPrices(body: unknown): Map<string, { credits: number; model: string; name?: string }>;
export declare function validSwapOptions(options: unknown): Array<{ key: 'v4' | 'o1'; name: string; credits: number; default: boolean }> | null;
export declare function selectedSwapOption(offer: unknown): { key: 'v4' | 'o1'; name: string; credits: number; default: boolean } | null;
export declare function swapChoiceFor(input: { id: string; base: unknown; picked: { id: string; key: 'v4' | 'o1' } | null; fallbackName?: string }): { offer: Record<string, unknown> | null; choice: { options: Array<{ key: 'v4' | 'o1'; name: string; credits: number; default: boolean }>; value: 'v4' | 'o1' } | null };
