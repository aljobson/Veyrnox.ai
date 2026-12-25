const NativeEnvironment = require(require('jest-expo/jest-preset').testEnvironment);
// Load jsdom on the Node side of the Jest VM. Its CommonJS parser adapter
// requires ESM-only parse5 8, which the React Native Jest loader cannot load.
const { JSDOM } = require('jsdom');

module.exports = class EmbedEnvironment extends NativeEnvironment {
    async setup() {
        await super.setup();
        this.global.JSDOM = JSDOM;
    }
};
