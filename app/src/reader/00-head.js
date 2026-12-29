/* 尺素（srBook Reader）· 纯本地离线阅读（IndexedDB：书架/书/素材/kv；旧 localStorage 自动迁移） */
(() => {
    'use strict';

    const APP_VERSION = '__SRBOOK_VERSION__';
    const $ = id => document.getElementById(id);
    const DB_NAME = 'srbook-reader';
    const DB_VER = 3;
    const LS_SETTINGS = 'srbook:reader:settings';
    const LS_PROGRESS = 'srbook:reader:progress:';
    const LS_BOOKMARKS = 'srbook:reader:bookmarks:';
    const LS_SEEDED = 'srbook:reader:seeded';
    const LS_STATUS_FILTERS = 'srbook:reader:statusFilters';
    const LS_PROFILE = 'srbook:reader:profile';
    const LS_SHELF_SORT = 'srbook:reader:shelfSort';
    const LS_GROUPS = 'srbook:reader:groups';
    const LS_CUSTOM_RENDER_RULES = 'srbook:reader:customRenderRules';
    const LS_RENDER_RULE_GROUPS = 'srbook:reader:renderRuleGroups';
    const LS_RENDER_RULE_COLLAPSED = 'srbook:reader:renderRuleCollapsed';
    const LS_CHAPTER_TITLE_REGEX = 'srbook:reader:chapterTitleRegex';
    const DEFAULT_CHAPTER_TITLE_REGEX = '^#{1,6}\\s+(.+)$';
    const CUSTOM_FONT_FAMILY = 'ChiSuCustom';
    const READING_MODES = ['scroll', 'slide', 'flip'];
    const DEFAULT_SETTINGS = { fontSize: 18, lineHeight: 1.9, font: 'serif', theme: 'paper', mode: 'scroll', bgStrength: 45, textColor: '', swipeDown: 'toggleBookmark', dialogueColor: true, dialogueTextColor: '', meAccentColor: '', meBgColor: '', meTextColor: '', meLineColor: '', meLineWidth: 2.5, meLineStyle: 'solid', meBgOpacity: 7, showUserMessages: true, showUserName: true, showDividers: false, hiddenUserMark: '', hiddenUserLine: 'solid', hiddenUserColor: '', versionMark: '⁂', versionTopText: '版本', versionColor: '', volumeKeys: false, keepScreenOn: false };
    const DEFAULT_TAP_ZONES = { left: 'prevPage', right: 'nextPage', top: 'prevChapter', bottom: 'nextChapter' };
    const TAP_ZONE_NAMES = { left: '左侧', right: '右侧', top: '上方', bottom: '下方' };
    const TAP_ACTION_LABELS = {
        none: '无动作', prevPage: '上一页', nextPage: '下一页', prevChapter: '上一章', nextChapter: '下一章',
        toggleChrome: '显示/隐藏上下栏', toggleBookmark: '添加/取消书签', openToc: '打开目录', openSettings: '打开设置',
    };
    const MODE_HINTS = {
        scroll: '上下滑动：连续滚动阅读',
        slide: '左右翻页：左右滑动翻页',
        flip: '仿真翻页：拖起纸页，像翻书一样',
    };
    const THEME_COLORS = { paper: '#f4eee3', white: '#faf9f6', dark: '#141312' };
    const THEME_TEXT_COLORS = { paper: '#2e2924', white: '#242220', dark: '#d8d0c2' };
    const THEME_DIALOGUE_COLORS = { paper: '#a8462f', white: '#2f6655', dark: '#e08a68' };
    const PAGE_GAP = 48;
    const PAGE_TURN_EPS = 6;

    const state = {
        db: null,
        shelf: [],
        book: null,
        chapter: 0,
        page: 0,
        pageCount: 1,
        pageWidth: 0,
        pageScrollWidth: 0,
        settings: { ...DEFAULT_SETTINGS, tapZones: { ...DEFAULT_TAP_ZONES } },
        progressTimer: 0,
        manageMode: false,
        manageSelected: new Set(),
        profile: { name: '', avatarUrl: '' },
        shelfSort: 'recent',
        shelfQuery: '',
        groups: [],
        shelfGroupFilter: 'all',
        customRenderRules: [],
        renderRuleGroups: [],
        collapsedRenderRuleGroups: [],
        chapterTitleRegex: DEFAULT_CHAPTER_TITLE_REGEX,
        mergeMode: false,
        mergeSelected: new Set(),
        tocTab: 'chapters',
        bookmarks: [],
        customFontName: '',
        customBackgroundName: '',
        customBackgroundUrl: '',
        bookCovers: {},
        merging: false,
        animating: false,
        session: 0,
        chromeVisible: false,
        searchNav: null,
        storageFailureAt: 0,
        kv: new Map(),
        kvReady: false,
        kvFailPattern: '',
    };
    let gesture = null;
    let scrollSwipe = null;
    let suppressScrollClickUntil = 0;
    let resizeTimer = 0;
    let clockTimer = 0;
    let batteryPercent = null;
    let batteryListening = false;
    let customFontFace = null;
    // slide 模式预留左侧页码带：相邻章节的预排版页放在当前流左右，翻页时只需滚动，不再重排。
    const SLIDE_NEIGHBOR_PAD_PAGES = 8000;
    let slideOrigin = 0;
    let slideWindow = null;
    let slideNeighborTimer = 0;
    let slideNeighborIdle = 0;
    let pendingSelection = null;
    let selectionLock = null;
    let selectionTimer = 0;
    let nativeSelectionMenuSuppressed = null;
    let annotationEditingId = '';
    let annotationDraft = null;
    let annotationPreviewId = '';
    let editTargetBid = '';
    let editTargetPart = 0;
    let editDeleteArmed = false;
    let editDeleteTimer = 0;
    let searchTimer = 0;
    let searchMatches = [];
    let searchLastTotal = 0;
    const TOC_LONG_PRESS_MS = 480;
    const TOC_LONG_PRESS_MOVE = 10;
    let tocLongPress = null;
    let tocSuppressClickUntil = 0;
    let tocMenuAnchor = null;
    let tocMenuItemIndex = -1;
    let renameTargetId = '';
    let filterEditingIndex = -1;
    let chapterRenameIndex = -1;
    let chapterDeleteIndex = -1;
    let chapterBatchDeleteIndices = [];
    let groupEditingId = '';
    let groupBookTargets = [];
    let renderRuleEditIndex = -1;
    let coverUploadBookId = '';
    let storageWarnAt = 0;
    let pendingBackupRestore = null;
    let backupRestoreBusy = false;
