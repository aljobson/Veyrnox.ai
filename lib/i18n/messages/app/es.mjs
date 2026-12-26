import { STUDIO_THREEDOT_APP } from './studiothreedot.mjs';
import create_one_screen from './es/create-one-screen.mjs';
import seedance25 from './es/seedance25.mjs';
import music_beat_shared from './es/music-beat-shared.mjs';
import music_beat_details from './es/music-beat-details.mjs';
import music_beat_recovery from './es/music-beat-recovery.mjs';
import music_beat_status from './es/music-beat-status.mjs';
import music_beat_seed from './es/music-beat-seed.mjs';
import music_beat_enums from './es/music-beat-enums.mjs';
import music_beat_actions from './es/music-beat-actions.mjs';
import music_beat_messages from './es/music-beat-messages.mjs';
import music_beat_labels from './es/music-beat-labels.mjs';
import music_beat_ai from './es/music-beat-ai.mjs';
import music_beat_time from './es/music-beat-time.mjs';
import music_beat_errors from './es/music-beat-errors.mjs';
import music_beat_ui_2 from './es/music-beat-ui-2.mjs';
import music_beat_ui_1 from './es/music-beat-ui-1.mjs';
import music_beat_polish from './es/music-beat-polish.mjs';
import photo_studio from '../../photoStudioEnglish.mjs';
import app_music from '../../appMusicEnglish.mjs';
import wins from './es/wins.mjs';
import recap from './es/recap.mjs';
import data_guidance from './es/data-guidance.mjs';
import data_errors from './es/data-errors.mjs';
import meta from './es/meta.mjs';
import helper_messages from './es/helper-messages.mjs';
import review_fixes from './es/review-fixes.mjs';
// Area catalogs stay behind the app-only loader.
import account from './es/account.mjs';
import chat from './es/chat.mjs';
import create from './es/create.mjs';
import library from './es/library.mjs';
import nav from './es/nav.mjs';
import publish from './es/publish.mjs';
import publish_composer from './es/publish-composer.mjs';
import editor_workspace from './es/editor-workspace.mjs';
import publish_analytics from './es/publish-analytics.mjs';
import publish_developer from './es/publish-developer.mjs';
import publish_inbox from './es/publish-inbox.mjs';
import editor_generation from './es/editor-generation.mjs';
import publish_calendar from './es/publish-calendar.mjs';
import oddlings from './es/oddlings.mjs';
import editor_legacy from './es/editor-legacy.mjs';
import create_studio from './es/create-studio.mjs';
import editor_media from './es/editor-media.mjs';
import projects from './es/projects.mjs';
import editor_person from './es/editor-person.mjs';
import publish_ads from './es/publish-ads.mjs';
import editor_project from './es/editor-project.mjs';
import publish_reports from './es/publish-reports.mjs';
import credits_subscription from './es/credits-subscription.mjs';
import video_agent from './es/video-agent.mjs';
import enhance from './es/enhance.mjs';
import editor_controls from './es/editor-controls.mjs';
import publish_commerce from './es/publish-commerce.mjs';
import publish_autolists from './es/publish-autolists.mjs';
import create_character from './es/create-character.mjs';
import editor_sheet from './es/editor-sheet.mjs';
import chat_settings from './es/chat-settings.mjs';
import chat_workspace from './es/chat-workspace.mjs';
import chat_media from './es/chat-media.mjs';
import editor_pack from './es/editor-pack.mjs';
import editor_transcript from './es/editor-transcript.mjs';
import editor_motion from './es/editor-motion.mjs';
import chat_threads from './es/chat-threads.mjs';
import editor_delivery from './es/editor-delivery.mjs';
import publish_workflows from './es/publish-workflows.mjs';
import publish_smartlink from './es/publish-smartlink.mjs';
import publish_uploads from './es/publish-uploads.mjs';
import publish_insights from './es/publish-insights.mjs';
import publish_queues from './es/publish-queues.mjs';
import film_workspace from './es/film-workspace.mjs';
import canvas_v2 from './es/canvas-v2.mjs';
import editor_animation_catalog from './es/editor-animation-catalog.mjs';
import editor_catalog from './es/editor-catalog.mjs';
import publish_team from './es/publish-team.mjs';
import credits_packs from './es/credits-packs.mjs';
import publish_contacts from './es/publish-contacts.mjs';
import account_mfa from './es/account-mfa.mjs';
import editor_shortcuts from './es/editor-shortcuts.mjs';
import publish_inbox_analytics from './es/publish-inbox-analytics.mjs';
import editor_animation from './es/editor-animation.mjs';
import editor_speech from './es/editor-speech.mjs';
import chat_personas from './es/chat-personas.mjs';
import editor_saved from './es/editor-saved.mjs';
import editor_tracks from './es/editor-tracks.mjs';
import account_appeals from './es/account-appeals.mjs';
import publish_contact_import from './es/publish-contact-import.mjs';
import editor_agent from './es/editor-agent.mjs';
import account_report from './es/account-report.mjs';
import editor_export from './es/editor-export.mjs';
import editor_colour from './es/editor-colour.mjs';
import credits_page from './es/credits-page.mjs';
import editor_font from './es/editor-font.mjs';
import film_setup from './es/film-setup.mjs';
import publish_schedule from './es/publish-schedule.mjs';
import account_delete from './es/account-delete.mjs';
import create_sources from './es/create-sources.mjs';
import editor_original from './es/editor-original.mjs';
import film_prompts from './es/film-prompts.mjs';
import editor_brand from './es/editor-brand.mjs';
import editor_credits from './es/editor-credits.mjs';
import editor_detection from './es/editor-detection.mjs';
import editor_filters from './es/editor-filters.mjs';
import film_masters from './es/film-masters.mjs';
import chat_controls from './es/chat-controls.mjs';
import editor_captions from './es/editor-captions.mjs';
import editor_caption_translation from './es/editor-caption-translation.mjs';
import editor_review from './es/editor-review.mjs';
import account_oauth from './es/account-oauth.mjs';
import editor_brand_assets from './es/editor-brand-assets.mjs';
import editor_project_files from './es/editor-project-files.mjs';
import editor_voiceover from './es/editor-voiceover.mjs';
import editor_layout from './es/editor-layout.mjs';
import credits_statement from './es/credits-statement.mjs';
import account_passkeys from './es/account-passkeys.mjs';
import editor_typography from './es/editor-typography.mjs';
import publish_contact_profile from './es/publish-contact-profile.mjs';
import oddlings_catalog from './es/oddlings-catalog.mjs';
import editor_lyrics from './es/editor-lyrics.mjs';
import editor_picture from './es/editor-picture.mjs';
import chat_attach from './es/chat-attach.mjs';
import tours from './es/tours.mjs';
import editor_audio_processing from './es/editor-audio-processing.mjs';
import editor_timing_mask from './es/editor-timing-mask.mjs';
import film_tests_breakdown_files from './es/film-tests-breakdown-files.mjs';
import editor_audio_transport_sources from './es/editor-audio-transport-sources.mjs';
import film_master_export from './es/film-master-export.mjs';
import editor_options_film_labels from './es/editor-options-film-labels.mjs';
import library_media_details from './es/library-media-details.mjs';
import film_prompt_output from './es/film-prompt-output.mjs';
import explore from './es/explore.mjs';
import shared_controls from './es/shared-controls.mjs';
import vibe from './es/vibe.mjs';
import faceless_reel from './es/faceless-reel.mjs';
import credits_hard_paywall from './es/credits-hard-paywall.mjs';
import paywall_offer from './es/paywall-offer.mjs';
import smart_cut from './es/smart-cut.mjs';
import audio_hub from './es/audio-hub.mjs';
import my_voice from './es/my-voice.mjs';
import music_suno from './es/music-suno.mjs';
import music_video from './es/music-video.mjs';
import music_soundcloud from './es/music-soundcloud.mjs';
import template_catalog from './es/template-catalog.mjs';
import { es as music_candidate_cancel } from '../../musicCandidateCancelTranslations.mjs';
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
