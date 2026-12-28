    /* ───────────────────────── 设置 ───────────────────────── */
    function normalizeTapZones(raw) {
        const out = { ...DEFAULT_TAP_ZONES };
        if (raw && typeof raw === 'object') {
            for (const zone of Object.keys(DEFAULT_TAP_ZONES)) {
                if (typeof raw[zone] === 'string' && Object.prototype.hasOwnProperty.call(TAP_ACTION_LABELS, raw[zone])) out[zone] = raw[zone];
            }
        }
        return out;
    }
    function loadSettings() {
        try {
            const raw = JSON.parse(kvGet(LS_SETTINGS) || 'null');
            if (raw && typeof raw === 'object') {
                state.settings = {
                    fontSize: clamp(Number(raw.fontSize) || DEFAULT_SETTINGS.fontSize, 14, 28),
                    lineHeight: clamp(Number(raw.lineHeight) || DEFAULT_SETTINGS.lineHeight, 1.5, 2.4),
                    font: ['serif', 'sans', 'kai', 'custom'].includes(raw.font) ? raw.font : 'serif',
                    theme: ['paper', 'white', 'dark'].includes(raw.theme) ? raw.theme : 'paper',
                    mode: READING_MODES.includes(raw.mode) ? raw.mode : 'scroll',
                    bgStrength: clamp(Number(raw.bgStrength) || DEFAULT_SETTINGS.bgStrength, 10, 100),
                    textColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.textColor || '')) ? String(raw.textColor).toLowerCase() : '',
                    swipeDown: Object.prototype.hasOwnProperty.call(TAP_ACTION_LABELS, raw.swipeDown) ? raw.swipeDown : DEFAULT_SETTINGS.swipeDown,
                    dialogueColor: raw.dialogueColor !== false,
                    dialogueTextColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.dialogueTextColor || '')) ? String(raw.dialogueTextColor).toLowerCase() : '',
                    // v1.2.5：用户消息独立配色/左线/底色透明度（空或默认 = 沿用原来的联动：强调色跟引号/字体色，底色取强调色 7% 淡染，文字跟字体色）
                    meAccentColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.meAccentColor || '')) ? String(raw.meAccentColor).toLowerCase() : '',
                    meBgColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.meBgColor || '')) ? String(raw.meBgColor).toLowerCase() : '',
                    meTextColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.meTextColor || '')) ? String(raw.meTextColor).toLowerCase() : '',
                    meLineColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.meLineColor || '')) ? String(raw.meLineColor).toLowerCase() : '',
                    meLineWidth: (raw.meLineWidth === undefined || raw.meLineWidth === null || raw.meLineWidth === '' || !Number.isFinite(Number(raw.meLineWidth))) ? DEFAULT_SETTINGS.meLineWidth : clamp(Number(raw.meLineWidth), 0, 8),
                    meLineStyle: ['solid', 'dashed', 'dotted', 'none'].includes(raw.meLineStyle) ? raw.meLineStyle : DEFAULT_SETTINGS.meLineStyle,
                    meBgOpacity: (raw.meBgOpacity === undefined || raw.meBgOpacity === null || raw.meBgOpacity === '' || !Number.isFinite(Number(raw.meBgOpacity))) ? DEFAULT_SETTINGS.meBgOpacity : clamp(Math.round(Number(raw.meBgOpacity)), 0, 100),
                    showUserMessages: raw.showUserMessages !== false,
                    showUserName: raw.showUserName !== false,
                    // v1.2.1：正文 Markdown 分割线（--- / *** / ___，渲染为 hr）默认不显示；旧设置没有此字段也按关闭处理
                    showDividers: raw.showDividers === true,
                    hiddenUserMark: typeof raw.hiddenUserMark === 'string' ? raw.hiddenUserMark.slice(0, 12) : '',
                    hiddenUserLine: ['solid', 'dashed', 'none'].includes(raw.hiddenUserLine) ? raw.hiddenUserLine : 'solid',
                    hiddenUserColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.hiddenUserColor || '')) ? String(raw.hiddenUserColor).toLowerCase() : '',
                    versionMark: typeof raw.versionMark === 'string' && raw.versionMark.trim() ? raw.versionMark.slice(0, 24) : '⁂',
                    versionTopText: typeof raw.versionTopText === 'string' && raw.versionTopText.trim() ? raw.versionTopText.slice(0, 12) : '版本',
                    versionColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.versionColor || '')) ? String(raw.versionColor).toLowerCase() : '',
                    tapZones: normalizeTapZones(raw.tapZones),
                    volumeKeys: raw.volumeKeys === true,
                    keepScreenOn: raw.keepScreenOn === true,
                };
            }
        } catch (e) { state.settings = { ...DEFAULT_SETTINGS, tapZones: normalizeTapZones(null) }; }
    }
    function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
    function saveSettings() {
        return kvSet(LS_SETTINGS, JSON.stringify(state.settings), '阅读设置');
    }
    /** 把「音量键翻页 / 保持亮屏」同步给 Android 原生壳；浏览器或无桥环境静默忽略。 */
    function syncNativeReadingFlags() {
        const inReader = Boolean(state.book && $('readerView') && !$('readerView').hidden);
        try {
            window.SrBookNative?.setVolumeKeysEnabled?.(Boolean(inReader && state.settings.volumeKeys));
            window.SrBookNative?.setKeepScreenOn?.(Boolean(inReader && state.settings.keepScreenOn));
        } catch (e) { /* 非 Android 环境 */ }
    }
    function applySettings() {
        const s = state.settings;
        const root = document.documentElement;
        root.dataset.theme = s.theme;
        const effectiveFont = s.font === 'custom' && !customFontFace ? 'serif' : s.font;
        root.dataset.font = effectiveFont;
        root.dataset.mode = s.mode;
        root.style.setProperty('--reader-size', s.fontSize + 'px');
        root.style.setProperty('--reader-line', String(s.lineHeight));
        root.style.setProperty('--reader-line-px', (s.fontSize * s.lineHeight).toFixed(2) + 'px');
        if (s.textColor) root.style.setProperty('--reader-ink', s.textColor);
        else root.style.removeProperty('--reader-ink');
        if (s.dialogueTextColor) root.style.setProperty('--dialogue-ink', s.dialogueTextColor);
        else root.style.removeProperty('--dialogue-ink');
        if (s.hiddenUserColor) root.style.setProperty('--hidden-user-color', s.hiddenUserColor);
        else root.style.removeProperty('--hidden-user-color');
        if (s.versionColor) root.style.setProperty('--version-color', s.versionColor);
        else root.style.removeProperty('--version-color');
        // v1.2 用户消息旁注的强调色：优先自选的引号对白颜色（且引号变色开启），其次自选字体颜色，否则跟随主题 accent；
        // v1.2.5 起可在「用户消息样式」里单独指定强调色 / 底色 / 底色不透明度 / 文字颜色 / 左边线，未指定时仍按原联动。
        const customDialogue = s.dialogueColor !== false && /^#[0-9a-fA-F]{6}$/.test(String(s.dialogueTextColor || ''));
        const customInk = /^#[0-9a-fA-F]{6}$/.test(String(s.textColor || ''));
        const customMeAccent = /^#[0-9a-fA-F]{6}$/.test(String(s.meAccentColor || ''));
        const customMeBg = /^#[0-9a-fA-F]{6}$/.test(String(s.meBgColor || ''));
        const customMeText = /^#[0-9a-fA-F]{6}$/.test(String(s.meTextColor || ''));
        const customMeLine = /^#[0-9a-fA-F]{6}$/.test(String(s.meLineColor || ''));
        const meAccent = customMeAccent ? s.meAccentColor : (customDialogue ? s.dialogueTextColor : (customInk ? s.textColor : ''));
        const meOpacityPct = Number.isFinite(Number(s.meBgOpacity)) ? clamp(Math.round(Number(s.meBgOpacity)), 0, 100) : DEFAULT_SETTINGS.meBgOpacity;
        const meAlphaText = String(meOpacityPct / 100).replace(/^0\./, '.');
        const setMeBg = color => {
            const rgb = hexToRgb(color);
            root.style.setProperty('--me-bg', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${meAlphaText})`);
        };
        if (meAccent) root.style.setProperty('--me-accent', String(meAccent).toLowerCase());
        else root.style.removeProperty('--me-accent');
        if (customMeBg) setMeBg(s.meBgColor);
        else if (meAccent) setMeBg(meAccent);
        else if (meOpacityPct !== DEFAULT_SETTINGS.meBgOpacity) {
            // 没有自定义强调色/底色但改了透明度：用当前主题 accent 做淡染
            const themeAccent = markStyleAccentColor();
            if (/^#[0-9a-fA-F]{6}$/.test(themeAccent)) setMeBg(themeAccent); else root.style.removeProperty('--me-bg');
        } else root.style.removeProperty('--me-bg');
        const meLineWidthNum = Number.isFinite(Number(s.meLineWidth)) ? clamp(Number(s.meLineWidth), 0, 8) : DEFAULT_SETTINGS.meLineWidth;
        const meLineStyle = ['solid', 'dashed', 'dotted', 'none'].includes(s.meLineStyle) ? s.meLineStyle : DEFAULT_SETTINGS.meLineStyle;
        root.style.setProperty('--me-line-width', meLineWidthNum + 'px');
        root.style.setProperty('--me-line-style', meLineStyle);
        // v1.2.5：没有左线（none 或粗细 0）且底色不透明度 0 时，用户消息退化为普通正文排版（无缩进/无额外留白/无圆角）
        root.dataset.meFlat = (meLineStyle === 'none' || meLineWidthNum <= 0) && meOpacityPct <= 0 ? 'on' : 'off';
        if (customMeLine) root.style.setProperty('--me-line-color', String(s.meLineColor).toLowerCase());
        else root.style.removeProperty('--me-line-color');
        if (customMeText) root.style.setProperty('--me-text', String(s.meTextColor).toLowerCase());
        else root.style.removeProperty('--me-text');
        const meCustomized = customMeAccent || customMeBg || customMeText || customMeLine || meLineWidthNum !== DEFAULT_SETTINGS.meLineWidth || meLineStyle !== DEFAULT_SETTINGS.meLineStyle || meOpacityPct !== DEFAULT_SETTINGS.meBgOpacity;
        if ($('meStyleSummary')) $('meStyleSummary').textContent = meCustomized ? '已自定义' : '跟随字体 / 引号颜色';
        if ($('versionTopBtn')) $('versionTopBtn').textContent = s.versionTopText || '版本';
        root.dataset.dialogue = s.dialogueColor === false ? 'off' : 'on';
        const tc = document.querySelector('meta[name="theme-color"]');
        if (tc) tc.setAttribute('content', THEME_COLORS[s.theme] || THEME_COLORS.paper);
        // Android 壳：同时更换状态栏/导航栏颜色（浏览器里没有这个对象，忽略即可）
        try { window.SrBookNative?.setTheme?.(s.theme); } catch (e) { /* 非 Android 环境 */ }
        // 面板控件同步
        $('fontSizeRange').value = String(s.fontSize);
        $('fontSizeVal').textContent = String(s.fontSize);
        $('lineHeightRange').value = String(s.lineHeight);
        $('lineHeightVal').textContent = Number(s.lineHeight).toFixed(1);
        $('textColorInput').value = s.textColor || THEME_TEXT_COLORS[s.theme] || THEME_TEXT_COLORS.paper;
        $('textColorVal').textContent = s.textColor ? s.textColor.toUpperCase() : '跟随主题';
        $('dialogueColorToggle').checked = s.dialogueColor !== false;
        $('dialogueColorInput').value = s.dialogueTextColor || THEME_DIALOGUE_COLORS[s.theme] || THEME_DIALOGUE_COLORS.paper;
        $('dialogueColorVal').textContent = s.dialogueTextColor ? s.dialogueTextColor.toUpperCase() : '跟随主题';
        $('showUserToggle').checked = s.showUserMessages !== false;
        $('showUserNameToggle').checked = s.showUserName !== false;
        document.querySelectorAll('#fontSeg button').forEach(btn => btn.classList.toggle('is-on', btn.dataset.font === effectiveFont));
        document.querySelectorAll('#modeSeg button').forEach(btn => btn.classList.toggle('is-on', btn.dataset.mode === s.mode));
        document.querySelectorAll('#themeRow .theme-chip').forEach(btn => btn.classList.toggle('is-on', btn.dataset.theme === s.theme));
        syncGestureControls();
        updateAssetControls();
        applyReaderBackground();
        if ($('volumeKeysToggle')) $('volumeKeysToggle').checked = s.volumeKeys === true;
        if ($('keepScreenOnToggle')) $('keepScreenOnToggle').checked = s.keepScreenOn === true;
        if ($('showDividersToggle')) $('showDividersToggle').checked = s.showDividers === true;
        root.dataset.dividers = s.showDividers === true ? 'on' : 'off';
        syncNativeReadingFlags();
    }
    function markStyleAccentColor() {
        try { return (getComputedStyle(document.documentElement).getPropertyValue('--accent') || '').trim() || '#a8462f'; }
        catch (e) { return '#a8462f'; }
    }
    function openMarkStyleSheet() {
        const s = state.settings;
        $('hiddenUserMarkInput').value = s.hiddenUserMark || '';
        $('hiddenUserLineSelect').value = s.hiddenUserLine || 'solid';
        $('hiddenUserColorUse').checked = Boolean(s.hiddenUserColor);
        $('hiddenUserColorInput').value = s.hiddenUserColor || markStyleAccentColor();
        $('versionMarkInput').value = s.versionMark || '⁂';
        $('versionTopTextInput').value = s.versionTopText || '版本';
        $('versionColorUse').checked = Boolean(s.versionColor);
        $('versionColorInput').value = s.versionColor || markStyleAccentColor();
        $('markStyleMask').hidden = false;
        $('markStyleSheet').hidden = false;
    }
    function closeMarkStyleSheet() {
        $('markStyleMask').hidden = true;
        $('markStyleSheet').hidden = true;
    }
    function resetMarkStyleSheet() {
        const d = DEFAULT_SETTINGS;
        $('hiddenUserMarkInput').value = d.hiddenUserMark;
        $('hiddenUserLineSelect').value = d.hiddenUserLine;
        $('hiddenUserColorUse').checked = false;
        $('hiddenUserColorInput').value = markStyleAccentColor();
        $('versionMarkInput').value = d.versionMark;
        $('versionTopTextInput').value = d.versionTopText;
        $('versionColorUse').checked = false;
        $('versionColorInput').value = markStyleAccentColor();
    }
    function saveMarkStyleSheet() {
        if (state.animating) return false;
        const before = settingsPositionBeforeChange();
        const s = state.settings;
        s.hiddenUserMark = String($('hiddenUserMarkInput').value || '').trim().slice(0, 12);
        s.hiddenUserLine = ['solid', 'dashed', 'none'].includes($('hiddenUserLineSelect').value) ? $('hiddenUserLineSelect').value : 'solid';
        const hc = String($('hiddenUserColorInput').value || '');
        s.hiddenUserColor = $('hiddenUserColorUse').checked && /^#[0-9a-fA-F]{6}$/.test(hc) ? hc.toLowerCase() : '';
        s.versionMark = String($('versionMarkInput').value || '').trim().slice(0, 24) || '⁂';
        s.versionTopText = String($('versionTopTextInput').value || '').trim().slice(0, 12) || '版本';
        const vc = String($('versionColorInput').value || '');
        s.versionColor = $('versionColorUse').checked && /^#[0-9a-fA-F]{6}$/.test(vc) ? vc.toLowerCase() : '';
        applySettings();
        saveSettings();
        closeMarkStyleSheet();
        if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
        toast('已保存折叠与版本样式', 1900);
        return true;
    }
    /* ── v1.2.5 用户消息样式：强调色 / 底色 / 底色不透明度 / 文字颜色 / 左边线可单独指定，留空或默认则沿用原联动 ── */
    function meStyleDefaultColors() {
        const s = state.settings;
        const accent = markStyleAccentColor();
        const ink = s.textColor || THEME_TEXT_COLORS[s.theme] || THEME_TEXT_COLORS.paper;
        return { accent, ink };
    }
    function syncMeStyleLabels() {
        if ($('meLineWidthVal')) $('meLineWidthVal').textContent = String($('meLineWidthRange').value) + 'px';
        if ($('meBgOpacityVal')) $('meBgOpacityVal').textContent = String($('meBgOpacityRange').value) + '%';
    }
    function openMeStyleSheet() {
        const s = state.settings;
        const d = meStyleDefaultColors();
        $('meAccentUse').checked = Boolean(s.meAccentColor);
        $('meAccentInput').value = s.meAccentColor || d.accent;
        $('meBgUse').checked = Boolean(s.meBgColor);
        $('meBgInput').value = s.meBgColor || s.meAccentColor || d.accent;
        $('meTextUse').checked = Boolean(s.meTextColor);
        $('meTextInput').value = s.meTextColor || d.ink;
        $('meLineUse').checked = Boolean(s.meLineColor);
        $('meLineColorInput').value = s.meLineColor || d.accent;
        $('meLineWidthRange').value = String(Number.isFinite(Number(s.meLineWidth)) ? clamp(Number(s.meLineWidth), 0, 8) : DEFAULT_SETTINGS.meLineWidth);
        $('meLineStyleSelect').value = ['solid', 'dashed', 'dotted', 'none'].includes(s.meLineStyle) ? s.meLineStyle : DEFAULT_SETTINGS.meLineStyle;
        $('meBgOpacityRange').value = String(Number.isFinite(Number(s.meBgOpacity)) ? clamp(Math.round(Number(s.meBgOpacity)), 0, 100) : DEFAULT_SETTINGS.meBgOpacity);
        syncMeStyleLabels();
        $('meStyleMask').hidden = false;
        $('meStyleSheet').hidden = false;
    }
    function closeMeStyleSheet() {
        $('meStyleMask').hidden = true;
        $('meStyleSheet').hidden = true;
    }
    function resetMeStyleSheet() {
        const d = meStyleDefaultColors();
        $('meAccentUse').checked = false;
        $('meAccentInput').value = d.accent;
        $('meBgUse').checked = false;
        $('meBgInput').value = d.accent;
        $('meTextUse').checked = false;
        $('meTextInput').value = d.ink;
        $('meLineUse').checked = false;
        $('meLineColorInput').value = d.accent;
        $('meLineWidthRange').value = String(DEFAULT_SETTINGS.meLineWidth);
        $('meLineStyleSelect').value = DEFAULT_SETTINGS.meLineStyle;
        $('meBgOpacityRange').value = String(DEFAULT_SETTINGS.meBgOpacity);
        syncMeStyleLabels();
    }
    function saveMeStyleSheet() {
        if (state.animating) return false;
        const s = state.settings;
        const pick = (useId, inputId) => {
            const v = String($(inputId).value || '');
            return $(useId).checked && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '';
        };
        s.meAccentColor = pick('meAccentUse', 'meAccentInput');
        s.meBgColor = pick('meBgUse', 'meBgInput');
        s.meTextColor = pick('meTextUse', 'meTextInput');
        s.meLineColor = pick('meLineUse', 'meLineColorInput');
        const lineWidth = Number($('meLineWidthRange').value);
        s.meLineWidth = Number.isFinite(lineWidth) ? clamp(Math.round(lineWidth * 2) / 2, 0, 8) : DEFAULT_SETTINGS.meLineWidth;
        s.meLineStyle = ['solid', 'dashed', 'dotted', 'none'].includes($('meLineStyleSelect').value) ? $('meLineStyleSelect').value : DEFAULT_SETTINGS.meLineStyle;
        const bgOpacity = Number($('meBgOpacityRange').value);
        s.meBgOpacity = Number.isFinite(bgOpacity) ? clamp(Math.round(bgOpacity), 0, 100) : DEFAULT_SETTINGS.meBgOpacity;
        applySettings();
        saveSettings();
        closeMeStyleSheet();
        toast('已保存用户消息样式', 1900);
        return true;
    }
    function syncGestureControls() {
        const grid = $('tapZoneGrid');
        if (!grid) return;
        grid.querySelectorAll('select[data-zone], select[data-swipe]').forEach(sel => {
            if (!sel.options.length) {
                for (const action of Object.keys(TAP_ACTION_LABELS)) {
                    const opt = document.createElement('option');
                    opt.value = action;
                    opt.textContent = TAP_ACTION_LABELS[action];
                    sel.appendChild(opt);
                }
            }
            if (sel.dataset.zone) {
                const zone = sel.dataset.zone;
                sel.value = state.settings.tapZones?.[zone] || DEFAULT_TAP_ZONES[zone];
            } else {
                sel.value = state.settings.swipeDown || DEFAULT_SETTINGS.swipeDown;
            }
        });
    }
    function updateAssetControls() {
        const hasFont = Boolean(customFontFace);
        const hasBg = Boolean(state.customBackgroundUrl);
        $('fontFileStatus').textContent = hasFont ? (state.customFontName || '自定义字体') : '系统字体';
        $('fontRemoveBtn').hidden = !hasFont;
        $('fontUploadBtn').textContent = hasFont ? '更换字体文件…' : '选择字体文件…';
        $('bgFileStatus').textContent = hasBg ? (state.customBackgroundName || '自定义图片') : '主题底色';
        $('bgRemoveBtn').hidden = !hasBg;
        $('bgUploadBtn').textContent = hasBg ? '更换背景图片…' : '选择背景图片…';
        $('bgStrengthGroup').hidden = !hasBg;
        $('bgStrengthRange').value = String(state.settings.bgStrength);
        $('bgStrengthVal').textContent = state.settings.bgStrength + '%';
    }
    function hexToRgb(hex) {
        const h = String(hex || '#000000').replace('#', '');
        const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
        return { r: parseInt(full.slice(0, 2), 16) || 0, g: parseInt(full.slice(2, 4), 16) || 0, b: parseInt(full.slice(4, 6), 16) || 0 };
    }
    function applyReaderBackground() {
        const root = document.documentElement;
        const url = state.customBackgroundUrl;
        if (!url) {
            delete root.dataset.bgImage;
            root.style.removeProperty('--custom-bg-url');
            root.style.setProperty('--page-fill', 'var(--bg)');
            root.style.setProperty('--reader-bg-image', 'none');
            return;
        }
        root.dataset.bgImage = 'custom';
        root.style.setProperty('--custom-bg-url', `url("${url}")`);
        root.style.setProperty('--page-fill', 'transparent');
        const rgb = hexToRgb(THEME_COLORS[state.settings.theme] || THEME_COLORS.paper);
        const alpha = 1 - clamp(Number(state.settings.bgStrength) || DEFAULT_SETTINGS.bgStrength, 10, 100) / 100;
        const veil = `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha.toFixed(3)})`;
        root.style.setProperty('--reader-bg-image', `linear-gradient(${veil},${veil}),var(--custom-bg-url)`);
    }
    async function loadCustomAssets() {
        try {
            const fontAsset = await assetGet('customFont');
            if (fontAsset && fontAsset.bytes) {
                try {
                    const face = new FontFace(CUSTOM_FONT_FAMILY, fontAsset.bytes.slice(0));
                    await face.load();
                    if (customFontFace) document.fonts.delete(customFontFace);
                    document.fonts.add(face);
                    customFontFace = face;
                    state.customFontName = fontAsset.name || '自定义字体';
                } catch (err) { console.warn('自定义字体加载失败', err); customFontFace = null; state.customFontName = ''; }
            }
            const bgAsset = await assetGet('customBackground');
            if (bgAsset && bgAsset.blob instanceof Blob) {
                if (state.customBackgroundUrl) URL.revokeObjectURL(state.customBackgroundUrl);
                state.customBackgroundUrl = URL.createObjectURL(bgAsset.blob);
                state.customBackgroundName = bgAsset.name || '自定义图片';
            }
        } catch (err) { console.warn('读取自定义素材失败', err); }
        if (state.settings.font === 'custom' && !customFontFace) { state.settings.font = 'serif'; saveSettings(); }
        applySettings();
    }
    async function installCustomFont(file) {
        const name = file.name || '自定义字体';
        if (!/\.(ttf|otf|woff2?)$/i.test(name)) throw new Error('请选择 TTF、OTF、WOFF 或 WOFF2 字体文件');
        if (file.size > 30 * 1024 * 1024) throw new Error('字体文件太大了（上限 30 MB）');
        const bytes = await file.arrayBuffer();
        let face;
        try {
            face = new FontFace(CUSTOM_FONT_FAMILY, bytes.slice(0));
            await face.load();
        } catch (err) { throw new Error('这个字体文件无法使用，请换一个字体'); }
        try { await assetPut({ id: 'customFont', name, size: file.size, bytes, updatedAt: Date.now() }); }
        catch (err) { throw new Error('字体保存失败，可能是本地存储空间不够'); }
        const previous = customFontFace;
        if (previous) document.fonts.delete(previous);
        document.fonts.add(face);
        customFontFace = face;
        state.customFontName = name;
        const before = settingsPositionBeforeChange();
        state.settings.font = 'custom';
        afterSettingChange(before, { reflow: true });
        toast('已换上自定义字体', 2400);
    }
    async function removeCustomFont() {
        if (!customFontFace && !state.customFontName) return;
        const wasCustom = state.settings.font === 'custom';
        const before = settingsPositionBeforeChange();
        try { await assetDelete('customFont'); } catch (err) { console.warn(err); }
        if (customFontFace) { try { document.fonts.delete(customFontFace); } catch (e) { /* ignore */ } }
        customFontFace = null;
        state.customFontName = '';
        if (wasCustom) {
            state.settings.font = 'serif';
            afterSettingChange(before, { reflow: true });
        } else { applySettings(); saveSettings(); }
        toast('已移除自定义字体', 2200);
    }
    async function installCustomBackground(file) {
        const name = file.name || '自定义图片';
        if (!String(file.type || '').startsWith('image/')) throw new Error('请选择一张图片（JPG / PNG / WebP 等）');
        if (file.size > 30 * 1024 * 1024) throw new Error('这张图片太大了（上限 30 MB）');
        const blob = file.slice(0, file.size, file.type);
        const url = URL.createObjectURL(blob);
        try {
            await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = resolve;
                img.onerror = () => reject(new Error('这张图片无法读取，请换一张 JPG / PNG / WebP 图片'));
                img.src = url;
            });
        } catch (err) { URL.revokeObjectURL(url); throw err; }
        try { await assetPut({ id: 'customBackground', name, type: file.type, size: file.size, blob, updatedAt: Date.now() }); }
        catch (err) { URL.revokeObjectURL(url); throw new Error('背景保存失败，可能是本地存储空间不够'); }
        if (state.customBackgroundUrl) URL.revokeObjectURL(state.customBackgroundUrl);
        state.customBackgroundUrl = url;
        state.customBackgroundName = name;
        applySettings();
        toast('已换好阅读背景', 2400);
    }
    async function removeCustomBackground() {
        if (state.customBackgroundUrl) URL.revokeObjectURL(state.customBackgroundUrl);
        state.customBackgroundUrl = '';
        state.customBackgroundName = '';
        try { await assetDelete('customBackground'); } catch (err) { console.warn(err); }
        applySettings();
        toast('已恢复主题底色', 2200);
    }
    function settingsPositionBeforeChange() {
        return state.book ? { mode: state.settings.mode, ratio: currentReadingRatio() } : null;
    }
    function afterSettingChange(before, { reflow = false } = {}) {
        applySettings();
        saveSettings();
        if (!before) return;
        if (before.mode !== state.settings.mode) {
            // 换阅读方式时重建当前章；旧方式里的章内比例会换算成新方式的页码。
            renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
        } else if (reflow && state.settings.mode !== 'scroll') {
            // 字号/行距/字体会改变分页，回到原来那段文字附近。
            layoutPaged({ ratio: before.ratio });
        }
    }
    function bindSettings() {
        $('fontSizeRange').addEventListener('input', e => {
            if (state.animating) return;
            const before = settingsPositionBeforeChange();
            state.settings.fontSize = clamp(Math.round(Number(e.target.value) || DEFAULT_SETTINGS.fontSize), 14, 28);
            afterSettingChange(before, { reflow: true });
        });
        $('lineHeightRange').addEventListener('input', e => {
            if (state.animating) return;
            const before = settingsPositionBeforeChange();
            state.settings.lineHeight = Math.round((Number(e.target.value) || DEFAULT_SETTINGS.lineHeight) * 10) / 10;
            afterSettingChange(before, { reflow: true });
        });
        $('fontSeg').addEventListener('click', e => {
            const btn = e.target.closest('button[data-font]');
            if (!btn || state.animating) return;
            if (btn.dataset.font === 'custom' && !customFontFace) { $('fontFileInput').click(); return; }
            const before = settingsPositionBeforeChange();
            state.settings.font = btn.dataset.font;
            afterSettingChange(before, { reflow: true });
        });
        $('modeSeg').addEventListener('click', e => {
            const btn = e.target.closest('button[data-mode]');
            if (!btn || state.animating || !READING_MODES.includes(btn.dataset.mode)) return;
            if (btn.dataset.mode === state.settings.mode) return;
            const before = settingsPositionBeforeChange();
            state.settings.mode = btn.dataset.mode;
            afterSettingChange(before);
            toast(MODE_HINTS[state.settings.mode], 2400);
        });
        $('themeRow').addEventListener('click', e => {
            const btn = e.target.closest('.theme-chip[data-theme]');
            if (!btn) return;
            state.settings.theme = btn.dataset.theme;
            applySettings();
            saveSettings();
        });
        $('textColorInput').addEventListener('input', e => {
            const value = String(e.target.value || '');
            if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
            state.settings.textColor = value.toLowerCase();
            applySettings();
            saveSettings();
        });
        $('textColorReset').addEventListener('click', () => {
            state.settings.textColor = '';
            applySettings();
            saveSettings();
            toast('字体颜色已跟随主题', 1800);
        });
        $('dialogueColorToggle').addEventListener('change', e => {
            state.settings.dialogueColor = Boolean(e.target.checked);
            applySettings();
            saveSettings();
        });
        $('dialogueColorInput').addEventListener('input', e => {
            const value = String(e.target.value || '');
            if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
            state.settings.dialogueTextColor = value.toLowerCase();
            state.settings.dialogueColor = true;
            applySettings();
            saveSettings();
        });
        $('dialogueColorReset').addEventListener('click', () => {
            state.settings.dialogueTextColor = '';
            applySettings();
            saveSettings();
            toast('引号对白颜色已跟随主题', 1800);
        });
        $('showUserToggle').addEventListener('change', e => {
            if (state.animating) { e.target.checked = !e.target.checked; return; }
            const before = settingsPositionBeforeChange();
            state.settings.showUserMessages = Boolean(e.target.checked);
            applySettings();
            saveSettings();
            if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
        });
        $('showUserNameToggle').addEventListener('change', e => {
            if (state.animating) { e.target.checked = !e.target.checked; return; }
            const before = settingsPositionBeforeChange();
            state.settings.showUserName = Boolean(e.target.checked);
            applySettings();
            saveSettings();
            if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
        });
        $('showDividersToggle').addEventListener('change', e => {
            if (state.animating) { e.target.checked = !e.target.checked; return; }
            const before = settingsPositionBeforeChange();
            state.settings.showDividers = Boolean(e.target.checked);
            applySettings();
            saveSettings();
            if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
            toast(state.settings.showDividers ? '已显示正文分割线' : '已隐藏正文分割线', 1700);
        });
        $('resetSettings').addEventListener('click', () => {
            if (state.animating) return;
            const before = settingsPositionBeforeChange();
            state.settings = { ...DEFAULT_SETTINGS, tapZones: normalizeTapZones(null) };
            applySettings();
            saveSettings();
            if (before) renderChapter(state.chapter, { restoreRatio: before.ratio, animateDir: '' });
            toast('已恢复默认设置');
        });
        $('markStyleOpenBtn').addEventListener('click', openMarkStyleSheet);
        $('markStyleClose').addEventListener('click', closeMarkStyleSheet);
        $('markStyleCancelBtn').addEventListener('click', closeMarkStyleSheet);
        $('markStyleMask').addEventListener('click', closeMarkStyleSheet);
        $('markStyleResetBtn').addEventListener('click', resetMarkStyleSheet);
        $('markStyleSaveBtn').addEventListener('click', saveMarkStyleSheet);
        $('meStyleOpenBtn').addEventListener('click', openMeStyleSheet);
        $('meStyleClose').addEventListener('click', closeMeStyleSheet);
        $('meStyleCancelBtn').addEventListener('click', closeMeStyleSheet);
        $('meStyleMask').addEventListener('click', closeMeStyleSheet);
        $('meStyleResetBtn').addEventListener('click', resetMeStyleSheet);
        $('meStyleSaveBtn').addEventListener('click', saveMeStyleSheet);
        $('meLineWidthRange').addEventListener('input', syncMeStyleLabels);
        $('meBgOpacityRange').addEventListener('input', syncMeStyleLabels);
        $('fontUploadBtn').addEventListener('click', () => $('fontFileInput').click());
        $('fontFileInput').addEventListener('change', async e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try { await installCustomFont(file); }
            catch (err) { console.warn('自定义字体失败', err); toast(err.message || '字体读取失败，请换一个文件', 3200); }
        });
        $('fontRemoveBtn').addEventListener('click', () => { void removeCustomFont(); });
        $('bgUploadBtn').addEventListener('click', () => $('bgFileInput').click());
        $('bgFileInput').addEventListener('change', async e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try { await installCustomBackground(file); }
            catch (err) { console.warn('自定义背景失败', err); toast(err.message || '背景读取失败，请换一张图片', 3200); }
        });
        $('bgRemoveBtn').addEventListener('click', () => { void removeCustomBackground(); });
        $('bgStrengthRange').addEventListener('input', e => {
            if (state.animating) return;
            state.settings.bgStrength = clamp(Math.round(Number(e.target.value) || DEFAULT_SETTINGS.bgStrength), 10, 100);
            applySettings();
            saveSettings();
        });
        $('tapZoneGrid').addEventListener('change', e => {
            const sel = e.target.closest('#tapZoneGrid select');
            if (!sel) return;
            if (!Object.prototype.hasOwnProperty.call(TAP_ACTION_LABELS, sel.value)) return;
            if (sel.dataset.zone) {
                const zone = sel.dataset.zone;
                if (!Object.prototype.hasOwnProperty.call(DEFAULT_TAP_ZONES, zone)) return;
                state.settings.tapZones[zone] = sel.value;
                saveSettings();
                toast(`${TAP_ZONE_NAMES[zone]}：${TAP_ACTION_LABELS[sel.value]}`, 1600);
            } else if (sel.dataset.swipe === 'down') {
                state.settings.swipeDown = sel.value;
                saveSettings();
                toast(`下滑：${TAP_ACTION_LABELS[sel.value]}`, 1600);
            }
        });
        $('tapSwapBtn').addEventListener('click', () => {
            const z = state.settings.tapZones || (state.settings.tapZones = normalizeTapZones(null));
            const left = z.left; z.left = z.right; z.right = left;
            saveSettings();
            syncGestureControls();
            toast('左右点击动作已互换', 1700);
        });
        $('tapDisableBtn').addEventListener('click', () => {
            state.settings.tapZones = { left: 'none', right: 'none', top: 'none', bottom: 'none' };
            saveSettings();
            syncGestureControls();
            toast('已关闭四边点击动作，轻触中央仍可开关上下栏', 2300);
        });
        $('volumeKeysToggle').addEventListener('change', e => {
            state.settings.volumeKeys = Boolean(e.target.checked);
            saveSettings();
            syncNativeReadingFlags();
            if (state.settings.volumeKeys && !window.SrBookNative?.setVolumeKeysEnabled) {
                toast('音量键翻页只在安装的 APK 里生效', 2200);
            } else if (state.settings.volumeKeys) {
                toast('阅读时可用音量键翻页：音量− 下一页，音量＋ 上一页', 2300);
            }
        });
        $('keepScreenOnToggle').addEventListener('change', e => {
            state.settings.keepScreenOn = Boolean(e.target.checked);
            saveSettings();
            syncNativeReadingFlags();
        });
        $('settingsFab').addEventListener('click', openSettings);
        $('settingsClose').addEventListener('click', closeSettings);
        $('settingsMask').addEventListener('click', closeSettings);
        const settingsTabs = [...$('settingsTabs').querySelectorAll('.settings-tab')];
        settingsTabs.forEach(tab => tab.addEventListener('click', () => setSettingsTab(tab.dataset.settingTab)));
        $('settingsTabs').addEventListener('keydown', e => {
            const tab = e.target.closest?.('.settings-tab');
            if (!tab) return;
            const index = settingsTabs.indexOf(tab);
            let next = null;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = settingsTabs[(index + 1) % settingsTabs.length];
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = settingsTabs[(index - 1 + settingsTabs.length) % settingsTabs.length];
            else if (e.key === 'Home') next = settingsTabs[0];
            else if (e.key === 'End') next = settingsTabs[settingsTabs.length - 1];
            if (!next) return;
            e.preventDefault();
            setSettingsTab(next.dataset.settingTab, { focus: true });
        });
        setSettingsTab('type');
    }
    function setSettingsTab(tabName, { focus = false } = {}) {
        const tabs = [...$('settingsTabs').querySelectorAll('.settings-tab')];
        const active = tabs.find(tab => tab.dataset.settingTab === tabName) || tabs[0];
        if (!active) return;
        for (const tab of tabs) {
            const on = tab === active;
            tab.classList.toggle('is-on', on);
            tab.setAttribute('aria-selected', on ? 'true' : 'false');
            tab.tabIndex = on ? 0 : -1;
            const pane = document.getElementById(tab.getAttribute('aria-controls') || '');
            if (pane) pane.hidden = !on;
        }
        if (focus) active.focus();
        const panes = $('settingsPanes');
        if (panes) panes.scrollTop = 0;
    }
    function openSettings() {
        if (!state.book) return;
        closeReaderMenu();
        setChromeVisible(true);
        $('settingsMask').hidden = false;
        $('settingsSheet').hidden = false;
        const active = $('settingsTabs').querySelector('.settings-tab.is-on');
        setSettingsTab(active?.dataset.settingTab || 'type');
    }
    function closeSettings() {
        $('settingsMask').hidden = true;
        $('settingsSheet').hidden = true;
        if (state.book && !$('readerView').hidden && state.chromeVisible) setChromeVisible(false);
    }
