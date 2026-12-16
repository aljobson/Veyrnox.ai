// Illustrative examples by medium, separate from the large template catalog.
export function modelPreview({ kind, id }) {
  if (kind === 'video') {
    const example = /lip|sync/.test(id) ? 'lip-sync' : /avatar|talk/.test(id) ? 'talking-avatar'
      : /veo/.test(id) ? 'ai-ad-clone' : 'product-video-generator';
    return { poster: `/examples/${example}.jpg`, video: `/examples/${example}.mp4` };
  }
  if (kind === 'audio') return { poster: /speech|voice|tts/.test(id)
    ? '/examples/text-to-speech.webp' : '/music-discover/after-hours.jpg' };
  return { poster: /avatar|portrait/.test(id) ? '/examples/ai-avatar-generator.webp'
    : /nano|image/.test(id) ? '/examples/product-image-generator.webp' : '/examples/first-run-image.webp' };
}
