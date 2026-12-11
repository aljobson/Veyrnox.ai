import type { ComponentType } from 'react';
import type { DrawOnImageProps } from '../components/DrawOnImage';

export function loadDrawOnImage(): ComponentType<DrawOnImageProps> | null {
    try {
        return require('../components/DrawOnImage').DrawOnImage;
    } catch {
        return null;
    }
}
