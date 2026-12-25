// Every promise the Create tab keeps about words, files, models and accounts, again with the one Create box on (ADR-0406).
process.env.EXPO_PUBLIC_ONE_CREATE_BOX = 'true';
require('./createTabPrompt.test');
