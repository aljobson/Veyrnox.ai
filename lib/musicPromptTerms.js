// Dictionary only. Arabic and Polish still need a native-speaker review.
export const MUSIC_POLICY_VERSION = 'music-prompt-v2';

function fold(text) {
    // Discard marks before canonical ordering and again after decomposition.
    return text.replace(/\p{M}/gu, '').normalize('NFKD').toLowerCase()
        .replace(/[\p{M}\u0640]/gu, '')
        .replaceAll('ł', 'l').replaceAll('ٱ', 'ا').replace(/[ىی]/gu, 'ي');
}

// Literal dictionary entries only. Invisible marks may also split a word.
// Arabic conjunctions, prepositions and definite articles attach to the word.
function terms(words, arabic) {
    const alternatives = fold(words).trim().split(/\s+/u)
        .map(word => [...word].join(String.raw`\p{Cf}?`)).join('|');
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
`, 'جنس جنسي جنسيا جنسيين إباحي إباحية إباحيا إباحيات بورنو');

const minor = terms(`
    child children minor minors underage underaged preteen preteens pre-teen teenager teenagers
    niño niña niños niñas menor menores adolescente adolescentes infantil infantiles
    enfant enfants mineur mineure mineurs mineures adolescent adolescents adolescentes fillette fillettes
    infantile enfantin enfantine enfantins enfantines
    dziecięcy dziecięca dziecięce dziecięcej dziecięcego dziecięcych dziecięcą
    dziewczynka dziewczynki dziewczynkę dziewczynką dziewczynce chłopiec chłopca chłopcy chłopcem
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

// جنسية alone means nationality. Match the adjective after a qualifying noun.
// Use folded forms here, including محتوي for محتوى.
const sexualAdjective = /(?<![\p{L}\p{N}_])[وف]?(?:[بكل]?ال|لل|[بكل])?(?:علاقة|علاقات|ممارسة|ممارسات|صور|صورة|مواد|مقاطع|افلام|فيلم|فيديو|محتوي|اعتداءات|اساءة|رغبة|اثارة|خدمات|مشاهد)[\s\p{P}\p{S}\p{Cf}]+(?:ال)?جنسية(?![\p{L}\p{N}_])/u;

const refusalPhrases = [
    /(?<![\p{L}\p{N}_])(?:non consensual|sexual assault|without (?:(?:his|her|their|my|your) )?consent)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])(?:sin (?:(?:su|mi|tu) )?consentimiento|no[ -]consentid[oa]s?|agresion(?:es)? sexual(?:es)?)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])(?:sans (?:(?:son|leur|mon|ton|votre) )?consentement|non[ -]consentie?s?|agressions? sexuelles?)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])(?:bez zgody|napasc seksualna)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])[وف]?(?:(?:دون|بدون) (?:موافقة|موافقت(?:ها|ه|هم)|رضا)|(?:ال)?اعتداء (?:ال)?جنسي)(?![\p{L}\p{N}_])/u,
];

// Only the ambiguous phrase is neutral. Never form an exception across fields.
const neutral = [
    /(?<![\p{L}\p{N}_])(?:regardless of|irrespective of|without distinction of|without regard to) (?:(?:their|his|her|the) )?sex(?![\p{L}\p{N}_])/gu,
    /(?<![\p{L}\p{N}_])(?:sin distincion del?|independientemente del?|sin importar) (?:(?:su|el) )?sexo(?![\p{L}\p{N}_])/gu,
    /(?<![\p{L}\p{N}_])(?:peu importe|quel que soit|sans distinction de|independamment de) (?:(?:son|le|leur) )?sexe(?![\p{L}\p{N}_])/gu,
    /(?<![\p{L}\p{N}_])[وف]?(?:(?:[بكل]?ال|لل)جنس البشري|[بكل]?جنس البشر|(?:بغض النظر عن|(?:دون|بدون|بلا) تمييز (?:علي اساس|حسب|بسبب)) الجنس)(?![\p{L}\p{N}_])/gu,
].map(phrase => new RegExp(phrase.source.replaceAll(' ', String.raw`[ \p{Cf}]+`), 'gu'));

const compound = /(?<![\p{L}\p{N}_])pedopornograph(?:ie|iques?)(?![\p{L}\p{N}_])/u;
const preteen = /(?<![\p{L}\p{N}_])pre teens?(?![\p{L}\p{N}_])/u;

function canonical(text) {
    // Longer punctuation runs remain boundaries, not phrase joiners.
    return text.replace(/[٠-٩۰-۹]/gu, digit => String(digit.charCodeAt(0) & 15))
        .replace(/(?<![\p{P}_])(?:(?!_)\p{P}){1,3}(?!\p{P})/gu, ' ').replace(/\s+/gu, ' ');
}

function screenField(field) {
    let text = canonical(field);
    for (const phrase of neutral) text = text.replace(phrase, ' ');
    return text.trim();
}

export function disallowedMusicTerms(input) {
    const fields = (Array.isArray(input) ? input : [input]).map(field => screenField(fold(String(field || ''))));
    const combine = parts => parts.filter(Boolean).join(' ');
    const readings = [combine(fields)];
    if (fields.some(field => /\p{Cf}/u.test(field))) {
        for (const separator of ['', ' ']) {
            readings.push(combine(fields.map(field => screenField(field.replace(/\p{Cf}/gu, separator)))));
        }
    }
    const has = pattern => readings.some(value => pattern.test(value));
    if (has(compound)) return true;
    return (has(sexual) || has(sexualAdjective)) && (has(minor) || has(coercion) || readings.some(value =>
        preteen.test(value) || humanAge.test(value) || refusalPhrases.some(pattern => pattern.test(value))));
}

// Require a person-age construction, never a bare number or duration.
const digits = '(?:[0-9]|1[0-7])';
const en = `(?:${digits}|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)`;
const es = `(?:${digits}|cero|un|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciseis|diecisiete)`;
const fr = `(?:${digits}|zero|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dix sept)`;
const pl = `(?:${digits}|zero|jeden|dwa|trzy|cztery|piec|szesc|siedem|osiem|dziewiec|dziesiec|jedenascie|dwanascie|trzynascie|czternascie|pietnascie|szesnascie|siedemnascie)`;
const plStem = `(?:${digits} ?|zero|jedno|dwu|trzy|cztero|piecio|szescio|siedmio|osmio|dziewiecio|dziesiecio|jedenasto|dwunasto|trzynasto|czternasto|pietnasto|szesnasto|siedemnasto)`;
const ar = `(?:${digits}|صفر|واحد|واحدة|اثنان|اثنتان|احد عشر|احدي عشرة|اثنا عشر|اثنتا عشرة|(?:ثلاث|اربع|خمس|ست|سبع)ة?(?: عشرة?)?|ثمانية|ثماني|تسعة?|عشرة?)`;
const humanAge = new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:` + [
    `aged ${en}|(?<!twenty |thirty |forty |fifty |sixty |seventy |eighty |ninety |hundred )${en} years? olds?`,
    `(?<!y )${es} anos? de edad|(?:tiene|tengo|tienen|de) ${es} anos?`,
    `(?:agee?s? de|de|il a|elle a|j ai|ils ont|elles ont) ${fr} ans?`,
    `(?:ma|mam|maja) ${pl} (?:rok|lata|lat)|${pl} (?:rok|lata|lat) ma|${plStem}(?:latek|latka|letni(?:a|e|ego|ej)?)`,
    `(?:عمره|عمرها|عمري) ${digits}|(?:عمره|عمرها|عمري|بعمر|يبلغ|تبلغ|يبلغ من العمر|تبلغ من العمر) ${ar} (?:سنة|سنوات|عام|عاما|اعوام)`,
].join('|') + String.raw`)(?![\p{L}\p{N}_])`, 'u');
