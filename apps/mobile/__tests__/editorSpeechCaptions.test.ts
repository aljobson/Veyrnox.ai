import { editorSpeechMixRequest, placeEditorSpeechTranscript, type EditorSpeechSource } from '../src/components/editor/tools/useEditorSpeechCaptions';

const source: EditorSpeechSource = { uri: 'file:///clip.mp4', mediaId: 'media', startFrame: 300, inFrame: 150, lenFrames: 90, fps: 30 };

test('mixes only the selected source range at project time zero', () => {
    expect(editorSpeechMixRequest(source)).toEqual({ clips: [{ mediaId: 'media', timelineStartSeconds: 0, sourceStartSeconds: 5,
        durationSeconds: 3, volume: 1, fadeInSeconds: 0, fadeOutSeconds: 0 }], sources: { media: 'file:///clip.mp4' }, frames: 90, fps: 30 });
});

test('maps bounded speech timestamps onto the selected clip timeline start', () => {
    const transcript = { locale: 'en-US', text: 'hello', onDevice: true as const, segments: [{ text: 'hello', startMs: 250, durationMs: 400 }] };
    expect(placeEditorSpeechTranscript(transcript, source).segments).toEqual([{ text: 'hello', startMs: 10_250, durationMs: 400 }]);
    expect(transcript.segments[0].startMs).toBe(250);
});

test('a last word timed past the end of the clip ends with the clip', () => {
    const transcript = { locale: 'en-US', text: 'hello there', onDevice: true as const, segments: [
        { text: 'hello', startMs: 2_200, durationMs: 400 }, { text: 'there', startMs: 2_600, durationMs: 500 }] };
    expect(placeEditorSpeechTranscript(transcript, source).segments).toEqual([
        { text: 'hello', startMs: 12_200, durationMs: 400 }, { text: 'there', startMs: 12_600, durationMs: 400 }]);
});

test('a word timed after the clip has ended is left out', () => {
    const transcript = { locale: 'en-US', text: 'hello there now', onDevice: true as const, segments: [
        { text: 'hello', startMs: 2_200, durationMs: 400 }, { text: 'there', startMs: 3_000, durationMs: 200 }, { text: 'now', startMs: 3_200, durationMs: 200 }] };
    expect(placeEditorSpeechTranscript(transcript, source).segments).toEqual([{ text: 'hello', startMs: 12_200, durationMs: 400 }]);
});
