import { STUDIO_THREEDOT_APP } from './studiothreedot.mjs';
import create_one_screen from './ja/create-one-screen.mjs';
import seedance25 from './ja/seedance25.mjs';
import music_beat_shared from './ja/music-beat-shared.mjs';
import music_beat_details from './ja/music-beat-details.mjs';
import music_beat_recovery from './ja/music-beat-recovery.mjs';
import music_beat_status from './ja/music-beat-status.mjs';
import music_beat_seed from './ja/music-beat-seed.mjs';
import music_beat_enums from './ja/music-beat-enums.mjs';
import music_beat_actions from './ja/music-beat-actions.mjs';
import music_beat_messages from './ja/music-beat-messages.mjs';
import music_beat_labels from './ja/music-beat-labels.mjs';
import music_beat_ai from './ja/music-beat-ai.mjs';
import music_beat_time from './ja/music-beat-time.mjs';
import music_beat_errors from './ja/music-beat-errors.mjs';
import music_beat_ui_2 from './ja/music-beat-ui-2.mjs';
import music_beat_ui_1 from './ja/music-beat-ui-1.mjs';
import music_beat_polish from './ja/music-beat-polish.mjs';
import photo_studio from '../../photoStudioEnglish.mjs';
import app_music from '../../appMusicEnglish.mjs';
import wins from './ja/wins.mjs';
import recap from './ja/recap.mjs';
import data_guidance from './ja/data-guidance.mjs';
import data_errors from './ja/data-errors.mjs';
import meta from './ja/meta.mjs';
import helper_messages from './ja/helper-messages.mjs';
import review_fixes from './ja/review-fixes.mjs';
// Area catalogs stay behind the app-only loader.
import account from './ja/account.mjs';
import chat from './ja/chat.mjs';
import create from './ja/create.mjs';
import library from './ja/library.mjs';
import nav from './ja/nav.mjs';
import publish from './ja/publish.mjs';
import publish_composer from './ja/publish-composer.mjs';
import editor_workspace from './ja/editor-workspace.mjs';
import publish_analytics from './ja/publish-analytics.mjs';
import publish_developer from './ja/publish-developer.mjs';
import publish_inbox from './ja/publish-inbox.mjs';
import editor_generation from './ja/editor-generation.mjs';
import publish_calendar from './ja/publish-calendar.mjs';
import oddlings from './ja/oddlings.mjs';
import editor_legacy from './ja/editor-legacy.mjs';
import create_studio from './ja/create-studio.mjs';
import editor_media from './ja/editor-media.mjs';
import projects from './ja/projects.mjs';
import editor_person from './ja/editor-person.mjs';
import publish_ads from './ja/publish-ads.mjs';
import editor_project from './ja/editor-project.mjs';
import publish_reports from './ja/publish-reports.mjs';
import credits_subscription from './ja/credits-subscription.mjs';
import video_agent from './ja/video-agent.mjs';
import enhance from './ja/enhance.mjs';
import editor_controls from './ja/editor-controls.mjs';
import publish_commerce from './ja/publish-commerce.mjs';
import publish_autolists from './ja/publish-autolists.mjs';
import create_character from './ja/create-character.mjs';
import editor_sheet from './ja/editor-sheet.mjs';
import chat_settings from './ja/chat-settings.mjs';
import chat_workspace from './ja/chat-workspace.mjs';
import chat_media from './ja/chat-media.mjs';
import editor_pack from './ja/editor-pack.mjs';
import editor_transcript from './ja/editor-transcript.mjs';
import editor_motion from './ja/editor-motion.mjs';
import chat_threads from './ja/chat-threads.mjs';
import editor_delivery from './ja/editor-delivery.mjs';
import publish_workflows from './ja/publish-workflows.mjs';
import publish_smartlink from './ja/publish-smartlink.mjs';
import publish_uploads from './ja/publish-uploads.mjs';
import publish_insights from './ja/publish-insights.mjs';
import publish_queues from './ja/publish-queues.mjs';
import film_workspace from './ja/film-workspace.mjs';
import canvas_v2 from './ja/canvas-v2.mjs';
import editor_animation_catalog from './ja/editor-animation-catalog.mjs';
import editor_catalog from './ja/editor-catalog.mjs';
import publish_team from './ja/publish-team.mjs';
import credits_packs from './ja/credits-packs.mjs';
import publish_contacts from './ja/publish-contacts.mjs';
import account_mfa from './ja/account-mfa.mjs';
import editor_shortcuts from './ja/editor-shortcuts.mjs';
import publish_inbox_analytics from './ja/publish-inbox-analytics.mjs';
import editor_animation from './ja/editor-animation.mjs';
import editor_speech from './ja/editor-speech.mjs';
import chat_personas from './ja/chat-personas.mjs';
import editor_saved from './ja/editor-saved.mjs';
import editor_tracks from './ja/editor-tracks.mjs';
import account_appeals from './ja/account-appeals.mjs';
import publish_contact_import from './ja/publish-contact-import.mjs';
import editor_agent from './ja/editor-agent.mjs';
import account_report from './ja/account-report.mjs';
import editor_export from './ja/editor-export.mjs';
import editor_colour from './ja/editor-colour.mjs';
import credits_page from './ja/credits-page.mjs';
import editor_font from './ja/editor-font.mjs';
import film_setup from './ja/film-setup.mjs';
import publish_schedule from './ja/publish-schedule.mjs';
import account_delete from './ja/account-delete.mjs';
import create_sources from './ja/create-sources.mjs';
import editor_original from './ja/editor-original.mjs';
import film_prompts from './ja/film-prompts.mjs';
import editor_brand from './ja/editor-brand.mjs';
import editor_credits from './ja/editor-credits.mjs';
import editor_detection from './ja/editor-detection.mjs';
import editor_filters from './ja/editor-filters.mjs';
import film_masters from './ja/film-masters.mjs';
import chat_controls from './ja/chat-controls.mjs';
import editor_captions from './ja/editor-captions.mjs';
import editor_caption_translation from './ja/editor-caption-translation.mjs';
import editor_review from './ja/editor-review.mjs';
import account_oauth from './ja/account-oauth.mjs';
import editor_brand_assets from './ja/editor-brand-assets.mjs';
import editor_project_files from './ja/editor-project-files.mjs';
import editor_voiceover from './ja/editor-voiceover.mjs';
import editor_layout from './ja/editor-layout.mjs';
import credits_statement from './ja/credits-statement.mjs';
import account_passkeys from './ja/account-passkeys.mjs';
import editor_typography from './ja/editor-typography.mjs';
import publish_contact_profile from './ja/publish-contact-profile.mjs';
import oddlings_catalog from './ja/oddlings-catalog.mjs';
import editor_lyrics from './ja/editor-lyrics.mjs';
import editor_picture from './ja/editor-picture.mjs';
import chat_attach from './ja/chat-attach.mjs';
import tours from './ja/tours.mjs';
import editor_audio_processing from './ja/editor-audio-processing.mjs';
import editor_timing_mask from './ja/editor-timing-mask.mjs';
import film_tests_breakdown_files from './ja/film-tests-breakdown-files.mjs';
import editor_audio_transport_sources from './ja/editor-audio-transport-sources.mjs';
import film_master_export from './ja/film-master-export.mjs';
import editor_options_film_labels from './ja/editor-options-film-labels.mjs';
import library_media_details from './ja/library-media-details.mjs';
import film_prompt_output from './ja/film-prompt-output.mjs';
import explore from './ja/explore.mjs';
import shared_controls from './ja/shared-controls.mjs';
import vibe from './ja/vibe.mjs';
import faceless_reel from './ja/faceless-reel.mjs';
import credits_hard_paywall from './ja/credits-hard-paywall.mjs';
import paywall_offer from './ja/paywall-offer.mjs';
import smart_cut from './ja/smart-cut.mjs';
import audio_hub from './ja/audio-hub.mjs';
import my_voice from './ja/my-voice.mjs';
import music_suno from './ja/music-suno.mjs';
import music_video from './ja/music-video.mjs';
import music_soundcloud from './ja/music-soundcloud.mjs';
import template_catalog from './ja/template-catalog.mjs';
import { ja as music_candidate_cancel } from '../../musicCandidateCancelTranslations.mjs';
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
