// The one-screen Create layout's own checks, again with the one Create box on (ADR-0406).
process.env.EXPO_PUBLIC_ONE_CREATE_BOX = 'true';
require('./createOneScreen.test');
