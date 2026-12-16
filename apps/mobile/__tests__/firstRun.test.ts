import en from '../src/lib/i18n/messages/en';
declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { readFileSync: (p: string, e: 'utf8') => string; existsSync: (p: string) => boolean };
const path = require('path') as { join: (...p: string[]) => string };
const read = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', 'src', ...p), 'utf8');

import { FIRST_RUN_SLOT, FIRST_RUN_VERSION, WELCOME_CARDS, creditsCardKeys, hasSeenWelcome, serializeSeen } from '../src/lib/firstRun';

describe('the first-run record (N3)', () => {
    test('nothing stored means the welcome has not been seen', () => {
        expect(hasSeenWelcome(null)).toBe(false);
        expect(hasSeenWelcome(undefined)).toBe(false);
        expect(hasSeenWelcome('')).toBe(false);
    });

    test('only our own versioned record counts as seen', () => {
        expect(hasSeenWelcome(serializeSeen())).toBe(true);
        expect(FIRST_RUN_VERSION).toBe(2);
        expect(FIRST_RUN_SLOT).toBe('veyrnox.welcome.seen.v2');
        expect(hasSeenWelcome('{"version":1,"seen":true}')).toBe(false);
        expect(hasSeenWelcome('{"version":3,"seen":true}')).toBe(false);
        expect(hasSeenWelcome('{"version":1,"seen":false}')).toBe(false);
        expect(hasSeenWelcome('true')).toBe(false);
        expect(hasSeenWelcome('not json')).toBe(false);
        expect(hasSeenWelcome('[]')).toBe(false);
    });

    test('the storage name uses only the characters SecureStore allows', () => {
        expect(FIRST_RUN_SLOT).toMatch(/^[A-Za-z0-9._-]+$/);
    });
});

describe('the cards', () => {
    test('the intro is one hello, shown by Vey above the first question; the credits line moved to the recap', () => {
        expect(WELCOME_CARDS).toEqual(['hello']);
    });

    test('the credits card names the real free amount when the server gave one', () => {
        expect(creditsCardKeys(10)).toEqual({ title: 'welcome.credits.title', body: 'welcome.credits.free', count: 10 });
        expect(creditsCardKeys(1).count).toBe(1);
    });

    test('with no free credits, or an unreadable amount, it explains credits without a number', () => {
        for (const n of [0, -3, Number.NaN, null, undefined]) {
            expect(creditsCardKeys(n as number | null | undefined)).toEqual({ title: 'welcome.credits.title', body: 'welcome.credits.generic', count: null });
        }
    });
});

describe('the credits card under the hard paywall', () => {
    test('states that payment is required, never the account balance', () => {
        const hard = { title: 'welcome.credits.title', body: 'credits.hardPaywall.paidBody', count: null };
        expect(creditsCardKeys(0, 10)).toEqual(hard);
        expect(creditsCardKeys(25, 10)).toEqual(hard);
        expect(creditsCardKeys(null, 10)).toEqual(hard);
    });

    test('its words are the paywall\'s own, with no free-credit promise', () => {
        const paywall = read('components', 'HardPaywallGate.tsx');
        expect(paywall).toContain("t('credits.hardPaywall.paidBody')");
        expect(paywall).not.toContain('credits.hardPaywall.bodyFree');
        expect(read('app', '(app)', 'first-run.tsx')).toContain('HARD_PAYWALL_STARTER_CREDITS');
        const copy = en['credits.hardPaywall.bodyFree' as keyof typeof en];
        expect(copy).toContain('No free credits');
        expect(copy).not.toContain('{count}');
        expect(en['credits.hardPaywall.paidBody' as keyof typeof en]).toContain('No free credits');
    });

    test('without the hard paywall the card is unchanged', () => {
        expect(creditsCardKeys(10, null)).toEqual({ title: 'welcome.credits.title', body: 'welcome.credits.free', count: 10 });
    });
});

describe('where the welcome shows', () => {
    test('production builds cannot silently lose the accepted first-run experience', () => {
        const eas = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'eas.json'), 'utf8')) as {
            build: Record<string, { extends?: string; env?: Record<string, string> }>;
        };
        expect(eas.build.production.env?.EXPO_PUBLIC_FIRST_RUN_ENABLED).toBe('true');
        expect(eas.build.production.env?.EXPO_PUBLIC_FIRST_RUN_SINCE).toBe('2026-12-06');
        expect(eas.build['production-simulator'].extends).toBe('production');
    });

    test('welcome separates visual Create from Music and Audio', () => {
        const copy = read('lib', 'i18n', 'messages', 'en', 'welcome.ts');
        const explore = read('lib', 'i18n', 'messages', 'en', 'explore.ts');
        const edit = read('lib', 'i18n', 'messages', 'en', 'edit.ts');
        expect(copy).toContain('Create images and video in the Create tab. Songs start in Music, with speech and sound in Audio.');
        expect(copy).not.toContain('Make images, video and audio from a few words.');
        expect(explore).toContain('Images, video, music, speech, sound and instruments.');
        expect(edit).toContain('No sounds yet. Create one in Audio first.');
        expect(edit).not.toContain('Make audio in Create first.');
        const catalogs = ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']
            .map(locale => read('lib', 'i18n', 'messages', 'app', `${locale}.ts`));
        for (const catalog of catalogs) {
            const intro = catalog.match(/"create\.intro": "([^"]+)"/)?.[1] ?? '';
            const help = catalog.match(/"helpGuides\.mobile\.firstGeneration\.model": "([^"]+)"/)?.[1] ?? '';
            const welcome = catalog.match(/"welcome\.hello\.body": "([^"]+)"/)?.[1] ?? '';
            expect(intro).not.toMatch(/audio|audiomodel|音频|音声|오디오|ऑडियो|الصوت|аудио/i);
            expect(help).toMatch(/Music|Musik|Música|Musique|Музык|音乐|音楽|음악|संगीत|الموسيقى/);
            expect(welcome).toMatch(/Audio|Áudio|Аудио|音频|オーディオ|오디오|ऑडियो|الصوت/);
        }
    });

    test('the shared consent and provider controls introduce creation on sign-in', () => {
        const signIn = read('app', 'sign-in.tsx');
        const copy = read('lib', 'i18n', 'messages', 'en', 'signIn.ts');
        expect(signIn).toContain('<ConsentRow agreed={agreed}');
        expect(signIn).toMatch(/<AuthProviderButton\s+provider="apple"/);
        expect(signIn).toMatch(/<AuthProviderButton\s+provider="google"/);
        expect(signIn).toMatch(/<AuthProviderButton[\s\S]{0,240}?provider="email"/);
        expect(signIn).toContain('if (!agreed || busy || running.current || leaving.current) return');
        expect(signIn).toContain('!creating ? (');
        expect(signIn).toContain('styles.promiseRow');
        // The owner's picture of 2026-12-12; loginLook.test.tsx checks the rendered colours.
        for (const tile of ['photo', 'video', 'idea']) expect(signIn).toContain(`loginLook.tiles.${tile}`);
        expect(signIn).not.toContain('vividHue(');
        expect(copy).toContain("'signIn.title': 'Start with something real.'");
        expect(copy).toContain('turn an idea, a photo or a video into your first creation');
        expect(copy).toContain("'signIn.photo': 'Photos that move'");
        expect(copy).toContain("'signIn.video': 'Videos that transform'");
        expect(copy).toContain("'signIn.idea': 'Ideas into scenes'");
    });

    test('email authentication keeps the same visual momentum', () => {
        const email = read('app', 'email.tsx');
        const copy = read('lib', 'i18n', 'messages', 'en', 'email.ts');
        expect(email).toMatch(/<SegmentedControl\s+value=\{mode\}/);
        expect(email).toContain("value: 'signUp'");
        expect(email).toMatch(/<TextField\s+ref=\{emailRef\}[\s\S]{0,160}?label=\{t\('authGate.email'\)\}/);
        expect(email).toMatch(/<TextField\s+ref=\{passwordRef\}/);
        expect(email).toContain("t('email.securityReady')");
        expect(email).toContain('retrySecurityCheck');
        expect(email).toContain('passwordVisible');
        expect(email).toContain('keyboardDismissMode="interactive"');
        expect(email).toContain("signInWithOAuth('google')");
        expect(email).toContain('signInWithApple()');
        expect(email).toContain('nativeAvailable={appleNativeAvailable}');
        expect(copy).toContain("'email.orUseEmail': 'Or continue with email'");
        expect(copy).toContain("'email.signInCta': 'Sign in and start creating'");
        expect(copy).toContain("'email.signUpCta': 'Create account and continue'");
    });

    test('the signed-in layout sends a first-time person to it, and the screen records it was seen', () => {
        expect(read('app', '(app)', '_layout.tsx')).toContain('FirstRunGate');
        const gate = read('components', 'FirstRunGate.tsx');
        expect(gate).toContain('firstRunDestination');
        expect(gate).toContain('retry < 3');
        expect(gate).toContain("state === 'active'");
        expect(gate).toContain('OWNED_FIRST_RUN_ROUTES.has(pathname)');
        expect(gate).toContain('if (isFirstRunPending()) return');
        expect(gate).toContain('if (!alive || !task.current()) return');
        const decision = read('lib', 'firstRunPending.ts');
        expect(decision).toContain("return '/welcome'");
        expect(decision).toContain('appStorage.get(FIRST_RUN_SLOT)');
        const screen = read('app', '(app)', 'welcome.tsx');
        // Seen is recorded when the first-run questions end, not on arrival (quitting during the questions brings them back).
        expect(screen).not.toContain('markWelcomeSeen');
        expect(read('app', '(app)', 'first-run.tsx')).toContain('void markWelcomeSeen()');
        expect(read('lib', 'markWelcomeSeen.ts')).toContain('appStorage.set(FIRST_RUN_SLOT, seen)');
        expect(read('app', '(app)', 'first-run.tsx')).toContain("skipLabel={t('create.firstGoal.skip')}");
    });

    test('welcome leads to the first-run questions, which lead on to the home screen; the four-box Start screen is gone', () => {
        const welcome = read('app', '(app)', 'welcome.tsx');
        expect(welcome).toContain("router.replace('/first-run')");
        expect(read('app', '(app)', 'first-run.tsx')).toContain('router.replace(afterWelcomeHref(hardPaywallEnabled(), CREATOR_PROFILE_ENABLED))');
        expect(read('lib', 'hardPaywall.ts')).toContain("'/first-run'");
        expect(fs.existsSync(path.join(__dirname, '..', 'src', 'app', '(app)', 'start.tsx'))).toBe(false);
    });

    test('the Vibe screen asks no questions: language only, then it completes itself', () => {
        const screen = read('app', '(app)', 'vibe.tsx');
        expect(screen).not.toContain('const STEPS');
        expect(screen).not.toContain('CREATOR_ANSWERS');
        expect(screen).not.toContain('ChoiceCard');
        expect(screen).not.toContain('vibe.intro.title');
        expect(screen).toContain("proceed('skip')");
    });
});

import { ONBOARDING_TOTAL, journeyTotalFor, stepsLeftKey } from '../src/lib/firstRun';

describe('the bar names what is left near the end (goal gradient)', () => {
    test('every step says how many are left, and the recap says it is the last one', () => {
        expect([1, 2, 3, 4].map((n) => stepsLeftKey(n, ONBOARDING_TOTAL))).toEqual(['welcome.toGo.three', 'welcome.toGo.two', 'welcome.toGo.one', 'welcome.toGo.last']);
    });
    test('a journey without the recap still names every step', () => {
        expect([1, 2, 3].map((n) => stepsLeftKey(n, ONBOARDING_TOTAL - 1))).toEqual(['welcome.toGo.two', 'welcome.toGo.one', 'welcome.toGo.last']);
    });
    test('the strings exist in English', () => {
        expect(en['welcome.toGo.three']).toBe('Three to go');
        expect(en['welcome.toGo.one']).toBe('One to go');
        expect(en['welcome.toGo.two']).toBe('Two to go');
        expect(en['welcome.toGo.last']).toBe('Last step');
    });
});

test('every answered goal ends on the recap; the journey is one screen shorter only when the goal is skipped', () => {
    expect(journeyTotalFor(undefined, 0)).toBe(ONBOARDING_TOTAL);
    expect(journeyTotalFor('video', 1)).toBe(ONBOARDING_TOTAL);
    expect(journeyTotalFor('publish', 1)).toBe(ONBOARDING_TOTAL);
    expect(journeyTotalFor('unsure', 1)).toBe(ONBOARDING_TOTAL);
    expect(journeyTotalFor('skipped', 1)).toBe(ONBOARDING_TOTAL - 1);
    expect(journeyTotalFor(undefined, 1)).toBe(ONBOARDING_TOTAL - 1);
});
