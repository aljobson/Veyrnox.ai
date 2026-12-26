import { STUDIO_THREEDOT_APP } from './studiothreedot.mjs';
import create_one_screen from './fr/create-one-screen.mjs';
import seedance25 from './fr/seedance25.mjs';
import music_beat_shared from './fr/music-beat-shared.mjs';
import music_beat_details from './fr/music-beat-details.mjs';
import music_beat_recovery from './fr/music-beat-recovery.mjs';
import music_beat_status from './fr/music-beat-status.mjs';
import music_beat_seed from './fr/music-beat-seed.mjs';
import music_beat_enums from './fr/music-beat-enums.mjs';
import music_beat_actions from './fr/music-beat-actions.mjs';
import music_beat_messages from './fr/music-beat-messages.mjs';
import music_beat_labels from './fr/music-beat-labels.mjs';
import music_beat_ai from './fr/music-beat-ai.mjs';
import music_beat_time from './fr/music-beat-time.mjs';
import music_beat_errors from './fr/music-beat-errors.mjs';
import music_beat_ui_2 from './fr/music-beat-ui-2.mjs';
import music_beat_ui_1 from './fr/music-beat-ui-1.mjs';
import music_beat_polish from './fr/music-beat-polish.mjs';
import photo_studio from '../../photoStudioEnglish.mjs';
import app_music from '../../appMusicEnglish.mjs';
import wins from './fr/wins.mjs';
import recap from './fr/recap.mjs';
import data_guidance from './fr/data-guidance.mjs';
import data_errors from './fr/data-errors.mjs';
import meta from './fr/meta.mjs';
import helper_messages from './fr/helper-messages.mjs';
import review_fixes from './fr/review-fixes.mjs';
// Area catalogs stay behind the app-only loader.
import account from './fr/account.mjs';
import chat from './fr/chat.mjs';
import create from './fr/create.mjs';
import library from './fr/library.mjs';
import nav from './fr/nav.mjs';
import publish from './fr/publish.mjs';
import publish_composer from './fr/publish-composer.mjs';
import editor_workspace from './fr/editor-workspace.mjs';
import publish_analytics from './fr/publish-analytics.mjs';
import publish_developer from './fr/publish-developer.mjs';
import publish_inbox from './fr/publish-inbox.mjs';
import editor_generation from './fr/editor-generation.mjs';
import publish_calendar from './fr/publish-calendar.mjs';
import oddlings from './fr/oddlings.mjs';
import editor_legacy from './fr/editor-legacy.mjs';
import create_studio from './fr/create-studio.mjs';
import editor_media from './fr/editor-media.mjs';
import projects from './fr/projects.mjs';
import editor_person from './fr/editor-person.mjs';
import publish_ads from './fr/publish-ads.mjs';
import editor_project from './fr/editor-project.mjs';
import publish_reports from './fr/publish-reports.mjs';
import credits_subscription from './fr/credits-subscription.mjs';
import video_agent from './fr/video-agent.mjs';
import enhance from './fr/enhance.mjs';
import editor_controls from './fr/editor-controls.mjs';
import publish_commerce from './fr/publish-commerce.mjs';
import publish_autolists from './fr/publish-autolists.mjs';
import create_character from './fr/create-character.mjs';
import editor_sheet from './fr/editor-sheet.mjs';
import chat_settings from './fr/chat-settings.mjs';
import chat_workspace from './fr/chat-workspace.mjs';
import chat_media from './fr/chat-media.mjs';
import editor_pack from './fr/editor-pack.mjs';
import editor_transcript from './fr/editor-transcript.mjs';
import editor_motion from './fr/editor-motion.mjs';
import chat_threads from './fr/chat-threads.mjs';
import editor_delivery from './fr/editor-delivery.mjs';
import publish_workflows from './fr/publish-workflows.mjs';
import publish_smartlink from './fr/publish-smartlink.mjs';
import publish_uploads from './fr/publish-uploads.mjs';
import publish_insights from './fr/publish-insights.mjs';
import publish_queues from './fr/publish-queues.mjs';
import film_workspace from './fr/film-workspace.mjs';
import canvas_v2 from './fr/canvas-v2.mjs';
import editor_animation_catalog from './fr/editor-animation-catalog.mjs';
import editor_catalog from './fr/editor-catalog.mjs';
import publish_team from './fr/publish-team.mjs';
import credits_packs from './fr/credits-packs.mjs';
import publish_contacts from './fr/publish-contacts.mjs';
import account_mfa from './fr/account-mfa.mjs';
import editor_shortcuts from './fr/editor-shortcuts.mjs';
import publish_inbox_analytics from './fr/publish-inbox-analytics.mjs';
import editor_animation from './fr/editor-animation.mjs';
import editor_speech from './fr/editor-speech.mjs';
import chat_personas from './fr/chat-personas.mjs';
import editor_saved from './fr/editor-saved.mjs';
import editor_tracks from './fr/editor-tracks.mjs';
import account_appeals from './fr/account-appeals.mjs';
import publish_contact_import from './fr/publish-contact-import.mjs';
import editor_agent from './fr/editor-agent.mjs';
import account_report from './fr/account-report.mjs';
import editor_export from './fr/editor-export.mjs';
import editor_colour from './fr/editor-colour.mjs';
import credits_page from './fr/credits-page.mjs';
import editor_font from './fr/editor-font.mjs';
import film_setup from './fr/film-setup.mjs';
import publish_schedule from './fr/publish-schedule.mjs';
import account_delete from './fr/account-delete.mjs';
import create_sources from './fr/create-sources.mjs';
import editor_original from './fr/editor-original.mjs';
import film_prompts from './fr/film-prompts.mjs';
import editor_brand from './fr/editor-brand.mjs';
import editor_credits from './fr/editor-credits.mjs';
import editor_detection from './fr/editor-detection.mjs';
import editor_filters from './fr/editor-filters.mjs';
import film_masters from './fr/film-masters.mjs';
import chat_controls from './fr/chat-controls.mjs';
import editor_captions from './fr/editor-captions.mjs';
import editor_caption_translation from './fr/editor-caption-translation.mjs';
import editor_review from './fr/editor-review.mjs';
import account_oauth from './fr/account-oauth.mjs';
import editor_brand_assets from './fr/editor-brand-assets.mjs';
import editor_project_files from './fr/editor-project-files.mjs';
import editor_voiceover from './fr/editor-voiceover.mjs';
import editor_layout from './fr/editor-layout.mjs';
import credits_statement from './fr/credits-statement.mjs';
import account_passkeys from './fr/account-passkeys.mjs';
import editor_typography from './fr/editor-typography.mjs';
import publish_contact_profile from './fr/publish-contact-profile.mjs';
import oddlings_catalog from './fr/oddlings-catalog.mjs';
import editor_lyrics from './fr/editor-lyrics.mjs';
import editor_picture from './fr/editor-picture.mjs';
import chat_attach from './fr/chat-attach.mjs';
import tours from './fr/tours.mjs';
import editor_audio_processing from './fr/editor-audio-processing.mjs';
import editor_timing_mask from './fr/editor-timing-mask.mjs';
import film_tests_breakdown_files from './fr/film-tests-breakdown-files.mjs';
import editor_audio_transport_sources from './fr/editor-audio-transport-sources.mjs';
import film_master_export from './fr/film-master-export.mjs';
import editor_options_film_labels from './fr/editor-options-film-labels.mjs';
import library_media_details from './fr/library-media-details.mjs';
import film_prompt_output from './fr/film-prompt-output.mjs';
import explore from './fr/explore.mjs';
import shared_controls from './fr/shared-controls.mjs';
import vibe from './fr/vibe.mjs';
import faceless_reel from './fr/faceless-reel.mjs';
import credits_hard_paywall from './fr/credits-hard-paywall.mjs';
import paywall_offer from './fr/paywall-offer.mjs';
import smart_cut from './fr/smart-cut.mjs';
import audio_hub from './fr/audio-hub.mjs';
import my_voice from './fr/my-voice.mjs';
import music_suno from './fr/music-suno.mjs';
import music_video from './fr/music-video.mjs';
import music_soundcloud from './fr/music-soundcloud.mjs';
import template_catalog from './fr/template-catalog.mjs';
import { fr as music_candidate_cancel } from '../../musicCandidateCancelTranslations.mjs';
const messages = {
  ...STUDIO_THREEDOT_APP,
  ...publish_uploads,
  ...create_one_screen,
  ...seedance25,
  ...music_suno,
  ...template_catalog,
  ...music_candidate_cancel,
  ...music_beat_shared,
  ...music_beat_details,
  ...music_beat_recovery,
  ...music_beat_status,
  ...music_beat_seed,
  ...music_beat_enums,
  ...music_beat_actions,
  ...music_beat_messages,
  ...music_beat_labels,
  ...music_beat_ai,
  ...music_beat_time,
  ...music_beat_errors,
  ...music_beat_ui_2,
  ...music_beat_ui_1, ...music_video, ...music_soundcloud, ...music_beat_polish, ...photo_studio, ...audio_hub, ...my_voice, ...app_music, ...credits_hard_paywall, ...paywall_offer, ...wins, ...recap, ...faceless_reel, ...vibe, ...data_guidance, ...data_errors, ...meta, ...helper_messages, ...review_fixes, ...shared_controls, ...explore, ...film_prompt_output, ...library_media_details, ...editor_options_film_labels, ...film_master_export, ...editor_audio_transport_sources, ...film_tests_breakdown_files, ...editor_timing_mask, ...editor_audio_processing, ...chat_attach, ...tours, ...editor_picture, ...editor_lyrics, ...oddlings_catalog, ...publish_contact_profile, ...editor_typography, ...account_passkeys, ...credits_statement, ...editor_layout, ...editor_voiceover, ...editor_project_files, ...editor_brand_assets, ...account_oauth, ...editor_review, ...editor_caption_translation, ...editor_captions, ...chat_controls, ...film_masters, ...editor_filters, ...editor_detection, ...editor_credits, ...editor_brand, ...film_prompts, ...editor_original, ...create_sources, ...account_delete, ...publish_schedule, ...film_setup, ...editor_font, ...credits_page, ...editor_colour, ...editor_export, ...account_report, ...editor_agent, ...publish_contact_import, ...account_appeals, ...editor_tracks, ...editor_saved, ...chat_personas, ...editor_speech, ...editor_animation, ...publish_inbox_analytics, ...editor_shortcuts, ...account_mfa, ...publish_contacts, ...credits_packs, ...publish_team, ...editor_catalog, ...editor_animation_catalog, ...film_workspace, ...canvas_v2, ...publish_queues, ...publish_insights, ...publish_smartlink, ...publish_workflows, ...editor_delivery, ...chat_threads, ...editor_motion, ...editor_transcript, ...editor_pack, ...chat_media, ...chat_workspace, ...chat_settings, ...editor_sheet, ...create_character, ...publish_autolists, ...publish_commerce, ...editor_controls, ...enhance, ...video_agent, ...credits_subscription, ...publish_reports, ...editor_project, ...publish_ads, ...editor_person, ...projects, ...editor_media, ...create_studio, ...editor_legacy, ...oddlings, ...publish_calendar, ...editor_generation, ...publish_inbox, ...publish_developer, ...publish_analytics, ...editor_workspace, ...account, ...chat, ...create, ...library, ...nav, ...publish, ...publish_composer };
Object.assign(messages, smart_cut);
export default messages;
