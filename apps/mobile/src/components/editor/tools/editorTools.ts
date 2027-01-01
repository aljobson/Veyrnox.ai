import { t } from '../../../lib/i18n';
import type { MenuIcon } from '../../../lib/menuIcons';
export type Tool = 'canvas' | 'media' | 'audio' | 'generate' | 'text' | 'captions' | 'transcript' | 'scenes' | 'clips' | 'effects' | 'transitions' | 'filters' | 'animation' | 'motion' | 'mask' | 'markers' | 'brand' | 'adjust' | 'speed' | 'layers';
export const tools: readonly { id: Tool; icon: MenuIcon; label: string }[] = [
    { id: 'canvas', icon: 'crop', label: t('editor.shape') },
    { id: 'media', icon: 'image', label: t('editor.media2') },
    { id: 'audio', icon: 'audio', label: t('editor.audio') },
    { id: 'generate', icon: 'sparkle', label: t('editor.generate') },
    { id: 'text', icon: 'textT', label: t('editor.text2') },
    { id: 'captions', icon: 'captions', label: t('editor.captions') },
    { id: 'transcript', icon: 'article', label: t('editor.transcript') },
    { id: 'scenes', icon: 'slideshow', label: t('editor.scenes') },
    { id: 'clips', icon: 'monitorPlay', label: t('editorClips.title') },
    { id: 'effects', icon: 'magicWand', label: t('editor.effects') },
    { id: 'transitions', icon: 'swap', label: t('editor.transitions') },
    { id: 'filters', icon: 'drop', label: t('editor.filters') },
    { id: 'animation', icon: 'path', label: t('editor.animation') },
    { id: 'motion', icon: 'move', label: t('editorMotion.motion') },
    { id: 'mask', icon: 'mask', label: t('editorMotion.mask') },
    { id: 'markers', icon: 'flag', label: t('editorCore.markersTool') },
    { id: 'brand', icon: 'palette', label: t('editor.brandkit') },
    { id: 'adjust', icon: 'sliders', label: t('editor.adjust2') },
];
