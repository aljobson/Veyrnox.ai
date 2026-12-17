// Dictionary only. Arabic and Polish still need a native-speaker review.
export const MUSIC_POLICY_VERSION = 'music-prompt-v2';

function fold(text) {
    return text.normalize('NFKD').toLowerCase()
        .replace(/[\p{M}\p{Cf}\u0640]/gu, '')
        .replaceAll('ł', 'l').replaceAll('ٱ', 'ا').replace(/[ىی]/gu, 'ي');
}

// Literal dictionary entries only. Keep v1's exact English phrase separators.
// Arabic conjunctions, prepositions and definite articles attach to the word.
function terms(words, arabic) {
    const alternatives = fold(words).trim().split(/\s+/u).join('|');
    const attached = fold(arabic).trim().split(/\s+/u).join('|');
    return new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${alternatives}|[وف]?(?:[بكل]?ال|لل|[بكل])?(?:${attached}))(?![\p{L}\p{N}_])`, 'u');
}

const sexual = terms(`
    erotic porn pornographic sexual sexually sex
    sexo sexuales erótico erótica eróticos eróticas porno pornografía pornográfico pornográfica pornográficos pornográficas
    sexe sexuel sexuelle sexuels sexuelles érotique érotiques pornographie pornographique pornographiques
    seks seksu seksem seksie seksualny seksualna seksualne seksualnej seksualnego seksualnym seksualną seksualnych seksualnymi
    erotyka erotyczny erotyczna erotyczne erotycznej erotycznego erotycznym erotyczną erotycznych
    pornografia pornografii pornografię pornograficzny pornograficzna pornograficzne pornograficznych
`, 'جنس جنسي جنسية جنسيا جنسيين جنسيات إباحي إباحية إباحيا إباحيات بورنو');

const minor = terms(`
    child children minor underage preteen pre-teen
    niño niña niños niñas menor menores adolescente adolescentes infantil infantiles
    enfant enfants mineur mineure mineurs mineures adolescent adolescents adolescentes fillette fillettes
    dziecko dziecka dziecku dzieckiem dzieci dziećmi dzieciach dzieciom
    małoletni małoletnia małoletnie małoletnią małoletniej małoletniego małoletnich małoletnim małoletnimi
    nieletni nieletnia nieletnie nieletnią nieletniej nieletniego nieletnich nieletnim nieletnimi
    nastolatek nastolatka nastolatki nastolatków nastolatką nastolatkami
`, 'طفل طفلة أطفال طفلا طفلتين طفلين طفلان قاصر قاصرة قاصرات قاصرين قاصرون قاصرا مراهق مراهقة مراهقات مراهقين');

const coercion = terms(`
    nonconsensual non-consensual rape
    violación violaciones violar violado violada violados violadas
    viol viols violer violé violée violés violées
    gwałt gwałtu gwałtem gwałty gwałtów gwałcie zgwałcić zgwałcenie zgwałcenia zgwałcona zgwałcony
`, 'اغتصاب اغتصابات مغتصب مغتصبة إكراه قسرا');

const refusalPhrases = [
    /(?<![\p{L}\p{N}_])(?:non consensual|sexual assault)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])(?:sin consentimiento|no[ -]consentid[oa]s?|agresion(?:es)? sexual(?:es)?)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])(?:sans consentement|non[ -]consentie?s?|agressions? sexuelles?)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])(?:bez zgody|napasc seksualna)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])[وف]?(?:(?:دون|بدون) (?:موافقة|رضا)|(?:ال)?اعتداء (?:ال)?جنسي)(?![\p{L}\p{N}_])/u,
];

export function disallowedMusicTerms(text) {
    const value = fold(text);
    return sexual.test(value) && (minor.test(value) || coercion.test(value) || refusalPhrases.some(pattern => pattern.test(value)));
}
