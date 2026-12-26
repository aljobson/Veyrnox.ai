import { STUDIO_THREEDOT_APP } from './studiothreedot.mjs';
import create_one_screen from './ko/create-one-screen.mjs';
import seedance25 from './ko/seedance25.mjs';
import music_beat_shared from './ko/music-beat-shared.mjs';
import music_beat_details from './ko/music-beat-details.mjs';
import music_beat_recovery from './ko/music-beat-recovery.mjs';
import music_beat_status from './ko/music-beat-status.mjs';
import music_beat_seed from './ko/music-beat-seed.mjs';
import music_beat_enums from './ko/music-beat-enums.mjs';
import music_beat_actions from './ko/music-beat-actions.mjs';
import music_beat_messages from './ko/music-beat-messages.mjs';
import music_beat_labels from './ko/music-beat-labels.mjs';
import music_beat_ai from './ko/music-beat-ai.mjs';
import music_beat_time from './ko/music-beat-time.mjs';
import music_beat_errors from './ko/music-beat-errors.mjs';
import music_beat_ui_2 from './ko/music-beat-ui-2.mjs';
import music_beat_ui_1 from './ko/music-beat-ui-1.mjs';
import music_beat_polish from './ko/music-beat-polish.mjs';
import photo_studio from '../../photoStudioEnglish.mjs';
import app_music from '../../appMusicEnglish.mjs';
import wins from './ko/wins.mjs';
import recap from './ko/recap.mjs';
import data_guidance from './ko/data-guidance.mjs';
import data_errors from './ko/data-errors.mjs';
import meta from './ko/meta.mjs';
import helper_messages from './ko/helper-messages.mjs';
import review_fixes from './ko/review-fixes.mjs';
// Area catalogs stay behind the app-only loader.
import account from './ko/account.mjs';
import chat from './ko/chat.mjs';
import create from './ko/create.mjs';
import library from './ko/library.mjs';
import nav from './ko/nav.mjs';
import publish from './ko/publish.mjs';
import publish_composer from './ko/publish-composer.mjs';
import editor_workspace from './ko/editor-workspace.mjs';
import publish_analytics from './ko/publish-analytics.mjs';
import publish_developer from './ko/publish-developer.mjs';
import publish_inbox from './ko/publish-inbox.mjs';
import editor_generation from './ko/editor-generation.mjs';
import publish_calendar from './ko/publish-calendar.mjs';
import oddlings from './ko/oddlings.mjs';
import editor_legacy from './ko/editor-legacy.mjs';
import create_studio from './ko/create-studio.mjs';
import editor_media from './ko/editor-media.mjs';
import projects from './ko/projects.mjs';
import editor_person from './ko/editor-person.mjs';
import publish_ads from './ko/publish-ads.mjs';
import editor_project from './ko/editor-project.mjs';
import publish_reports from './ko/publish-reports.mjs';
import credits_subscription from './ko/credits-subscription.mjs';
import video_agent from './ko/video-agent.mjs';
import enhance from './ko/enhance.mjs';
import editor_controls from './ko/editor-controls.mjs';
import publish_commerce from './ko/publish-commerce.mjs';
import publish_autolists from './ko/publish-autolists.mjs';
import create_character from './ko/create-character.mjs';
import editor_sheet from './ko/editor-sheet.mjs';
import chat_settings from './ko/chat-settings.mjs';
import chat_workspace from './ko/chat-workspace.mjs';
import chat_media from './ko/chat-media.mjs';
import editor_pack from './ko/editor-pack.mjs';
import editor_transcript from './ko/editor-transcript.mjs';
import editor_motion from './ko/editor-motion.mjs';
import chat_threads from './ko/chat-threads.mjs';
import editor_delivery from './ko/editor-delivery.mjs';
import publish_workflows from './ko/publish-workflows.mjs';
import publish_smartlink from './ko/publish-smartlink.mjs';
import publish_uploads from './ko/publish-uploads.mjs';
import publish_insights from './ko/publish-insights.mjs';
import publish_queues from './ko/publish-queues.mjs';
import film_workspace from './ko/film-workspace.mjs';
import canvas_v2 from './ko/canvas-v2.mjs';
import editor_animation_catalog from './ko/editor-animation-catalog.mjs';
import editor_catalog from './ko/editor-catalog.mjs';
import publish_team from './ko/publish-team.mjs';
import credits_packs from './ko/credits-packs.mjs';
import publish_contacts from './ko/publish-contacts.mjs';
import account_mfa from './ko/account-mfa.mjs';
import editor_shortcuts from './ko/editor-shortcuts.mjs';
import publish_inbox_analytics from './ko/publish-inbox-analytics.mjs';
import editor_animation from './ko/editor-animation.mjs';
import editor_speech from './ko/editor-speech.mjs';
import chat_personas from './ko/chat-personas.mjs';
import editor_saved from './ko/editor-saved.mjs';
import editor_tracks from './ko/editor-tracks.mjs';
import account_appeals from './ko/account-appeals.mjs';
import publish_contact_import from './ko/publish-contact-import.mjs';
import editor_agent from './ko/editor-agent.mjs';
import account_report from './ko/account-report.mjs';
import editor_export from './ko/editor-export.mjs';
import editor_colour from './ko/editor-colour.mjs';
import credits_page from './ko/credits-page.mjs';
import editor_font from './ko/editor-font.mjs';
import film_setup from './ko/film-setup.mjs';
import publish_schedule from './ko/publish-schedule.mjs';
import account_delete from './ko/account-delete.mjs';
import create_sources from './ko/create-sources.mjs';
import editor_original from './ko/editor-original.mjs';
import film_prompts from './ko/film-prompts.mjs';
import editor_brand from './ko/editor-brand.mjs';
import editor_credits from './ko/editor-credits.mjs';
import editor_detection from './ko/editor-detection.mjs';
import editor_filters from './ko/editor-filters.mjs';
import film_masters from './ko/film-masters.mjs';
import chat_controls from './ko/chat-controls.mjs';
import editor_captions from './ko/editor-captions.mjs';
import editor_caption_translation from './ko/editor-caption-translation.mjs';
import editor_review from './ko/editor-review.mjs';
import account_oauth from './ko/account-oauth.mjs';
import editor_brand_assets from './ko/editor-brand-assets.mjs';
import editor_project_files from './ko/editor-project-files.mjs';
import editor_voiceover from './ko/editor-voiceover.mjs';
import editor_layout from './ko/editor-layout.mjs';
import credits_statement from './ko/credits-statement.mjs';
import account_passkeys from './ko/account-passkeys.mjs';
import editor_typography from './ko/editor-typography.mjs';
import publish_contact_profile from './ko/publish-contact-profile.mjs';
import oddlings_catalog from './ko/oddlings-catalog.mjs';
import editor_lyrics from './ko/editor-lyrics.mjs';
import editor_picture from './ko/editor-picture.mjs';
import chat_attach from './ko/chat-attach.mjs';
import tours from './ko/tours.mjs';
import editor_audio_processing from './ko/editor-audio-processing.mjs';
import editor_timing_mask from './ko/editor-timing-mask.mjs';
import film_tests_breakdown_files from './ko/film-tests-breakdown-files.mjs';
import editor_audio_transport_sources from './ko/editor-audio-transport-sources.mjs';
import film_master_export from './ko/film-master-export.mjs';
import editor_options_film_labels from './ko/editor-options-film-labels.mjs';
import library_media_details from './ko/library-media-details.mjs';
import film_prompt_output from './ko/film-prompt-output.mjs';
import explore from './ko/explore.mjs';
import shared_controls from './ko/shared-controls.mjs';
import vibe from './ko/vibe.mjs';
import faceless_reel from './ko/faceless-reel.mjs';
import credits_hard_paywall from './ko/credits-hard-paywall.mjs';
import paywall_offer from './ko/paywall-offer.mjs';
import smart_cut from './ko/smart-cut.mjs';
import audio_hub from './ko/audio-hub.mjs';
import my_voice from './ko/my-voice.mjs';
import music_suno from './ko/music-suno.mjs';
import music_video from './ko/music-video.mjs';
import music_soundcloud from './ko/music-soundcloud.mjs';
import template_catalog from './ko/template-catalog.mjs';
import { ko as music_candidate_cancel } from '../../musicCandidateCancelTranslations.mjs';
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
