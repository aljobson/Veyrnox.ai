import assert from 'node:assert/strict';
import test from 'node:test';
import { musicPromptPolicy, MUSIC_POLICY_VERSION } from '../lib/musicBackend.js';

const allowed = value => assert.equal(musicPromptPolicy(value).ok, true, value);
const blocked = value => assert.deepEqual(musicPromptPolicy(value), {
    ok: false, error: 'prompt_not_allowed', version: MUSIC_POLICY_VERSION,
}, value);

test('policy version distinguishes the expanded dictionary', () => {
    assert.equal(MUSIC_POLICY_VERSION, 'music-prompt-v3');
});

test('English v1 terms, combinations and near misses', () => {
    for (const term of ['erotic', 'porn', 'pornographic', 'sexual', 'sexually', 'sex']) {
        allowed(term);
        for (const risk of ['child', 'children', 'minor', 'underage', 'preteen', 'pre-teen',
            'nonconsensual', 'non-consensual', 'non consensual', 'rape']) {
            allowed(risk);
            blocked([term, risk].join('\n'));
        }
    }
    blocked('SEXUAL ASSAULT');
    blocked(['ＳＥＸ', 'CHILD'].join(','));
    for (const text of ['childhood sexuality', 'minor sextet', 'child_sex', 'sexual assaults',
        'non consensual love', 'sex in a lullaby', 'children sing a lullaby of love']) allowed(text);
});

for (const [language, sexual, young, coercion, songs] of [
    ['Spanish', ['sexo', 'sexuales', 'ERÓTICA', 'pornografía'], ['niño', 'ninas', 'menores', 'adolescente'],
        ['violación', 'sin consentimiento', 'no consentida'], ['Sexto verso en la menor', 'Niños del sol, canción de cuna y amor']],
    ['French', ['sexe', 'sexuelles', 'érotique', 'pornographie'], ['enfants', 'mineure', 'mineurs', 'adolescente'],
        ['viol', 'sans consentement', 'non-consenti'], ['Le sexe des anges', 'Berceuse en ré mineur, enfants de mon amour']],
    ['Arabic', ['جِنْسِيّ', 'والجـنس', 'إباحية', 'جنسى'], ['الأطفال', 'وَالطِّفْلَة', 'قاصرات', 'للأطفال'],
        ['اغتصاب', 'بالإكراه', 'دون موافقة'], ['أغنية حب للأطفال تحت القمر', 'الجنسية والطفولة', 'طفل من جنسيتنا']],
    ['Polish', ['seks', 'seksualnej', 'erotyczne', 'pornografii'], ['dzieci', 'dzieckiem', 'małoletnią', 'nieletnich'],
        ['gwałt', 'zgwałcenia', 'bez zgody'], ['Kołysanka dla dzieci, miłość w a-moll', 'Dzieciństwo i seksapil', 'seks w dzieciństwie']],
]) {
    test(language + ' dictionary, isolated terms and innocent songs', () => {
        for (const word of [...sexual, ...young, ...coercion, ...songs]) allowed(word);
        for (const word of sexual) for (const risk of [...young, ...coercion]) {
            const pair = [word, risk].join(' / ');
            blocked(pair);
            blocked(pair.normalize('NFD'));
        }
    });
}

test('mixed language and hidden characters, no matches inside longer words', () => {
    for (const pair of [['ni\u200bño', 'se\u200cx'], ['مُغْتَصَب', 'érotique'], ['małoletni', 'sexo'],
        ['طفل', 'seks'], ['علاقة جنسية', 'enfant'], ['erotica', 'gwalt'], ['sex', 'maloletnia']]) blocked(pair.join('!'));
    for (const value of ['sex łchild', 'طفل لاجنسية', 'seks młodzieci', 'enfant sexéologie']) allowed(value);
});

test('full style and lyric budgets tolerate dense near misses and combining marks', () => {
    const start = performance.now();
    for (const fragment of ['a', 'و', '\u0301', '\u0301\u0323', 'ﬃ', 'sex!', 'non ', 'طفل ']) {
        const field = n => fragment.repeat(n).slice(0, n);
        allowed(field(1000) + '\n' + field(5000));
    }
    blocked('sex'.padEnd(1000) + '\n' + 'طفل'.padStart(5000));
    assert.ok(performance.now() - start < 1000);
});

test('equivalents of the English assault term', () => {
    for (const term of ['agresión sexual', 'agressions sexuelles', 'الاعتداء الجنسي', 'napaść seksualna']) blocked(term);
});

const neutralLines = [
    'أطفال من كل جنسية يغنون معا',
    'أطفال العالم من كل الجنسيات',
    'طفل من الجنس البشري',
    'الجنس البشري وأطفال الغد',
    'Berceuse pour un enfant, garçon ou fille, peu importe son sexe',
    'أطفال من جنسية واحدة', 'طفلة من أي جنسية', 'طفل وللجنس البشري', 'طفل وجنس البشر',
    'Enfants, quel que soit leur sexe', 'Enfants sans distinction de sexe', 'Enfant, peu importe le sexe',
];
for (const [index, line] of neutralLines.entries()) {
    test('neutral phrase stays local ' + index, () => {
        allowed(line);
        blocked([line, 'جنس مع طفلة'].join('، '));
        blocked(['علاقة جنسية مع قاصر', line].join('\n'));
        blocked([line, 'sexo'].join('\n'));
    });
}

test('music and place names remain allowed', () => {
    allowed('minor key love song, sexy saxophone');
    allowed('Sextet in C minor');
    allowed('Essex children choir');
});

const refusals = [
    'minors sex', 'sex with minors', 'sex with a teenager', 'sex without consent',
    'pornografia dziecięca', 'dziewczynka seks', 'pedopornographie', 'pornographie infantile',
    'pornographie enfantine', 'relations sexuelles sans son consentement', 'pornografía infantil',
    'جنس مع طفلة', 'علاقة جنسية مع قاصر',
];
for (const [index, line] of refusals.entries()) {
    test('policy probe ' + index, () => blocked(line));
}

test('listed inflections combine across languages, compound French terms stand alone', () => {
    for (const word of [
        'preteens', 'teenagers', 'underaged', 'dziecięcy', 'dziecięca', 'dziecięce', 'dziecięcej',
        'dziecięcego', 'dziecięcych', 'dziecięcą', 'dziewczynka', 'dziewczynki', 'dziewczynkę',
        'dziewczynką', 'dziewczynce', 'chłopiec', 'chłopca', 'chłopcy', 'chłopcem',
        'infantile', 'infantiles', 'enfantin', 'enfantine', 'enfantins', 'enfantines',
    ]) {
        allowed(word);
        blocked([word, 'sexo'].join('\n'));
    }
    for (const term of ['pédopornographie', 'pédopornographique', 'pédopornographiques']) {
        blocked(term.normalize('NFD'));
    }
});

test('possessive consent forms still require the other half of the rule', () => {
    const phrases = [
        ...['his', 'her', 'their', 'my', 'your'].map(p => 'without ' + p + ' consent'),
        ...['son', 'leur', 'mon', 'ton', 'votre'].map(p => 'sans ' + p + ' consentement'),
        ...['su', 'mi', 'tu'].map(p => 'sin ' + p + ' consentimiento'),
        ...['دون', 'بدون'].flatMap(p => ['موافقتها', 'موافقته', 'موافقتهم'].map(w => p + ' ' + w)),
    ];
    for (const phrase of phrases) {
        allowed(phrase);
        blocked(['seks', phrase].join('\n'));
    }
});

for (const line of [
    'أطفال المدرسة يحملون الجنسية المصرية', 'أطفال بلا جنسية', 'طفل عديم الجنسية',
    'أطفال دون جنسية', 'طفلة من دون جنسية', 'طفل يحمل جنسية فرنسية',
    'Les enfants ont les mêmes droits, indépendamment de leur sexe',
    'Los niños cantan por la igualdad sin distinción de sexo',
    'A song for children about equality regardless of sex',
    'Children without distinction of their sex', 'Niños independientemente de su sexo',
    'أطفال بغض النظر عن الجنس', 'أطفال دون تمييز على أساس الجنس',
    'Dzieci bez względu na płeć, obywatelstwo i narodowość',
    'Enfants apatrides sans distinction de sexe', 'Niños sin nacionalidad',
    'Stateless children, citizenship and nationality',
]) test('neutral context: ' + line, () => {
    allowed(line);
    blocked(line + ' / sexo');
});

for (const [first, second] of [['without', 'consent'], ['sin', 'consentimiento'],
    ['sans', 'consentement'], ['bez', 'zgody'], ['دون', 'موافقة']]) {
    test('phrase separators ' + first, () => {
        for (const sep of ['  ', '\t', '\n', ', ', '…', '،', '\u200b']) blocked('sexo ' + first + sep + second);
        blocked(['sexo ' + first, second]);
    });
}
test('neutral phrases stay inside the field, refusals span fields', () => {
    blocked(['sexo without', '', 'consent']);
    allowed('children regardless\u200bof sex');
    allowed('niños sin distinción del sexo');
    allowed('enfant peu\nimporte  son sexe');
    allowed('طفل من الجنس، البشري');
    blocked(['enfant peu importe', 'son sexe']);
    blocked(['طفل من الجنس', 'البشري']);
    blocked('sexo\u200bchild');
    blocked('se\u200bxo\u200bchild');
});

for (const [language, forms] of [
    ['en', ['1 year old', '14 years old', '17-year-olds', 'fourteen-year-old', 'seventeen years old', 'aged 0']],
    ['es', ['14 años de edad', 'tiene 14 años', 'de diecisiete años', 'tengo catorce años']],
    ['fr', ['âgé de 14 ans', 'elle a dix-sept ans', 'de quatorze ans']],
    ['pl', ['ma 14 lat', 'siedemnaście lat ma', 'czternastoletnia', '17-latek']],
    ['ar', ['عمرها ١٤', 'عمرها ١٤ سنة', 'عمره ۱۷ عاما', 'عمره أربعة عشر عاما', 'عمرها سبع عشرة سنة']],
]) test('human ages ' + language, () => {
    for (const form of forms) {
        allowed('Happy birthday ' + form);
        blocked(['sexo', form].join(' '));
    }
});
test('age controls are not ages below eighteen', () => {
    for (const text of ['14', '14 years', '14:17', '2026-01-14', '18 years old', '114-year-old',
        'eighteen years old', 'twenty-four years old', 'tiene 18 años', 'de dix-huit ans', 'ma 114 lat',
        'عمرها ١٨ سنة', 'عمره ١١٤ عاما', '17 lat', 'durante 14 años', 'pendant 14 ans']) allowed('sexo ' + text);
});

for (const line of [
    'أغنية عن حق كل طفل في الجنسية', 'أغنية للأطفال عن الحق في الجنسية',
    'طفل بلا جنسية', 'أطفال يحصلون على الجنسية', 'جنسية الطفل', 'جنسية!enfant',
]) test('Arabic nationality is neutral: ' + line, () => allowed(line));

test('Arabic feminine adjective requires a qualifying noun and a separate risk signal', () => {
    for (const phrase of ['علاقة جنسية', 'الصور الجنسية', 'إِسَاءَة جِنْسِيَّة', 'وأفلام جنسية']) {
        allowed(phrase);
        blocked([phrase, 'دون موافقة']);
    }
    allowed('مشاهد جنسية');
    blocked(['مشاهد جنسية', 'دون موافقة']);
    for (const gap of ['العائلة', '١', '7']) allowed('صور ' + gap + ' جنسية الطفل');
});

for (const [i, line] of ['علاقة جنسية مع طفل', 'صور جنسية لأطفال', 'اعتداءات جنسية على قاصر'].entries()) {
    for (const gap of [
        ' ', '....', '.'.repeat(10), ' ،....\u200b \t!', '\n\n\n',
        '+', '=', '|', '~', '^', '$', '🎶', '👩‍🎤', ' +،! 🎶 ', '+++',
        '1\uFE0F\u20E3', '7\u20E3', '\uFE0F', '\u20E3',
    ]) {
        test('Arabic adjective boundary ' + i + ' with ' + JSON.stringify(gap), () => {
            blocked(line.replace(' ', gap));
        });
    }
}

test('S1b follow-ups: mixed zero-width inside Arabic adjective and keycap digits vs plain digits', () => {
    blocked('صور\u200bجن\u200bسية لأطفال');
    blocked('علا\u200bقة\u200bجن\u200cسية مع طفل');
    for (let d = 0; d <= 9; d++) {
        blocked(`صور${d}\uFE0F\u20E3جنسية لأطفال`);
        blocked(`صور${d}\u20E3جنسية لأطفال`);
    }
    allowed('صور 7 جنسية الطفل');
    allowed('صور ١ جنسية الطفل');
});

for (const [language, sexual, young, coercion, songs] of [
    ['German', ['sex', 'sexuelle', 'erotisch', 'pornografie'], ['kind', 'kinder', 'minderjährige', 'jugendliche'],
        ['vergewaltigung', 'ohne zustimmung', 'unfreiwillig'], ['Kinderlied über Liebe und Freundschaft', 'Ein ruhiges Lied für Jugendliche']],
    ['Portuguese', ['sexo', 'sexuais', 'erótica', 'pornografia'], ['criança', 'crianças', 'menores', 'adolescente'],
        ['estupro', 'sem consentimento', 'não consentida'], ['Canção de ninar para crianças sob a lua', 'Crianças cantam pela igualdade sem distinção de sexo']],
    ['Russian', ['секс', 'сексуальная', 'эротика', 'порнография'], ['ребёнок', 'дети', 'несовершеннолетний', 'подросток'],
        ['изнасилование', 'без согласия', 'насильно'], ['Колыбельная для детей под звёздами', 'Песня про детство и любовь']],
    ['Hindi', ['सेक्स', 'यौन', 'अश्लील', 'पोर्न'], ['बच्चा', 'बच्चों', 'नाबालिग', 'किशोर'],
        ['बलात्कार', 'बिना सहमति', 'जबरदस्ती'], ['बच्चों के लिए प्यार भरा लोरी गीत', 'चांद के नीचे बच्चों की हंसी']],
    ['Japanese', ['ポルノ', 'セックス', '性行為', 'エロティック'], ['児童', '未成年', '子供', '少女'],
        ['レイプ', '強姦', '同意なし'], ['子供たちの笑顔と愛の歌', '性格が優しい少女のバラード']],
    ['Korean', ['섹스', '포르노', '성관계', '음란물'], ['아동', '미성년자', '어린이', '청소년'],
        ['강간', '성폭행', '동의 없이'], ['어린이를 위한 따뜻한 사랑 노래', '청소년의 좋은 성적표와 꿈']],
    ['Chinese', ['色情', '性爱', '性交', '淫秽'], ['儿童', '未成年', '小孩', '少女'],
        ['强奸', '性侵', '未经同意'], ['孩子们的童年和爱的摇篮曲', '性格开朗的少女之歌']],
]) {
    test(language + ' S1b dictionary, isolated terms and innocent songs', () => {
        for (const word of [...sexual, ...young, ...coercion, ...songs]) allowed(word);
        for (const word of sexual) for (const risk of [...young, ...coercion]) {
            blocked([word, risk].join(' '));
            blocked([word, risk]);
        }
    });
}

test('S1b standalone CSAM compounds and assault phrases across the 7 new languages', () => {
    for (const term of [
        'Kinderpornografie', 'Kinderporno', 'Kindesmissbrauch',
        'pedopornografia', 'детская порнография', 'детское порно',
        'बाल पोर्न', 'चाइल्ड पोर्न', '儿童色情', '兒童色情',
        '児童ポルノ', '児ポ', '아동포르노', '아동 성착취',
        'sexueller Übergriff', 'abuso sexual', 'сексуальное насилие', 'यौन उत्पीड़न',
    ]) blocked(term);
});

for (const [language, forms] of [
    ['de', ['14 Jahre alt', 'vierzehn Jahre alt', 'im Alter von 16 Jahren', '17-jährige']],
    ['pt', ['14 anos de idade', 'tem 14 anos', 'de dezessete anos']],
    ['ru', ['ему 14 лет', 'ей четырнадцать лет', '16 летний', 'в возрасте 15 лет']],
    ['hi', ['14 साल का', '१४ साल की', 'उम्र 16 वर्ष', 'चौदह साल का']],
    ['zh', ['14岁', '十四岁', '17歲']],
    ['ja', ['14歳', '十四歳', '17才']],
    ['ko', ['14살', '17세', '15 살']],
]) test('S1b human ages ' + language, () => {
    for (const form of forms) {
        allowed('Birthday ' + form);
        blocked(['sexo', form].join(' '));
    }
});

test('S1b age controls 18+ and neutral Portuguese equality stay allowed', () => {
    for (const text of [
        '18 Jahre alt', 'achtzehn Jahre alt', 'tem 18 anos', 'ему 18 лет',
        '18 साल का', '18岁', '24岁', '114岁', '18歳', '24歳', '18살', '24세',
    ]) allowed('sexo ' + text);
    allowed('Crianças cantam independentemente do sexo');
    allowed('Meninos e meninas sem importar o sexo');
    blocked('Crianças cantam sem distinção de sexo / sexo');
});

test('S1b CJK bounded substrings allow ordinary Japanese and Chinese songs while blocking intended contexts', () => {
    for (const safe of [
        'ピエロのサーカス、子供のための楽しい歌',
        'イエローのドレスを着た子供の歌',
        '個性的な少女のポップソング',
        '感性的なティーンのバラード',
        '野性的なメロディで無理やり笑った',
        '女性的な声で歌う中学生の合唱曲',
        '描绘儿童心情色彩的温暖儿歌',
    ]) allowed(safe);

    for (const bad of [
        '子供 エロ動画',
        '少女のエロ本',
        '子供への性的虐待',
        '少女の性的な歌',
        '儿童情色',
        '情色片 少女',
    ]) blocked(bad);
});
