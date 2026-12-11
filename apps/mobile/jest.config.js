const expo = require('jest-expo/jest-preset');

module.exports = {
    preset: 'jest-expo',
    testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
    maxWorkers: 2,
    modulePaths: ['<rootDir>/node_modules'],
    moduleNameMapper: {
        '^react-native-audio-worklets$': '<rootDir>/__tests__/helpers/mockAudioWorklets.ts',
        '^expo-widgets$': '<rootDir>/__tests__/helpers/mockExpoWidgets.ts',
    },
    // Music Studio shares the web beat document and its .mjs dependencies.
    transform: { '\\.mjs$': expo.transform['\\.[jt]sx?$'] },
};
