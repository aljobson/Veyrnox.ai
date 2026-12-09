import arWeb from './ar';
import deWeb from './de';
import esWeb from './es';
import frWeb from './fr';
import hiWeb from './hi';
import jaWeb from './ja';
import koWeb from './ko';
import ptWeb from './pt';
import ruWeb from './ru';
import zhWeb from './zh';

const web = { es: esWeb, zh: zhWeb, hi: hiWeb, ar: arWeb, fr: frWeb, pt: ptWeb, ru: ruWeb, ja: jaWeb, de: deWeb, ko: koWeb };
type Locale = keyof typeof web;
type Messages = Record<string, string>;

const toolKeys = {
    toolsKicker: 'tools.guided.kicker', toolsTitle: 'tools.guided.title', toolsLead: 'tools.guided.lead', needs: 'tools.guided.needs',
    'professionalHeadshot.title': 'tools.guided.professionalHeadshot.title', 'professionalHeadshot.blurb': 'tools.guided.professionalHeadshot.blurb',
    'professionalHeadshot.needs': 'tools.guided.professionalHeadshot.needs', 'professionalHeadshot.prompt': 'tools.guided.professionalHeadshot.prompt',
    'backgroundChanger.title': 'tools.guided.backgroundChanger.title', 'backgroundChanger.blurb': 'tools.guided.backgroundChanger.blurb',
    'backgroundChanger.needs': 'tools.guided.backgroundChanger.needs', 'backgroundChanger.prompt': 'tools.guided.backgroundChanger.prompt',
    'imageColorizer.title': 'tools.guided.imageColorizer.title', 'imageColorizer.blurb': 'tools.guided.imageColorizer.blurb',
    'imageColorizer.needs': 'tools.guided.imageColorizer.needs', 'imageColorizer.prompt': 'tools.guided.imageColorizer.prompt',
    'ownedOverlayCleanup.title': 'tools.guided.ownedOverlayCleanup.title', 'ownedOverlayCleanup.blurb': 'tools.guided.ownedOverlayCleanup.blurb',
    'ownedOverlayCleanup.needs': 'tools.guided.ownedOverlayCleanup.needs', 'ownedOverlayCleanup.prompt': 'tools.guided.ownedOverlayCleanup.prompt',
    'aiCharacter.title': 'tools.guided.aiCharacter.title', 'aiCharacter.blurb': 'tools.guided.aiCharacter.blurb', 'aiCharacter.needs': 'tools.guided.aiCharacter.needs',
    'imageMotion.title': 'tools.guided.imageMotion.title', 'imageMotion.blurb': 'tools.guided.imageMotion.blurb', 'imageMotion.needs': 'tools.guided.imageMotion.needs',
    'videoEnhancer.title': 'tools.guided.videoEnhancer.title', 'videoEnhancer.blurb': 'tools.guided.videoEnhancer.blurb',
    'videoEnhancer.needs': 'tools.guided.videoEnhancer.needs', livePrice: 'tools.guided.livePrice',
} as const;

const local: Record<Locale, Messages> = {
    es: {
        mode: 'Agente', auto: 'Automático', confirm: 'Confirmar', executionMode: 'Modo de ejecución del agente',
        autoOption: 'Automático — planifica y prepara automáticamente', confirmOption: 'Confirmar — muestra el plan y espera la aprobación',
        skill: 'Habilidad', addSubject: 'Añadir un tema de tu Biblioteca', autoPolicy: 'El agente planifica y prepara el trabajo automáticamente.',
        confirmPolicy: 'El agente presenta un plan y espera la aprobación.', skillsTitle: 'Habilidades disponibles',
        skillsHelp: 'Elige hasta {count} especialistas para este chat.', done: 'Listo', freePreview: 'Vista previa gratuita',
    },
    zh: {
        mode: '智能体', auto: '自动', confirm: '确认', executionMode: '智能体执行模式', autoOption: '自动 — 自动规划并准备',
        confirmOption: '确认 — 显示计划并等待批准', skill: '技能', addSubject: '从媒体库添加主题', autoPolicy: '智能体会自动规划和准备工作。',
        confirmPolicy: '智能体会提交计划并等待批准。', skillsTitle: '可用技能', skillsHelp: '为此聊天选择最多 {count} 位专家。', done: '完成', freePreview: '免费预览',
    },
    hi: {
        mode: 'एजेंट', auto: 'स्वचालित', confirm: 'पुष्टि', executionMode: 'एजेंट निष्पादन मोड',
        autoOption: 'स्वचालित — अपने आप योजना बनाता और तैयारी करता है', confirmOption: 'पुष्टि — योजना दिखाता है और स्वीकृति की प्रतीक्षा करता है',
        skill: 'कौशल', addSubject: 'अपनी लाइब्रेरी से विषय जोड़ें', autoPolicy: 'एजेंट अपने आप काम की योजना बनाकर तैयारी करता है।',
        confirmPolicy: 'एजेंट योजना प्रस्तुत करता है और स्वीकृति की प्रतीक्षा करता है।', skillsTitle: 'उपलब्ध कौशल',
        skillsHelp: 'इस चैट के लिए अधिकतम {count} विशेषज्ञ चुनें।', done: 'हो गया', freePreview: 'मुफ़्त पूर्वावलोकन',
    },
    ar: {
        mode: 'الوكيل', auto: 'تلقائي', confirm: 'تأكيد', executionMode: 'وضع تنفيذ الوكيل', autoOption: 'تلقائي — يخطط ويجهز تلقائيًا',
        confirmOption: 'تأكيد — يعرض الخطة وينتظر الموافقة', skill: 'مهارة', addSubject: 'إضافة موضوع من مكتبتك',
        autoPolicy: 'يخطط الوكيل للعمل ويجهزه تلقائيًا.', confirmPolicy: 'يقدم الوكيل خطة وينتظر الموافقة.', skillsTitle: 'المهارات المتاحة',
        skillsHelp: 'اختر ما يصل إلى {count} متخصصين لهذه المحادثة.', done: 'تم', freePreview: 'معاينة مجانية',
    },
    fr: {
        mode: 'Mode Agent', auto: 'Automatique', confirm: 'Confirmer', executionMode: 'Mode d’exécution de l’agent',
        autoOption: 'Automatique — planifie et prépare automatiquement', confirmOption: 'Confirmer — affiche le plan et attend l’approbation',
        skill: 'Compétence', addSubject: 'Ajouter un sujet depuis votre Bibliothèque', autoPolicy: 'L’agent planifie et prépare le travail automatiquement.',
        confirmPolicy: 'L’agent présente un plan et attend l’approbation.', skillsTitle: 'Compétences disponibles',
        skillsHelp: 'Choisissez jusqu’à {count} spécialistes pour cette discussion.', done: 'Terminé', freePreview: 'Aperçu gratuit',
    },
    pt: {
        mode: 'Agente', auto: 'Automático', confirm: 'Confirmar', executionMode: 'Modo de execução do agente',
        autoOption: 'Automático — planeia e prepara automaticamente', confirmOption: 'Confirmar — mostra o plano e aguarda aprovação',
        skill: 'Competência', addSubject: 'Adicionar um tema da sua Biblioteca', autoPolicy: 'O agente planeia e prepara o trabalho automaticamente.',
        confirmPolicy: 'O agente apresenta um plano e aguarda aprovação.', skillsTitle: 'Competências disponíveis',
        skillsHelp: 'Escolha até {count} especialistas para esta conversa.', done: 'Concluído', freePreview: 'Pré-visualização gratuita',
    },
    ru: {
        mode: 'Агент', auto: 'Авто', confirm: 'Подтвердить', executionMode: 'Режим выполнения агента',
        autoOption: 'Авто — планирует и подготавливает автоматически', confirmOption: 'Подтвердить — показывает план и ждёт одобрения',
        skill: 'Навык', addSubject: 'Добавить тему из Медиатеки', autoPolicy: 'Агент автоматически планирует и подготавливает работу.',
        confirmPolicy: 'Агент показывает план и ждёт одобрения.', skillsTitle: 'Доступные навыки',
        skillsHelp: 'Выберите до {count} специалистов для этого чата.', done: 'Готово', freePreview: 'Бесплатный просмотр',
    },
    ja: {
        mode: 'エージェント', auto: '自動', confirm: '確認', executionMode: 'エージェント実行モード', autoOption: '自動 — 自動的に計画して準備します',
        confirmOption: '確認 — 計画を表示し、承認を待ちます', skill: 'スキル', addSubject: 'ライブラリからテーマを追加',
        autoPolicy: 'エージェントが作業を自動的に計画して準備します。', confirmPolicy: 'エージェントが計画を提示し、承認を待ちます。',
        skillsTitle: '利用可能なスキル', skillsHelp: 'このチャットで最大 {count} 人のスペシャリストを選べます。', done: '完了', freePreview: '無料プレビュー',
    },
    de: {
        mode: 'Agentenmodus', auto: 'Automatisch', confirm: 'Bestätigen', executionMode: 'Ausführungsmodus des Agenten',
        autoOption: 'Automatisch — plant und bereitet alles automatisch vor', confirmOption: 'Bestätigen — zeigt den Plan und wartet auf Freigabe',
        skill: 'Fähigkeit', addSubject: 'Ein Thema aus deiner Mediathek hinzufügen', autoPolicy: 'Der Agent plant und bereitet die Arbeit automatisch vor.',
        confirmPolicy: 'Der Agent zeigt einen Plan und wartet auf Freigabe.', skillsTitle: 'Verfügbare Fähigkeiten',
        skillsHelp: 'Wähle bis zu {count} Spezialisten für diesen Chat.', done: 'Fertig', freePreview: 'Kostenlose Vorschau',
    },
    ko: {
        mode: '에이전트', auto: '자동', confirm: '확인', executionMode: '에이전트 실행 모드', autoOption: '자동 — 자동으로 계획하고 준비합니다',
        confirmOption: '확인 — 계획을 표시하고 승인을 기다립니다', skill: '스킬', addSubject: '라이브러리에서 주제 추가',
        autoPolicy: '에이전트가 작업을 자동으로 계획하고 준비합니다.', confirmPolicy: '에이전트가 계획을 제시하고 승인을 기다립니다.',
        skillsTitle: '사용 가능한 스킬', skillsHelp: '이 채팅에 최대 {count}명의 전문가를 선택하세요.', done: '완료', freePreview: '무료 미리보기',
    },
};

function toolCopy(locale: Locale): Messages {
    const catalog = web[locale] as Messages;
    return Object.fromEntries(Object.entries(toolKeys).map(([mobileKey, webKey]) => [`agentStudios.${mobileKey}`, catalog[webKey]]));
}

const agentStudiosByLocale = Object.fromEntries((Object.keys(local) as Locale[]).map(locale => [locale, {
    ...toolCopy(locale),
    ...Object.fromEntries(Object.entries(local[locale]).map(([key, value]) => [`agentStudios.${key}`, value])),
}])) as Record<Locale, Messages>;

export default agentStudiosByLocale;
