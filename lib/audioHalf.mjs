// Which half of the audio a creation is: 'music' (a song, or a split of one) or 'sound' (a sound effect or a voice).
// The server sends no finer type than "audio", so the model tells them apart; its id still works after a model is
// retired. A creation saved as a song is a song whatever made it. Shared by the website and the app.
const SOUND_MODEL_ID = /(^|[-_.])(sfx|sounds|mmaudio|tts|speech|voice|dialogue)([-_.]|$)/;
const SPEECH = /speech|voice|tts|narrat/i;

/**
 * @param {{ model_id?: string, music_song?: { id: string, trashed: boolean } }} job
 * @param {string} [modality] the live catalog's modality for the job's model, when it is still sold
 * @returns {'music'|'sound'}
 */
export function audioHalf(job, modality) {
    if (job.music_song) return 'music';
    const id = String(job.model_id || '');
    return SOUND_MODEL_ID.test(id) || (modality && SPEECH.test(`${modality} ${id}`)) ? 'sound' : 'music';
}
