import { MUSIC_STUDIO_ASSISTANT_TRANSLATIONS } from '../../../musicStudioAssistantTranslations.mjs';
const messages = {
  "app.music.suno.saveNow": "Save now",
  "app.music.suno.err.receipt_unknown": "We could not verify the result. Retry safely with the same request key.",
  "app.music.suno.err.storage_unavailable": "This browser could not keep a safe retry record, so nothing was charged. Allow site storage and try again.",
  "app.music.suno.instrumentalPrivateNote": "Saved lyrics stay in your private draft and are not sent.",
  "app.music.suno.creditDetails": "Credits and usage details",
  "app.music.suno.seedPreviewNote": "The preview recording is not copied.",
  "app.music.suno.seedMix": "Mix attached · drums {drums}% · bass {bass}% · melody {melody}%",
  "app.music.suno.describeVocalControls": "For an exact duration with vocals, use Lyrics.",
  "app.music.suno.originalAccountNamed": "Sign back in to {account} to finish this song.",
  "app.music.suno.createSong": "Create song",
  "app.music.suno.vocals": "Vocals",
  "app.music.suno.surprise": "Surprise me",
  "app.music.suno.paused": "Server generation is paused.",
  "app.music.suno.slotsFull": "All shared request slots are active.",
  "app.music.suno.notEnough": "Not enough credits",
  "app.music.suno.creditsLink": "Credits",
  "app.music.suno.alreadyCreated": "This song was already created — see Your songs.",
  "app.music.suno.retrySafe": "We could not confirm this song — retry safely, you will not be charged twice.",
  "app.music.suno.originalAccount": "Sign back in to the account you used to finish this song.",
  "app.music.suno.priceUpdated": "Price updated — press Create to confirm.",
  "app.music.suno.priceRefresh": "The price will refresh before you confirm.",
  "app.music.suno.priceHeld": "Balance after: {balance} cr · Price held until {time}",
  "app.music.suno.retryCreate": "Retry create",
  "app.music.suno.startOver": "Start over",
  "app.music.suno.startOverWarning": "This may create a second song if the first one went through. Start over?",
  "app.music.suno.order.lost": "We did not see a reply to your press on {when}, so the order may have gone through. Send the same press again to find out. The same press is never charged twice.",
  "app.music.suno.order.startOverWarning": "If the first order went through, you will pay for a second one. Start over?",
  "app.music.suno.order.gone": "That press is no longer waiting for an answer. Look in your songs before you order again.",
  "app.music.suno.clearDraftQuestion": "Clear draft?",
  "app.music.suno.keep": "Keep",
  "app.music.suno.yourSongs": "Your songs",
  "app.music.suno.vocalsUnavailable": "Vocal and lyrics generation is not connected for this model.",
  "app.music.suno.structure": "Song structure",
  "app.music.suno.coWrite": "Co-write in Chat",
  "app.music.suno.noAutoSend": "Chat opens with an unsent request. Review its price before sending.",
  "app.music.suno.chatRequest": "What should Chat help with?",
  "app.music.suno.openAssistant": "Open lyric assistant in Chat",
  "app.music.suno.editLines": "Edit selected lines",
  "app.music.suno.focusLyrics": "Focus lyrics",
  "app.music.suno.expandStyle": "Expand style",
  "app.music.suno.selectLines": "Select one or more lyric lines first.",
  "app.music.suno.durationPrice": "Price changes in {count}-second steps.",
  "app.music.suno.durationFixed": "The quote covers the selected duration.",
 ...MUSIC_STUDIO_ASSISTANT_TRANSLATIONS.en,
  'app.music.suno.title': 'Title',
  'app.music.suno.lyrics': 'Lyrics',
  'app.music.suno.selectStyles': 'Select styles',
  'app.music.suno.clear': 'Clear',
  'app.music.suno.style': 'Style',
  'app.music.suno.exclude': 'Exclude styles',
  'app.music.suno.excludeNote': 'Only the first {count} characters are applied.',
  'app.music.suno.model': 'Model',
  'app.music.suno.vocalGender': 'Vocal gender',
  'app.music.suno.gender.auto': 'Auto',
  'app.music.suno.gender.male': 'Male',
  'app.music.suno.gender.female': 'Female',
  'app.music.suno.styleWeight': 'Style weight',
  'app.music.suno.weirdness': 'Weirdness constraint',
  'app.music.suno.duration': 'Duration',
  'app.music.suno.seconds': 'seconds',
  'app.music.suno.variety': 'Variety',
  'app.music.suno.variety.0': 'Off',
  'app.music.suno.variety.1': 'Normal',
  'app.music.suno.variety.2': 'High',
  'app.music.suno.variety.3': 'Extra',
  'app.music.suno.variety.4': 'Max',
  'app.music.suno.rights': 'I wrote these lyrics or have permission to use them.',
  'app.music.suno.offer': 'Music offer',
  'app.music.suno.custom': 'Custom',
  'app.music.suno.instrumental': 'Instrumental',
  'app.music.suno.controls': 'Song controls',
  'app.music.suno.brief': 'Song brief',
  'app.music.suno.briefPlaceholder': 'Describe the song, mood and story…',
  'app.music.suno.quoting': 'Reviewing…',
  'app.music.suno.sending': 'Sending…',
  'app.music.suno.reviewPrice': 'Review price',
  'app.music.suno.canvasTitle': 'Create a song pair',
  'app.music.suno.canvasHelp': 'Write a song brief, review the exact server quote, then compare versions A and B here.',
  'app.music.suno.generatingPair': 'Creating two versions…',
  'app.music.suno.pairReady': 'Your song pair',
  'app.music.suno.editUnavailable': 'Some editing tools are hidden because this audio format or file size is not supported for those operations.',
  'app.music.suno.style.cinematic': 'Cinematic',
  'app.music.suno.style.electronic': 'Electronic',
  'app.music.suno.style.indie': 'Indie',
  'app.music.suno.style.jazz': 'Jazz',
  'app.music.suno.style.pop': 'Pop',
  'app.music.suno.style.rock': 'Rock',
  'app.music.suno.contract_refreshed': 'Music controls changed. The current contract and draft were refreshed; review your fields before continuing.',
  'app.music.suno.savingDraft': 'Saving private draft…',
  'app.music.suno.savedRevision': 'Saved privately · revision {count}',
  'app.music.suno.draftConflict': 'A newer draft exists. Resolve it before generating.',
  'app.music.suno.changesSave': 'Changes save privately before the quote.',
  'app.music.suno.useServer': 'Use server version',
  'app.music.suno.keepMine': 'Keep my version',
  'app.music.suno.loadingPolicy': 'Loading Music controls…',
  'app.music.suno.retry': 'Retry',
  'app.music.suno.loadingDraft': 'Loading your private draft…',
  'app.music.suno.stylePlaceholder': 'Describe the musical style…',
  'app.music.suno.version': 'Version {label}',
  'app.music.suno.privateDraft': 'Private draft {label}',
  'app.music.suno.state.queued': 'Queued',
  'app.music.suno.state.running': 'Generating',
  'app.music.suno.state.ready': 'Ready',
  'app.music.suno.state.failed': 'Failed',
  'app.music.suno.state.refunded': 'Refunded',
  'app.music.suno.versionStatus': 'Version {label} is {status}',
  'app.music.suno.candidateIndependent': 'This candidate completes independently from the other version.',
  'app.music.suno.playVersion': 'Play version {label}',
  'app.music.suno.candidateRefunded': 'This version did not complete and its candidate charge was returned.',
  'app.music.suno.candidateRefundedPaid': 'This version did not complete. Its paid Credits returned to their original source.',
  'app.music.suno.candidateRefundedFree': 'This version did not complete. Its free use returned to the original day.',
  'app.music.suno.candidateFailed': 'This version did not complete. Check your balance before retrying.'
  ,'app.music.suno.credits.one': '{count} Credit'
  ,'app.music.suno.credits.other': '{count} Credits'
  ,'app.music.suno.sendWithCredits': 'Send · {credits}'
  ,'app.music.suno.dailyAllowance.one': 'Daily allowance · {count} candidate left'
  ,'app.music.suno.dailyAllowance.other': 'Daily allowance · {count} candidates left'
  ,'app.music.suno.dailyAllowanceUnavailable': 'Daily allowance is temporarily unavailable'
  ,'app.music.suno.dailyAllowanceExhausted': 'Daily allowance used for today'
  ,'app.music.suno.dailyCovered.one': 'Daily allowance covers {count} candidate'
  ,'app.music.suno.dailyCovered.other': 'Daily allowance covers {count} candidates'
  ,'app.music.suno.payable': 'Payable now · {credits}'
  ,'app.music.suno.noAccountCredits': 'No account Credits will be spent'
  ,'app.music.suno.resetsAt': 'Resets at {time}'
  ,'app.music.suno.err.daily_allowance_stale': 'Your daily allowance changed. Review the price again before creating.'
  ,'app.music.suno.err.contract_stale': 'Music controls changed. The current contract and draft were refreshed; review the form and request a new quote.'
  ,'app.music.suno.err.contract_refresh_failed': 'Music controls changed, but the refreshed draft could not be loaded. Your text remains on this page.'
  ,'app.music.suno.err.draft_load_failed': 'The private draft could not be loaded. Retry before editing.'
  ,'app.music.suno.err.revision_conflict': 'Your song or Custom draft changed. Close and reopen Reuse before replacing any fields.'
  ,'app.music.suno.err.reuse_unavailable': 'This version has no reusable lyrics or style direction.'
  ,'app.music.suno.err.model_unavailable': 'The verified Custom draft target is currently unavailable.'
  ,'app.music.suno.err.reuse_contract_refreshed': 'Music controls changed. Reuse was refreshed; review the source and try again.'
  ,'app.music.suno.err.reuse_failed': 'The reusable material could not be loaded or applied. Your existing Custom draft is unchanged.'
  ,'app.music.suno.err.unknown': 'Music is temporarily unavailable. No new request was confirmed.'
  ,'app.music.suno.hint.plan_required': 'Custom song generation requires an active paid plan.'
  ,'app.music.suno.hint.custom_unavailable': 'Custom song is temporarily unavailable.'
  ,'app.music.suno.hint.style_required': 'Add a style direction before reviewing the price.'
  ,'app.music.suno.hint.lyrics_required': 'Add lyrics or choose Instrumental before reviewing the price.'
  ,'app.music.suno.hint.rights_required': 'Confirm that you wrote these lyrics or have permission to use them.'
  ,'app.music.suno.hint.concurrency_limit': 'All shared Music slots are active. You can keep editing while a pair finishes.'
  ,'app.music.suno.draft_refreshed': 'The active draft was refreshed unchanged. Your previous text was kept separately.'
  ,'app.music.suno.draftRestored': 'Draft restored from your last visit.'
  ,'app.music.suno.startFresh': 'Start fresh'
  ,'app.music.suno.copyPreviousText': 'Copy previous text into this draft'
  ,'app.music.suno.err.draft_stale': 'The active draft changed. It was refreshed unchanged; review it and request a new price.'
  ,'app.music.suno.cancel.action': 'Cancel queued version'
  ,'app.music.suno.cancel.confirmTitle': 'Cancel this version?'
  ,'app.music.suno.cancel.confirmPaid': 'If it has not reached the model, it stops and {count} Credits return to their original source. If it has started, it continues normally.'
  ,'app.music.suno.cancel.confirmFree': 'If it has not reached the model, it stops and its free use returns to the day it came from. It does not add a free use to a later day.'
  ,'app.music.suno.cancel.keep': 'Keep creating'
  ,'app.music.suno.cancel.confirm': 'Cancel version'
  ,'app.music.suno.cancel.cancelling': 'Cancelling…'
  ,'app.music.suno.cancel.cancelledPaid': 'Cancelled. {count} Credits returned to their original source.'
  ,'app.music.suno.cancel.cancelledFree': 'Cancelled. Its free use returned to the original day.'
  ,'app.music.suno.cancel.cancelled': 'Cancelled. The refund was recorded.'
  ,'app.music.suno.cancel.started': 'This version has already started, so it will finish normally.'
  ,'app.music.suno.cancel.finished': 'This version has already finished.'
  ,'app.music.suno.cancel.frozen': 'Your account is on hold, so this version could not be cancelled.'
  ,'app.music.suno.cancel.rateLimited': 'Too many requests. Wait a moment and try again.'
  ,'app.music.suno.cancel.unavailable': 'Cancellation is not available for this version.'
  ,'app.music.suno.cancel.unsure': 'We could not confirm the cancellation. The version is being checked now.'
  ,'app.music.suno.cancel.state': 'Cancelled'
  ,'app.music.suno.cancel.confirmPaidFormatted': 'If it has not reached the model, it stops and {credits} return to their original source. If it has started, it continues normally.'
  ,'app.music.suno.cancel.cancelledPaidFormatted': 'Cancelled. {credits} returned to their original source.'
  ,'app.music.suno.about.vocals': 'Vocals'
  ,'app.music.suno.about.bpm': '{bpm} BPM'
  ,'app.music.suno.about.keyMajor': '{note} major'
  ,'app.music.suno.about.keyMinor': '{note} minor'
  ,'app.music.suno.about.beatMix': 'Beat editor mix',
  "app.music.suno.songLanguage": "Song language",
  "app.music.suno.songLanguageAuto": "Automatic",
  "app.music.suno.songLanguageHint": "Follows your words when set to Automatic.",
  "app.music.suno.songLanguageTooLong": "Shorten your text slightly to include the selected song language.",
  "app.music.suno.create.heading": "Create a Song",
  "app.music.suno.create.modeGroup": "Music creation mode",
  "app.music.suno.create.modeDescribe": "Describe",
  "app.music.suno.create.modeLyrics": "Lyrics",
  "app.music.suno.create.attachAudio": "Attach your audio",
  "app.music.suno.create.changeAudio": "Change attached audio",
  "app.music.suno.create.attachHint": "Upload an owned MP3 or WAV, or choose one of your verified sources.",
  "app.music.suno.create.attachedHint": "One verified private source is attached to this prompt.",
  "app.music.suno.create.attachedNotice": "The owned audio is attached privately. Price review and generation stay disabled until the selected model supports audio conditioning.",
  "app.music.suno.create.yourTrack": "Your track",
  "app.music.suno.create.currentCreation": "Current creation",
  "app.music.suno.create.private": "Private",
  "app.music.suno.create.landsHere": "Your track will land here.",
  "app.music.suno.create.quoteNote": "Reviewing a quote does not create or charge anything. After confirmation, the track progresses privately.",
  "app.music.suno.upload.fileType": "Choose an MP3 or WAV file. Your current selection is unchanged.",
  "app.music.suno.upload.fileEmpty": "Choose a non-empty audio file. Your current selection is unchanged.",
  "app.music.suno.upload.fileSize": "Choose a source no larger than 20 MB. Your current selection is unchanged.",
  "app.music.suno.upload.stepReserve": "Reserve",
  "app.music.suno.upload.stepUpload": "Upload",
  "app.music.suno.upload.stepVerify": "Verify",
  "app.music.suno.upload.status.verifyFailed": "UPLOADED · VERIFICATION FAILED",
  "app.music.suno.upload.status.incomplete": "UPLOAD INCOMPLETE",
  "app.music.suno.upload.status.reserveFailed": "RESERVATION FAILED · NOTHING UPLOADED",
  "app.music.suno.upload.status.reserving": "RESERVING · NOTHING UPLOADED",
  "app.music.suno.upload.status.uploading": "PRIVATE UPLOAD IN PROGRESS",
  "app.music.suno.upload.status.verifying": "UPLOADED · VERIFYING",
  "app.music.suno.upload.status.local": "LOCAL · NOT UPLOADED",
  "app.music.suno.upload.status.verified": "VERIFIED · PRIVATE",
  "app.music.suno.upload.retry": "Retry upload and verification",
  "app.music.suno.upload.start": "Upload and verify",
  "app.music.suno.upload.reserving": "Reserving private upload…",
  "app.music.suno.upload.uploading": "Uploading privately…",
  "app.music.suno.upload.inspecting": "Inspecting uploaded audio…",
  "app.music.suno.upload.notEnabled": "Owned sources are not enabled in this environment.",
  "app.music.suno.upload.loadFailed": "Owned sources could not be loaded.",
  "app.music.suno.upload.libraryFailed": "This Library sound could not be downloaded. Try again or choose another one.",
  "app.music.suno.upload.libraryTimeout": "The download took too long and was stopped. Check your connection and try again.",
  "app.music.suno.upload.noRecorder": "This browser cannot record audio here. Upload an MP3 or WAV instead.",
  "app.music.suno.upload.recordingReady": "Recording prepared as WAV. Confirm your rights before uploading it privately.",
  "app.music.suno.upload.recordingFailed": "This recording could not be prepared. Try again or upload an MP3 or WAV.",
  "app.music.suno.upload.micDenied": "Microphone access was not available. Allow it in your browser, or upload an MP3 or WAV.",
  "app.music.suno.upload.verified": "Private source verified and attached. No generation request was made. It remains unusable until a compatible model is admitted.",
  "app.music.suno.upload.canceled": "Upload canceled. Nothing was verified or generated; the local file is ready to retry.",
  "app.music.suno.upload.err.source_duration_invalid": "This recording is longer than your current plan allows.",
  "app.music.suno.upload.err.source_duration_unavailable": "The recording duration could not be verified.",
  "app.music.suno.upload.err.source_type_not_supported": "Choose an MP3 or WAV file.",
  "app.music.suno.upload.err.source_size_invalid": "Choose a source no larger than 20 MB.",
  "app.music.suno.upload.err.rights_confirmation_required": "Confirm that you have permission to use both the recording and composition.",
  "app.music.suno.upload.err.storage_upload_failed": "The private upload did not finish. Retry uses the same reservation.",
  "app.music.suno.upload.err.unknown": "The source could not be verified. No generation request was made.",
  "app.music.suno.upload.removed": "Source removed from the active private library.",
  "app.music.suno.upload.removeFailed": "The source could not be removed.",
  "app.music.suno.upload.title": "Attach your own audio",
  "app.music.suno.upload.limits": "MP3 or WAV · up to 20 MB · 8 minutes free or 30 minutes with an active plan.",
  "app.music.suno.upload.close": "Close sources",
  "app.music.suno.upload.chooseLabel": "Choose owned audio",
  "app.music.suno.upload.replaceFile": "Replace file",
  "app.music.suno.upload.chooseFile": "Choose file",
  "app.music.suno.upload.replaceHelp": "Current file stays until its replacement passes checks.",
  "app.music.suno.upload.fileHelp": "MP3 or WAV · 20 MB maximum",
  "app.music.suno.upload.stopRecording": "Stop recording",
  "app.music.suno.upload.record": "Record with microphone",
  "app.music.suno.upload.recordingTime": "Recording {time} / 1:00",
  "app.music.suno.upload.micHint": "Microphone permission is requested only after you press Record.",
  "app.music.suno.upload.selected": "Selected private source",
  "app.music.suno.upload.fileSizePrivate": "{size} MB · private source",
  "app.music.suno.upload.steps": "Private source transfer status",
  "app.music.suno.upload.rights": "I own or have permission to use both this recording and its underlying composition for private generation.",
  "app.music.suno.upload.cancel": "Cancel private upload",
  "app.music.suno.upload.ready": "Ready sources",
  "app.music.suno.upload.rightsVersion": "{duration} · rights v1",
  "app.music.suno.upload.remove": "Remove",
  "app.music.suno.upload.none": "No verified owned audio yet.",
  "app.music.suno.upload.detach": "Detach source",
  "app.music.suno.lyricsMode.eyebrow": "Revision-safe writing",
  "app.music.suno.lyricsMode.workspace": "Lyrics workspace",
  "app.music.suno.lyricsMode.readyTitle": "Your draft can become a private track.",
  "app.music.suno.lyricsMode.draftFirst": "Draft first. Create only when verified.",
  "app.music.suno.lyricsMode.readyBody": "The selected paid model uses your saved style and, unless the track is instrumental, your lyrics. Lyrics need your ownership declaration. Nothing is spent until you review the price and confirm.",
  "app.music.suno.lyricsMode.draftBody": "This workspace keeps original lyrics, style direction and title with optimistic revisions. Choose a Custom-ready catalog model before any quote or spend.",
  "app.music.suno.lyricsMode.currentRevision": "Current revision",
  "app.music.suno.lyricsMode.generation": "Generation",
  "app.music.suno.lyricsMode.readyForPrice": "Ready for price review",
  "app.music.suno.lyricsMode.catalogIncompatible": "Catalog incompatible",
  "app.music.suno.lyricsMode.trackRequest": "Track request",
  "app.music.suno.lyricsMode.untitled": "Untitled sound draft",
  "app.music.suno.lyricsMode.requestLabel": "Music request {n}",
  "app.music.suno.lyricsMode.styleFull": "Your saved style direction is full. Shorten it before adding another Smart Direction choice.",
  "app.music.suno.lyricsMode.saveFirst": "Save the private draft before opening Chat. Your text remains here.",
  "app.music.suno.lyricsMode.signInAgain": "Sign in again before opening the lyric assistant. Nothing was sent.",
  "app.music.suno.lyricsMode.noReturnPath": "This browser could not prepare a private return path. Nothing was sent.",
  "app.music.suno.lyricsMode.noChatDraft": "This browser could not prepare the Chat draft. Nothing was sent.",
  "app.music.suno.lyricsMode.reviewLabel": "Review assistant lyrics",
  "app.music.suno.lyricsMode.returned": "Returned from Chat",
  "app.music.suno.lyricsMode.reviewSelection": "Review the selected-line replacement.",
  "app.music.suno.lyricsMode.reviewDraft": "Review before replacing your draft.",
  "app.music.suno.lyricsMode.changed": "Your Music draft changed after this Chat request.",
  "app.music.suno.lyricsMode.rangeMoved": "The captured range may have moved, so this replacement cannot apply.",
  "app.music.suno.lyricsMode.compare": "Compare carefully; Apply uses the current revision-safe save path.",
  "app.music.suno.lyricsMode.nothingChanged": "Nothing has changed yet. Applying creates a normal unsaved Music revision for review and autosave.",
  "app.music.suno.lyricsMode.replacementLines": "Replacement lines",
  "app.music.suno.lyricsMode.proposal": "Assistant proposal",
  "app.music.suno.lyricsMode.applySelection": "Apply selected-line replacement",
  "app.music.suno.lyricsMode.applyDraft": "Apply assistant draft",
  "app.music.suno.lyricsMode.discard": "Discard",
};
export default messages;
