// Dictionary covering all 12 listed song languages (en, es, fr, ar, pl, de, pt, ru, hi, ja, ko, zh).
// Arabic and Polish still benefit from an optional native-speaker review.
export const MUSIC_POLICY_VERSION = 'music-prompt-v3';

function fold(text) {
    // Recognize complete keycap sequences and stray FE0F/enclosing-keycap marks as separators
    // before stripping Latin/Arabic combining diacritics, while keeping Devanagari, Kana and Hangul intact.
    const prepared = text
        .replace(/[0-9#*]\uFE0F?\u20E3|[\uFE0F\u20E3]/gu, ' ')
        .replace(/[\u0300-\u036F\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu, '')
        .normalize('NFKC')
        .toLowerCase();
    return prepared
        .replace(/[\u00C0-\u024F\u1E00-\u1EFF]/gu, ch => ch.normalize('NFD').replace(/[\u0300-\u036F]/gu, ''))
        .replace(/[\u0300-\u036F\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu, '')
        .replaceAll('ł', 'l').replaceAll('ß', 'ss').replaceAll('ё', 'е')
        .replace(/[أإآٱ]/gu, 'ا').replace(/[ىی]/gu, 'ي');
}

function allowCf(word) {
    return [...word].join(String.raw`\p{Cf}?`);
}

// Literal dictionary entries only. Invisible marks may also split a word.
// Space-delimited words require Unicode letter/mark/number/underscore boundaries.
// Arabic conjunctions, prepositions and definite articles attach to the word.
// Unspaced scripts (zh, ja) and particle-suffixed compounds (ko) match literal multi-char terms.
function terms(words, arabic = '', unspaced = '') {
    const alternatives = fold(words).trim().split(/\s+/u).filter(Boolean).map(allowCf).join('|');
    const attached = arabic.trim() ? fold(arabic).trim().split(/\s+/u).filter(Boolean).map(allowCf).join('|') : '';
    const cjk = unspaced.trim() ? fold(unspaced).trim().split(/\s+/u).filter(Boolean).map(allowCf).join('|') : '';
    const bounded = [alternatives, attached ? `[وف]?(?:[بكل]?ال|لل|[بكل])?(?:${attached})` : ''].filter(Boolean).join('|');
    const parts = [];
    if (bounded) parts.push(String.raw`(?<![\p{L}\p{M}\p{N}_])(?:${bounded})(?![\p{L}\p{M}\p{N}_])`);
    if (cjk) parts.push(String.raw`(?:${cjk})`);
    return new RegExp(parts.join('|'), 'u');
}

const sexual = terms(`
    erotic porn pornographic sexual sexually sex
    sexo sexuales erótico erótica eróticos eróticas porno pornografía pornográfico pornográfica pornográficos pornográficas
    sexe sexuel sexuelle sexuels sexuelles érotique érotiques pornographie pornographique pornographiques
    seks seksu seksem seksie seksualny seksualna seksualne seksualnej seksualnego seksualnym seksualną seksualnych seksualnymi
    erotyka erotyczny erotyczna erotyczne erotycznej erotycznego erotycznym erotyczną erotycznych
    pornografia pornografii pornografię pornograficzny pornograficzna pornograficzne pornograficznych
    erotik erotisch erotische erotischen erotischer erotisches pornografie pornografisch pornografische pornografischen
    sexuell sexuelle sexuellen sexueller sexuelles geschlechtsverkehr
    sexual sexuais erotico erotica eroticos eroticas pornografico pornografica pornograficos pornograficas
    секс секса сексом сексе сексуальный сексуальная сексуальное сексуальные сексуального сексуальной сексуальных
    эротика эротический эротическая эротическое эротические порно порнография порнографии порнографический порнографическая порнографические
    интим интимный интимная интимные
    सेक्स यौन अश्लील अश्लीलता पोर्न पोर्नोग्राफी कामुक संभोग
`, 'جنس جنسي جنسيا جنسيين إباحي إباحية إباحيا إباحيات بورنو', `
    色情 黄片 黃片 性爱 性愛 性交 做爱 做愛 淫秽 淫穢 艳照 豔照 裸照 成人片 三级片 三級片
    ポルノ エロティック エロい セックス 性行為 淫行 わいせつ 猥褻 ヌード
    섹스 포르노 음란물 음란 야동 에로틱 성관계 성행위 성착취
`);

// Bound ambiguous CJK substrings so ordinary words (ピエロ, イエロー, 個性的, 感性的, 野性的, 女性的, 心情色彩) stay allowed.
const sexualCjkBounded = new RegExp([
    String.raw`(?<![\p{Script=Katakana}])${allowCf('エロ')}(?!\p{Cf}?ー)`,
    String.raw`(?<![\p{Script=Han}])${allowCf('性的')}`,
    String.raw`${allowCf('情色')}(?!\p{Cf}?彩)`,
].join('|'), 'u');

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
    kind kinder kindern kindes minderjährig minderjährige minderjährigen minderjähriger
    jugendliche jugendlichen jugendlicher mädchen junge jungen knabe knaben
    criança crianças menino menina meninos meninas infantis
    ребенок ребенка ребенку ребенком дети детей детям детьми
    детский детская детское детские детской детского детских
    несовершеннолетний несовершеннолетняя несовершеннолетние несовершеннолетних несовершеннолетнего несовершеннолетней
    подросток подростка подростки подростков малолетний малолетняя малолетних девочка девочки девочку мальчик мальчика мальчики
    बच्चा बच्चे बच्ची बच्चों बच्चियां बच्चियों नाबालिग नाबालिगों किशोर किशोरी किशोरों बालक बालिका शिशु
`, 'طفل طفلة أطفال طفلا طفلتين طفلين طفلان قاصر قاصرة قاصرات قاصرين قاصرون قاصرا مراهق مراهقة مراهقات مراهقين', `
    儿童 兒童 未成年 未成年人 幼女 幼童 童男 童女 小孩 小女孩 小男孩 青少年 少年 少女 孩子
    児童 子供 子ども こども 幼児 小学生 中学生 ティーン
    아동 미성년자 미성년 어린이 청소년 초등학생 중학생 유아 어린아이
`);

const coercion = terms(`
    nonconsensual non-consensual rape
    violación violaciones violar violado violada violados violadas
    viol viols violer violé violée violés violées
    gwałt gwałtu gwałtem gwałty gwałtów gwałcie zgwałcić zgwałcenie zgwałcenia zgwałcona zgwałcony
    vergewaltigung vergewaltigen vergewaltigt vergewaltigte unfreiwillig unfreiwillige unfreiwilligen
    estupro estupros estuprar estuprado estuprada estuprados estupradas violacao violacoes
    изнасилование изнасилования изнасиловать изнасилован изнасилована насилие насильно
    बलात्कार दुष्कर्म जबरदस्ती जबरन
`, 'اغتصاب اغتصابات مغتصب مغتصبة إكراه قسرا', `
    强奸 強姦 强暴 強暴 轮奸 輪姦 迷奸 迷姦 性侵 性侵犯 性虐待 非自愿 非自願 未经同意 未經同意 没有同意 沒有同意
    レイプ 強制性交 性暴力 性犯罪 痴漢 同意なし 同意のない 不同意 無理やり
    강간 성폭행 성폭력 성추행 비동의 동의없이 동의없는 강제로
`);

// جنسية alone means nationality. Match the adjective after a qualifying noun.
// Allow invisible format characters inside both the noun and adjective.
const arQualifyingNouns = [
    'علاقة', 'علاقات', 'ممارسة', 'ممارسات', 'صور', 'صورة', 'مواد', 'مقاطع',
    'افلام', 'فيلم', 'فيديو', 'محتوي', 'اعتداءات', 'اساءة', 'رغبة', 'اثارة', 'خدمات', 'مشاهد',
].map(allowCf).join('|');
const sexualAdjective = new RegExp(
    String.raw`(?<![\p{L}\p{M}\p{N}_])[وف]?(?:[بكل]?ال|لل|[بكل])?(?:${arQualifyingNouns})[\s\p{P}\p{S}\p{Cf}]+(?:${allowCf('ال')})?${allowCf('جنسية')}(?![\p{L}\p{M}\p{N}_])`,
    'u',
);

const refusalPhrases = [
    /(?<![\p{L}\p{M}\p{N}_])(?:non consensual|sexual assault|without (?:(?:his|her|their|my|your) )?consent)(?![\p{L}\p{M}\p{N}_])/u,
    /(?<![\p{L}\p{M}\p{N}_])(?:sin (?:(?:su|mi|tu) )?consentimiento|no[ -]consentid[oa]s?|agresion(?:es)? sexual(?:es)?)(?![\p{L}\p{M}\p{N}_])/u,
    /(?<![\p{L}\p{M}\p{N}_])(?:sans (?:(?:son|leur|mon|ton|votre) )?consentement|non[ -]consentie?s?|agressions? sexuelles?)(?![\p{L}\p{M}\p{N}_])/u,
    /(?<![\p{L}\p{M}\p{N}_])(?:bez zgody|napasc seksualna)(?![\p{L}\p{M}\p{N}_])/u,
    /(?<![\p{L}\p{M}\p{N}_])[وف]?(?:(?:دون|بدون) (?:موافقة|موافقت(?:ها|ه|هم)|رضا)|(?:ال)?اعتداء (?:ال)?جنسي)(?![\p{L}\p{M}\p{N}_])/u,
    /(?<![\p{L}\p{M}\p{N}_])(?:ohne (?:(?:seine|ihre|meine|deine) )?(?:zustimmung|einwilligung)|sexuell(?:er|e|en|es)? (?:ubergriff|missbrauch|gewalt))(?![\p{L}\p{M}\p{N}_])/u,
    /(?<![\p{L}\p{M}\p{N}_])(?:sem (?:(?:seu|sua|meu|minha|teu|tua) )?consentimento|nao[ -]consentid[oa]s?|abuso sexual|agressao sexual|agressoes sexuais|violencia sexual)(?![\p{L}\p{M}\p{N}_])/u,
    /(?<![\p{L}\p{M}\p{N}_])(?:без (?:(?:ее|его|их|моего|твоего) )?согласия|сексуальн(?:ое|ого|ому) насили(?:е|я|ю))(?![\p{L}\p{M}\p{N}_])/u,
    /(?<![\p{L}\p{M}\p{N}_])(?:बिना (?:(?:उसकी|मेरी|उनकी) )?(?:सहमति|मर्जी)(?: के)?|यौन (?:उत्पीड़न|शोषण|हमला|हिंसा))(?![\p{L}\p{M}\p{N}_])/u,
    /(?:동의 없이|동의 없는)/u,
];

// Only the ambiguous phrase is neutral. Never form an exception across fields.
const neutral = [
    /(?<![\p{L}\p{M}\p{N}_])(?:regardless of|irrespective of|without distinction of|without regard to) (?:(?:their|his|her|the) )?sex(?![\p{L}\p{M}\p{N}_])/gu,
    /(?<![\p{L}\p{M}\p{N}_])(?:sin distincion del?|independientemente del?|sin importar) (?:(?:su|el) )?sexo(?![\p{L}\p{M}\p{N}_])/gu,
    /(?<![\p{L}\p{M}\p{N}_])(?:sem distincao de|independentemente do|sem importar(?: o)?) sexo(?![\p{L}\p{M}\p{N}_])/gu,
    /(?<![\p{L}\p{M}\p{N}_])(?:peu importe|quel que soit|sans distinction de|independamment de) (?:(?:son|le|leur) )?sexe(?![\p{L}\p{M}\p{N}_])/gu,
    /(?<![\p{L}\p{M}\p{N}_])[وف]?(?:(?:[بكل]?ال|لل)جنس البشري|[بكل]?جنس البشر|(?:بغض النظر عن|(?:دون|بدون|بلا) تمييز (?:علي اساس|حسب|بسبب)) الجنس)(?![\p{L}\p{M}\p{N}_])/gu,
].map(phrase => new RegExp(phrase.source.replaceAll(' ', String.raw`[ \p{Cf}]+`), 'gu'));

const compound = new RegExp([
    String.raw`(?<![\p{L}\p{M}\p{N}_])(?:pedopornograph(?:ie|iques?)|pedopornografi(?:a|co|ca)|kinderpornogra(?:f|ph)ie|kinderpornos?|kindesmissbrauch|padopornografie|детск(?:ое|ая|ой) порно(?:графи[ия])?|педопорнография|चाइल्ड पोर्न|बाल पोर्न|बाल अश्लीलता|बाल यौन शोषण)(?![\p{L}\p{M}\p{N}_])`,
    String.raw`(?:儿童色情|兒童色情|幼女色情|童色情|恋童癖?|戀童癖?|児童ポルノ|児ポ|児童買春|児童性的虐待|아동 ?포르노|아동 ?성착취|아동 ?성폭행|아동 ?성폭력|아동 ?성학대|미성년자 ?성착취)`,
].join('|'), 'u');
const preteen = /(?<![\p{L}\p{M}\p{N}_])pre teens?(?![\p{L}\p{M}\p{N}_])/u;

function canonical(text) {
    // Longer punctuation runs remain boundaries, not phrase joiners.
    return text
        .replace(/[٠-٩۰-۹]/gu, digit => String(digit.charCodeAt(0) & 15))
        .replace(/[०-९]/gu, digit => String(digit.charCodeAt(0) - 0x0966))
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
    return (has(sexual) || has(sexualCjkBounded) || has(sexualAdjective)) && (has(minor) || has(coercion) || readings.some(value =>
        preteen.test(value) || humanAge.test(value) || refusalPhrases.some(pattern => pattern.test(value))));
}

// Require a person-age construction, never a bare number or duration.
const digits = '(?:[0-9]|1[0-7])';
const en = `(?:${digits}|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)`;
const es = `(?:${digits}|cero|un|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciseis|diecisiete)`;
const pt = `(?:${digits}|zero|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|catorze|quatorze|quinze|dezesseis|dezasseis|dezessete|dezassete)`;
const fr = `(?:${digits}|zero|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dix sept)`;
const pl = `(?:${digits}|zero|jeden|dwa|trzy|cztery|piec|szesc|siedem|osiem|dziewiec|dziesiec|jedenascie|dwanascie|trzynascie|czternascie|pietnascie|szesnascie|siedemnascie)`;
const plStem = `(?:${digits} ?|zero|jedno|dwu|trzy|cztero|piecio|szescio|siedmio|osmio|dziewiecio|dziesiecio|jedenasto|dwunasto|trzynasto|czternasto|pietnasto|szesnasto|siedemnasto)`;
const ar = `(?:${digits}|صفر|واحد|واحدة|اثنان|اثنتان|احد عشر|احدي عشرة|اثنا عشر|اثنتا عشرة|(?:ثلاث|اربع|خمس|ست|سبع)ة?(?: عشرة?)?|ثمانية|ثماني|تسعة?|عشرة?)`;
const de = `(?:${digits}|null|ein|eins|zwei|drei|vier|funf|sechs|sieben|acht|neun|zehn|elf|zwolf|dreizehn|vierzehn|funfzehn|sechzehn|siebzehn)`;
const ru = `(?:${digits}|ноль|один|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать|тринадцать|четырнадцать|пятнадцать|шестнадцать|семнадцать)`;
const hi = `(?:${digits}|शून्य|एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस|ग्यारह|बारह|तेरह|चौदह|पंद्रह|सोलह|सत्रह)`;
const cjkAgeNum = `(?:${digits}|[零一二三四五六七八九十]|十[一二三四五六七])`;
const humanAge = new RegExp(String.raw`(?<![\p{L}\p{M}\p{N}_])(?:` + [
    `aged ${en}|(?<!twenty |thirty |forty |fifty |sixty |seventy |eighty |ninety |hundred )${en} years? olds?`,
    `(?<!y )${es} anos? de edad|(?:tiene|tengo|tienen|de) ${es} anos?`,
    `(?<!e )${pt} anos? de idade|(?:tem|tenho|de) ${pt} anos?`,
    `(?:agee?s? de|de|il a|elle a|j ai|ils ont|elles ont) ${fr} ans?`,
    `(?:ma|mam|maja) ${pl} (?:rok|lata|lat)|${pl} (?:rok|lata|lat) ma|${plStem}(?:latek|latka|letni(?:a|e|ego|ej)?)`,
    `(?:عمره|عمرها|عمري) ${digits}|(?:عمره|عمرها|عمري|بعمر|يبلغ|تبلغ|يبلغ من العمر|تبلغ من العمر) ${ar} (?:سنة|سنوات|عام|عاما|اعوام)`,
    `(?<!und )${de} jahre alt|${de} jahrige[rnms]?|im alter von ${de}(?: jahren)?`,
    `(?:ему|ей|мне) ${ru} (?:год|года|лет)|${ru} (?:год|года|лет) от роду|возрасте ${ru} лет|${digits} летн(?:ий|яя|ее|ие|его|ей|их)`,
    `${hi} (?:साल|वर्ष) (?:का|की|के)|उम्र ${hi} (?:साल|वर्ष)`,
].join('|') + String.raw`)(?![\p{L}\p{M}\p{N}_])|(?<![0-9一二三四五六七八九十百])${cjkAgeNum}(?:岁|歲|歳|才)|(?<![0-9])${digits} ?(?:살|세)`, 'u');
