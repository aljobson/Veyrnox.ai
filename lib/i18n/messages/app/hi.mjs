import { STUDIO_THREEDOT_APP } from './studiothreedot.mjs';
import create_one_screen from './hi/create-one-screen.mjs';
import seedance25 from './hi/seedance25.mjs';
import music_beat_shared from './hi/music-beat-shared.mjs';
import music_beat_details from './hi/music-beat-details.mjs';
import music_beat_recovery from './hi/music-beat-recovery.mjs';
import music_beat_status from './hi/music-beat-status.mjs';
import music_beat_seed from './hi/music-beat-seed.mjs';
import music_beat_enums from './hi/music-beat-enums.mjs';
import music_beat_actions from './hi/music-beat-actions.mjs';
import music_beat_messages from './hi/music-beat-messages.mjs';
import music_beat_labels from './hi/music-beat-labels.mjs';
import music_beat_ai from './hi/music-beat-ai.mjs';
import music_beat_time from './hi/music-beat-time.mjs';
import music_beat_errors from './hi/music-beat-errors.mjs';
import music_beat_ui_2 from './hi/music-beat-ui-2.mjs';
import music_beat_ui_1 from './hi/music-beat-ui-1.mjs';
import music_beat_polish from './hi/music-beat-polish.mjs';
import photo_studio from '../../photoStudioEnglish.mjs';
import app_music from '../../appMusicEnglish.mjs';
import wins from './hi/wins.mjs';
import recap from './hi/recap.mjs';
import data_guidance from './hi/data-guidance.mjs';
import data_errors from './hi/data-errors.mjs';
import meta from './hi/meta.mjs';
import helper_messages from './hi/helper-messages.mjs';
import review_fixes from './hi/review-fixes.mjs';
// Area catalogs stay behind the app-only loader.
import account from './hi/account.mjs';
import chat from './hi/chat.mjs';
import create from './hi/create.mjs';
import library from './hi/library.mjs';
import nav from './hi/nav.mjs';
import publish from './hi/publish.mjs';
import publish_composer from './hi/publish-composer.mjs';
import editor_workspace from './hi/editor-workspace.mjs';
import publish_analytics from './hi/publish-analytics.mjs';
import publish_developer from './hi/publish-developer.mjs';
import publish_inbox from './hi/publish-inbox.mjs';
import editor_generation from './hi/editor-generation.mjs';
import publish_calendar from './hi/publish-calendar.mjs';
import oddlings from './hi/oddlings.mjs';
import editor_legacy from './hi/editor-legacy.mjs';
import create_studio from './hi/create-studio.mjs';
import editor_media from './hi/editor-media.mjs';
import projects from './hi/projects.mjs';
import editor_person from './hi/editor-person.mjs';
import publish_ads from './hi/publish-ads.mjs';
import editor_project from './hi/editor-project.mjs';
import publish_reports from './hi/publish-reports.mjs';
import credits_subscription from './hi/credits-subscription.mjs';
import video_agent from './hi/video-agent.mjs';
import enhance from './hi/enhance.mjs';
import editor_controls from './hi/editor-controls.mjs';
import publish_commerce from './hi/publish-commerce.mjs';
import publish_autolists from './hi/publish-autolists.mjs';
import create_character from './hi/create-character.mjs';
import editor_sheet from './hi/editor-sheet.mjs';
import chat_settings from './hi/chat-settings.mjs';
import chat_workspace from './hi/chat-workspace.mjs';
import chat_media from './hi/chat-media.mjs';
import editor_pack from './hi/editor-pack.mjs';
import editor_transcript from './hi/editor-transcript.mjs';
import editor_motion from './hi/editor-motion.mjs';
import chat_threads from './hi/chat-threads.mjs';
import editor_delivery from './hi/editor-delivery.mjs';
import publish_workflows from './hi/publish-workflows.mjs';
import publish_smartlink from './hi/publish-smartlink.mjs';
import publish_uploads from './hi/publish-uploads.mjs';
import publish_insights from './hi/publish-insights.mjs';
import publish_queues from './hi/publish-queues.mjs';
import film_workspace from './hi/film-workspace.mjs';
import canvas_v2 from './hi/canvas-v2.mjs';
import editor_animation_catalog from './hi/editor-animation-catalog.mjs';
import editor_catalog from './hi/editor-catalog.mjs';
import publish_team from './hi/publish-team.mjs';
import credits_packs from './hi/credits-packs.mjs';
import publish_contacts from './hi/publish-contacts.mjs';
import account_mfa from './hi/account-mfa.mjs';
import editor_shortcuts from './hi/editor-shortcuts.mjs';
import publish_inbox_analytics from './hi/publish-inbox-analytics.mjs';
import editor_animation from './hi/editor-animation.mjs';
import editor_speech from './hi/editor-speech.mjs';
import chat_personas from './hi/chat-personas.mjs';
import editor_saved from './hi/editor-saved.mjs';
import editor_tracks from './hi/editor-tracks.mjs';
import account_appeals from './hi/account-appeals.mjs';
import publish_contact_import from './hi/publish-contact-import.mjs';
import editor_agent from './hi/editor-agent.mjs';
import account_report from './hi/account-report.mjs';
import editor_export from './hi/editor-export.mjs';
import editor_colour from './hi/editor-colour.mjs';
import credits_page from './hi/credits-page.mjs';
import editor_font from './hi/editor-font.mjs';
import film_setup from './hi/film-setup.mjs';
import publish_schedule from './hi/publish-schedule.mjs';
import account_delete from './hi/account-delete.mjs';
import create_sources from './hi/create-sources.mjs';
import editor_original from './hi/editor-original.mjs';
import film_prompts from './hi/film-prompts.mjs';
import editor_brand from './hi/editor-brand.mjs';
import editor_credits from './hi/editor-credits.mjs';
import editor_detection from './hi/editor-detection.mjs';
import editor_filters from './hi/editor-filters.mjs';
import film_masters from './hi/film-masters.mjs';
import chat_controls from './hi/chat-controls.mjs';
import editor_captions from './hi/editor-captions.mjs';
import editor_caption_translation from './hi/editor-caption-translation.mjs';
import editor_review from './hi/editor-review.mjs';
import account_oauth from './hi/account-oauth.mjs';
import editor_brand_assets from './hi/editor-brand-assets.mjs';
import editor_project_files from './hi/editor-project-files.mjs';
import editor_voiceover from './hi/editor-voiceover.mjs';
import editor_layout from './hi/editor-layout.mjs';
import credits_statement from './hi/credits-statement.mjs';
import account_passkeys from './hi/account-passkeys.mjs';
import editor_typography from './hi/editor-typography.mjs';
import publish_contact_profile from './hi/publish-contact-profile.mjs';
import oddlings_catalog from './hi/oddlings-catalog.mjs';
import editor_lyrics from './hi/editor-lyrics.mjs';
import editor_picture from './hi/editor-picture.mjs';
import chat_attach from './hi/chat-attach.mjs';
import tours from './hi/tours.mjs';
import editor_audio_processing from './hi/editor-audio-processing.mjs';
import editor_timing_mask from './hi/editor-timing-mask.mjs';
import film_tests_breakdown_files from './hi/film-tests-breakdown-files.mjs';
import editor_audio_transport_sources from './hi/editor-audio-transport-sources.mjs';
import film_master_export from './hi/film-master-export.mjs';
import editor_options_film_labels from './hi/editor-options-film-labels.mjs';
import library_media_details from './hi/library-media-details.mjs';
import film_prompt_output from './hi/film-prompt-output.mjs';
import explore from './hi/explore.mjs';
import shared_controls from './hi/shared-controls.mjs';
import vibe from './hi/vibe.mjs';
import faceless_reel from './hi/faceless-reel.mjs';
import credits_hard_paywall from './hi/credits-hard-paywall.mjs';
import paywall_offer from './hi/paywall-offer.mjs';
import smart_cut from './hi/smart-cut.mjs';
import audio_hub from './hi/audio-hub.mjs';
import my_voice from './hi/my-voice.mjs';
import music_suno from './hi/music-suno.mjs';
import music_video from './hi/music-video.mjs';
import music_soundcloud from './hi/music-soundcloud.mjs';
import template_catalog from './hi/template-catalog.mjs';
import { hi as music_candidate_cancel } from '../../musicCandidateCancelTranslations.mjs';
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
