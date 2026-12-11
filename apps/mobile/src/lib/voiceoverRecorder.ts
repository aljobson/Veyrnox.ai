import { Platform } from 'react-native';
import type { RecordingOptions } from 'expo-audio';

export const VOICEOVER_AVAILABLE = Platform.OS === 'ios';
export const VOICEOVER_OPTIONS: RecordingOptions = {
    extension: '.wav', sampleRate: 16000, numberOfChannels: 1, bitRate: 256000, isMeteringEnabled: true,
    ios: { outputFormat: 'lpcm', audioQuality: 127, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
    // Required by the shared type; recording is offered only on iOS.
    android: { outputFormat: 'mpeg4', audioEncoder: 'aac' }, web: {},
};
type ExpoAudio = typeof import('expo-audio');
const audio = (): ExpoAudio => require('expo-audio') as ExpoAudio;
export const useAudioRecorder = (...args: Parameters<ExpoAudio['useAudioRecorder']>): ReturnType<ExpoAudio['useAudioRecorder']> => audio().useAudioRecorder(...args);
export const useAudioRecorderState = (...args: Parameters<ExpoAudio['useAudioRecorderState']>): ReturnType<ExpoAudio['useAudioRecorderState']> => audio().useAudioRecorderState(...args);
export const useAudioPlayer = (...args: Parameters<ExpoAudio['useAudioPlayer']>): ReturnType<ExpoAudio['useAudioPlayer']> => audio().useAudioPlayer(...args);
export const requestRecordingPermissionsAsync = (...args: Parameters<ExpoAudio['requestRecordingPermissionsAsync']>): ReturnType<ExpoAudio['requestRecordingPermissionsAsync']> => audio().requestRecordingPermissionsAsync(...args);
export const getRecordingPermissionsAsync = (...args: Parameters<ExpoAudio['getRecordingPermissionsAsync']>): ReturnType<ExpoAudio['getRecordingPermissionsAsync']> => audio().getRecordingPermissionsAsync(...args);
export const setAudioModeAsync = (...args: Parameters<ExpoAudio['setAudioModeAsync']>): ReturnType<ExpoAudio['setAudioModeAsync']> => audio().setAudioModeAsync(...args);
