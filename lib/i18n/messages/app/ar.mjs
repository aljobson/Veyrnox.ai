import { STUDIO_THREEDOT_APP } from './studiothreedot.mjs';
import create_one_screen from './ar/create-one-screen.mjs';
import seedance25 from './ar/seedance25.mjs';
import music_beat_shared from './ar/music-beat-shared.mjs';
import music_beat_details from './ar/music-beat-details.mjs';
import music_beat_recovery from './ar/music-beat-recovery.mjs';
import music_beat_status from './ar/music-beat-status.mjs';
import music_beat_seed from './ar/music-beat-seed.mjs';
import music_beat_enums from './ar/music-beat-enums.mjs';
import music_beat_actions from './ar/music-beat-actions.mjs';
import music_beat_messages from './ar/music-beat-messages.mjs';
import music_beat_labels from './ar/music-beat-labels.mjs';
import music_beat_ai from './ar/music-beat-ai.mjs';
import music_beat_time from './ar/music-beat-time.mjs';
import music_beat_errors from './ar/music-beat-errors.mjs';
import music_beat_ui_2 from './ar/music-beat-ui-2.mjs';
import music_beat_ui_1 from './ar/music-beat-ui-1.mjs';
import music_beat_polish from './ar/music-beat-polish.mjs';
import photo_studio from '../../photoStudioEnglish.mjs';
import app_music from '../../appMusicEnglish.mjs';
import wins from './ar/wins.mjs';
import recap from './ar/recap.mjs';
import data_guidance from './ar/data-guidance.mjs';
import data_errors from './ar/data-errors.mjs';
import meta from './ar/meta.mjs';
import helper_messages from './ar/helper-messages.mjs';
import review_fixes from './ar/review-fixes.mjs';
// Area catalogs stay behind the app-only loader.
import account from './ar/account.mjs';
import chat from './ar/chat.mjs';
import create from './ar/create.mjs';
import library from './ar/library.mjs';
import nav from './ar/nav.mjs';
import publish from './ar/publish.mjs';
import publish_composer from './ar/publish-composer.mjs';
import editor_workspace from './ar/editor-workspace.mjs';
import publish_analytics from './ar/publish-analytics.mjs';
import publish_developer from './ar/publish-developer.mjs';
import publish_inbox from './ar/publish-inbox.mjs';
import editor_generation from './ar/editor-generation.mjs';
import publish_calendar from './ar/publish-calendar.mjs';
import oddlings from './ar/oddlings.mjs';
import editor_legacy from './ar/editor-legacy.mjs';
import create_studio from './ar/create-studio.mjs';
import editor_media from './ar/editor-media.mjs';
import projects from './ar/projects.mjs';
import editor_person from './ar/editor-person.mjs';
import publish_ads from './ar/publish-ads.mjs';
import editor_project from './ar/editor-project.mjs';
import publish_reports from './ar/publish-reports.mjs';
import credits_subscription from './ar/credits-subscription.mjs';
import video_agent from './ar/video-agent.mjs';
import enhance from './ar/enhance.mjs';
import editor_controls from './ar/editor-controls.mjs';
import publish_commerce from './ar/publish-commerce.mjs';
import publish_autolists from './ar/publish-autolists.mjs';
import create_character from './ar/create-character.mjs';
import editor_sheet from './ar/editor-sheet.mjs';
import chat_settings from './ar/chat-settings.mjs';
import chat_workspace from './ar/chat-workspace.mjs';
import chat_media from './ar/chat-media.mjs';
import editor_pack from './ar/editor-pack.mjs';
import editor_transcript from './ar/editor-transcript.mjs';
import editor_motion from './ar/editor-motion.mjs';
import chat_threads from './ar/chat-threads.mjs';
import editor_delivery from './ar/editor-delivery.mjs';
import publish_workflows from './ar/publish-workflows.mjs';
import publish_smartlink from './ar/publish-smartlink.mjs';
import publish_uploads from './ar/publish-uploads.mjs';
import publish_insights from './ar/publish-insights.mjs';
import publish_queues from './ar/publish-queues.mjs';
import film_workspace from './ar/film-workspace.mjs';
import canvas_v2 from './ar/canvas-v2.mjs';
import editor_animation_catalog from './ar/editor-animation-catalog.mjs';
import editor_catalog from './ar/editor-catalog.mjs';
import publish_team from './ar/publish-team.mjs';
import credits_packs from './ar/credits-packs.mjs';
import publish_contacts from './ar/publish-contacts.mjs';
import account_mfa from './ar/account-mfa.mjs';
import editor_shortcuts from './ar/editor-shortcuts.mjs';
import publish_inbox_analytics from './ar/publish-inbox-analytics.mjs';
import editor_animation from './ar/editor-animation.mjs';
import editor_speech from './ar/editor-speech.mjs';
import chat_personas from './ar/chat-personas.mjs';
import editor_saved from './ar/editor-saved.mjs';
import editor_tracks from './ar/editor-tracks.mjs';
import account_appeals from './ar/account-appeals.mjs';
import publish_contact_import from './ar/publish-contact-import.mjs';
import editor_agent from './ar/editor-agent.mjs';
import account_report from './ar/account-report.mjs';
import editor_export from './ar/editor-export.mjs';
import editor_colour from './ar/editor-colour.mjs';
import credits_page from './ar/credits-page.mjs';
import editor_font from './ar/editor-font.mjs';
import film_setup from './ar/film-setup.mjs';
import publish_schedule from './ar/publish-schedule.mjs';
import account_delete from './ar/account-delete.mjs';
import create_sources from './ar/create-sources.mjs';
import editor_original from './ar/editor-original.mjs';
import film_prompts from './ar/film-prompts.mjs';
import editor_brand from './ar/editor-brand.mjs';
import editor_credits from './ar/editor-credits.mjs';
import editor_detection from './ar/editor-detection.mjs';
import editor_filters from './ar/editor-filters.mjs';
import film_masters from './ar/film-masters.mjs';
import chat_controls from './ar/chat-controls.mjs';
import editor_captions from './ar/editor-captions.mjs';
import editor_caption_translation from './ar/editor-caption-translation.mjs';
import editor_review from './ar/editor-review.mjs';
import account_oauth from './ar/account-oauth.mjs';
import editor_brand_assets from './ar/editor-brand-assets.mjs';
import editor_project_files from './ar/editor-project-files.mjs';
import editor_voiceover from './ar/editor-voiceover.mjs';
import editor_layout from './ar/editor-layout.mjs';
import credits_statement from './ar/credits-statement.mjs';
import account_passkeys from './ar/account-passkeys.mjs';
import editor_typography from './ar/editor-typography.mjs';
import publish_contact_profile from './ar/publish-contact-profile.mjs';
import oddlings_catalog from './ar/oddlings-catalog.mjs';
import editor_lyrics from './ar/editor-lyrics.mjs';
import editor_picture from './ar/editor-picture.mjs';
import chat_attach from './ar/chat-attach.mjs';
import tours from './ar/tours.mjs';
import editor_audio_processing from './ar/editor-audio-processing.mjs';
import editor_timing_mask from './ar/editor-timing-mask.mjs';
import film_tests_breakdown_files from './ar/film-tests-breakdown-files.mjs';
import editor_audio_transport_sources from './ar/editor-audio-transport-sources.mjs';
import film_master_export from './ar/film-master-export.mjs';
import editor_options_film_labels from './ar/editor-options-film-labels.mjs';
import library_media_details from './ar/library-media-details.mjs';
import film_prompt_output from './ar/film-prompt-output.mjs';
import explore from './ar/explore.mjs';
import shared_controls from './ar/shared-controls.mjs';
import vibe from './ar/vibe.mjs';
import faceless_reel from './ar/faceless-reel.mjs';
import credits_hard_paywall from './ar/credits-hard-paywall.mjs';
import paywall_offer from './ar/paywall-offer.mjs';
import smart_cut from './ar/smart-cut.mjs';
import audio_hub from './ar/audio-hub.mjs';
import my_voice from './ar/my-voice.mjs';
import music_suno from './ar/music-suno.mjs';
import music_video from './ar/music-video.mjs';
import music_soundcloud from './ar/music-soundcloud.mjs';
import template_catalog from './ar/template-catalog.mjs';
import { ar as music_candidate_cancel } from '../../musicCandidateCancelTranslations.mjs';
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
