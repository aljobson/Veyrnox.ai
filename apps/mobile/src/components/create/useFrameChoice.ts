import { useState } from 'react';

import { FRAME_RATIOS, takesFrame } from '../../lib/aspectFrame';

/**
 * The frame choice for image-to-video models that take no ratio of their own: '' keeps the photo as it is, a ratio
 * crops it to that shape before upload. `options` is null for other models; the choice follows the model.
 */
export function useFrameChoice(modelId: string | undefined): { readonly value: string; readonly set: (value: string) => void; readonly options: readonly string[] | null } {
    const [value, set] = useState('');
    return takesFrame(modelId) ? { value, set, options: ['', ...FRAME_RATIOS] } : { value: '', set, options: null };
}
