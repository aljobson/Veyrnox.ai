// Maps a SpeechRecognition error code to the message shown beside the Dictate button; null = say nothing.
export function dictationErrorKey(code) {
  if (code === 'aborted' || code === 'no-speech') return null;
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'app.promptTools.dictationBlocked';
  if (code === 'audio-capture') return 'app.promptTools.dictationNoMicrophone';
  return 'app.promptTools.dictationFailed';
}
