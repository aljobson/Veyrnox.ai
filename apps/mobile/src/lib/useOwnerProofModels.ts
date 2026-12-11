import { useMemo } from 'react';
import type { CatalogModel } from './media';

// Owner-only model discovery is not available in this native build. Public
// catalog models continue to work, including the editor's standard tools.
export function useOwnerProofModels(): CatalogModel[] {
    return [];
}

export function useOwnerProofCatalog(models: CatalogModel[], _includeClip = false): CatalogModel[] {
    return useMemo(() => models, [models]);
}
