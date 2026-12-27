import { STUDIO_THREEDOT_APP } from './studiothreedot.mjs';
import create_one_screen from './pt/create-one-screen.mjs';
import seedance25 from './pt/seedance25.mjs';
import music_beat_shared from './pt/music-beat-shared.mjs';
import music_beat_details from './pt/music-beat-details.mjs';
import music_beat_recovery from './pt/music-beat-recovery.mjs';
import music_beat_status from './pt/music-beat-status.mjs';
import music_beat_seed from './pt/music-beat-seed.mjs';
import music_beat_enums from './pt/music-beat-enums.mjs';
import music_beat_actions from './pt/music-beat-actions.mjs';
import music_beat_messages from './pt/music-beat-messages.mjs';
import music_beat_labels from './pt/music-beat-labels.mjs';
import music_beat_ai from './pt/music-beat-ai.mjs';
import music_beat_time from './pt/music-beat-time.mjs';
import music_beat_errors from './pt/music-beat-errors.mjs';
import music_beat_ui_2 from './pt/music-beat-ui-2.mjs';
import music_beat_ui_1 from './pt/music-beat-ui-1.mjs';
import music_beat_polish from './pt/music-beat-polish.mjs';
import photo_studio from '../../photoStudioEnglish.mjs';
import app_music from '../../appMusicEnglish.mjs';
import wins from './pt/wins.mjs';
import recap from './pt/recap.mjs';
import data_guidance from './pt/data-guidance.mjs';
import data_errors from './pt/data-errors.mjs';
import meta from './pt/meta.mjs';
import helper_messages from './pt/helper-messages.mjs';
import review_fixes from './pt/review-fixes.mjs';
// Area catalogs stay behind the app-only loader.
import account from './pt/account.mjs';
import chat from './pt/chat.mjs';
import create from './pt/create.mjs';
import library from './pt/library.mjs';
import nav from './pt/nav.mjs';
import publish from './pt/publish.mjs';
import publish_composer from './pt/publish-composer.mjs';
import editor_workspace from './pt/editor-workspace.mjs';
import publish_analytics from './pt/publish-analytics.mjs';
import publish_developer from './pt/publish-developer.mjs';
import publish_inbox from './pt/publish-inbox.mjs';
import editor_generation from './pt/editor-generation.mjs';
import publish_calendar from './pt/publish-calendar.mjs';
import oddlings from './pt/oddlings.mjs';
import editor_legacy from './pt/editor-legacy.mjs';
import create_studio from './pt/create-studio.mjs';
import editor_media from './pt/editor-media.mjs';
import projects from './pt/projects.mjs';
import editor_person from './pt/editor-person.mjs';
import publish_ads from './pt/publish-ads.mjs';
import editor_project from './pt/editor-project.mjs';
import publish_reports from './pt/publish-reports.mjs';
import credits_subscription from './pt/credits-subscription.mjs';
import video_agent from './pt/video-agent.mjs';
import enhance from './pt/enhance.mjs';
import editor_controls from './pt/editor-controls.mjs';
import publish_commerce from './pt/publish-commerce.mjs';
import publish_autolists from './pt/publish-autolists.mjs';
import create_character from './pt/create-character.mjs';
import editor_sheet from './pt/editor-sheet.mjs';
import chat_settings from './pt/chat-settings.mjs';
import chat_workspace from './pt/chat-workspace.mjs';
import chat_media from './pt/chat-media.mjs';
import editor_pack from './pt/editor-pack.mjs';
import editor_transcript from './pt/editor-transcript.mjs';
import editor_motion from './pt/editor-motion.mjs';
import chat_threads from './pt/chat-threads.mjs';
import editor_delivery from './pt/editor-delivery.mjs';
import publish_workflows from './pt/publish-workflows.mjs';
import publish_smartlink from './pt/publish-smartlink.mjs';
import publish_uploads from './pt/publish-uploads.mjs';
import publish_insights from './pt/publish-insights.mjs';
import publish_queues from './pt/publish-queues.mjs';
import film_workspace from './pt/film-workspace.mjs';
import canvas_v2 from './pt/canvas-v2.mjs';
import editor_animation_catalog from './pt/editor-animation-catalog.mjs';
import editor_catalog from './pt/editor-catalog.mjs';
import publish_team from './pt/publish-team.mjs';
import credits_packs from './pt/credits-packs.mjs';
import publish_contacts from './pt/publish-contacts.mjs';
import account_mfa from './pt/account-mfa.mjs';
import editor_shortcuts from './pt/editor-shortcuts.mjs';
import publish_inbox_analytics from './pt/publish-inbox-analytics.mjs';
import editor_animation from './pt/editor-animation.mjs';
import editor_speech from './pt/editor-speech.mjs';
import chat_personas from './pt/chat-personas.mjs';
import editor_saved from './pt/editor-saved.mjs';
import editor_tracks from './pt/editor-tracks.mjs';
import account_appeals from './pt/account-appeals.mjs';
import publish_contact_import from './pt/publish-contact-import.mjs';
import editor_agent from './pt/editor-agent.mjs';
import account_report from './pt/account-report.mjs';
import editor_export from './pt/editor-export.mjs';
import editor_colour from './pt/editor-colour.mjs';
import credits_page from './pt/credits-page.mjs';
import editor_font from './pt/editor-font.mjs';
import film_setup from './pt/film-setup.mjs';
import publish_schedule from './pt/publish-schedule.mjs';
import account_delete from './pt/account-delete.mjs';
import create_sources from './pt/create-sources.mjs';
import editor_original from './pt/editor-original.mjs';
import film_prompts from './pt/film-prompts.mjs';
import editor_brand from './pt/editor-brand.mjs';
import editor_credits from './pt/editor-credits.mjs';
import editor_detection from './pt/editor-detection.mjs';
import editor_filters from './pt/editor-filters.mjs';
import film_masters from './pt/film-masters.mjs';
import chat_controls from './pt/chat-controls.mjs';
import editor_captions from './pt/editor-captions.mjs';
import editor_caption_translation from './pt/editor-caption-translation.mjs';
import editor_review from './pt/editor-review.mjs';
import account_oauth from './pt/account-oauth.mjs';
import editor_brand_assets from './pt/editor-brand-assets.mjs';
import editor_project_files from './pt/editor-project-files.mjs';
import editor_voiceover from './pt/editor-voiceover.mjs';
import editor_layout from './pt/editor-layout.mjs';
import credits_statement from './pt/credits-statement.mjs';
import account_passkeys from './pt/account-passkeys.mjs';
import editor_typography from './pt/editor-typography.mjs';
import publish_contact_profile from './pt/publish-contact-profile.mjs';
import oddlings_catalog from './pt/oddlings-catalog.mjs';
import editor_lyrics from './pt/editor-lyrics.mjs';
import editor_picture from './pt/editor-picture.mjs';
import chat_attach from './pt/chat-attach.mjs';
import tours from './pt/tours.mjs';
import editor_audio_processing from './pt/editor-audio-processing.mjs';
import editor_timing_mask from './pt/editor-timing-mask.mjs';
import film_tests_breakdown_files from './pt/film-tests-breakdown-files.mjs';
import editor_audio_transport_sources from './pt/editor-audio-transport-sources.mjs';
import film_master_export from './pt/film-master-export.mjs';
import editor_options_film_labels from './pt/editor-options-film-labels.mjs';
import library_media_details from './pt/library-media-details.mjs';
import film_prompt_output from './pt/film-prompt-output.mjs';
import explore from './pt/explore.mjs';
import shared_controls from './pt/shared-controls.mjs';
import vibe from './pt/vibe.mjs';
import faceless_reel from './pt/faceless-reel.mjs';
import credits_hard_paywall from './pt/credits-hard-paywall.mjs';
import paywall_offer from './pt/paywall-offer.mjs';
import smart_cut from './pt/smart-cut.mjs';
import audio_hub from './pt/audio-hub.mjs';
import my_voice from './pt/my-voice.mjs';
import music_suno from './pt/music-suno.mjs';
import music_video from './pt/music-video.mjs';
import music_soundcloud from './pt/music-soundcloud.mjs';
import template_catalog from './pt/template-catalog.mjs';
import { pt as music_candidate_cancel } from '../../musicCandidateCancelTranslations.mjs';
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
