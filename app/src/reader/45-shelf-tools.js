    /** 重命名章节：不传/非数字参数时仍沿用当前章（菜单入口），目录长按会传入对应章索引。 */
    function openChapterRenameSheet(index = state.chapter) {
        if (typeof index !== 'number' || !Number.isFinite(index)) index = state.chapter;
        index = Math.floor(index);
        if (!state.book || !state.book.chapters || !state.book.chapters[index]) return false;
        closeReaderMenu();
        chapterRenameIndex = index;
        $('chapterRenameInput').value = getChapterTitle(state.book.chapters[chapterRenameIndex], chapterRenameIndex);
        $('chapterRenameMask').hidden = false;
        $('chapterRenameSheet').hidden = false;
        setTimeout(() => { try { $('chapterRenameInput').focus(); $('chapterRenameInput').select(); } catch (e) { /* ignore */ } }, 100);
        return true;
    }
    function closeChapterRenameSheet() {
        $('chapterRenameMask').hidden = true;
        $('chapterRenameSheet').hidden = true;
        chapterRenameIndex = -1;
    }
    async function saveChapterRenameSheet() {
        const idx = chapterRenameIndex;
        if (!state.book || idx < 0 || !state.book.chapters[idx]) { closeChapterRenameSheet(); return; }
        const title = String($('chapterRenameInput').value || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        if (!title) { toast('章节名不能为空', 1800); return; }
        if (title === getChapterTitle(state.book.chapters[idx], idx)) { closeChapterRenameSheet(); return; }
        const newBook = {
            ...state.book,
            chapters: state.book.chapters.map((ch, i) => i === idx ? { ...ch, title } : ch),
        };
        const ok = await commitBookChange(newBook, { successMessage: '已重命名本章' });
        if (ok) closeChapterRenameSheet();
    }
    /** 章节在重新导入时的稳定指纹：优先用该章来自哪些消息的 mid，避免按章索引误删。 */
    function chapterSignature(ch) {
        const mids = Array.from(new Set((ch && Array.isArray(ch.blocks) ? ch.blocks : []).map(b => b && b.mid).filter(Boolean))).sort();
        if (mids.length) return mids.join('|');
        return 'h' + hashStr(JSON.stringify((ch && ch.blocks) || [])).toString(36);
    }
    /** 删除章节：至少保留一章；清理被删章的划线、备注、书签和原文缓存，后面的章节索引整体前移。 */
    function openChapterDeleteSheet(index = state.chapter) {
        if (typeof index !== 'number' || !Number.isFinite(index)) index = state.chapter;
        index = Math.floor(index);
        const book = state.book;
        if (!book || !Array.isArray(book.chapters) || !book.chapters[index]) return false;
        if (book.chapters.length <= 1) {
            toast('至少保留一章，不能删除最后一章', 2400);
            return false;
        }
        closeReaderMenu();
        chapterDeleteIndex = index;
        chapterBatchDeleteIndices = [];
        const title = getChapterTitle(book.chapters[index], index);
        $('chapterDeleteTitle').textContent = '删除本章？';
        $('chapterDeleteConfirm').textContent = '删除本章';
        $('chapterDeleteSheet').setAttribute('aria-label', '删除本章');
        $('chapterDeleteHint').textContent = `将删除「${title}」，连同这一章的划线、备注和书签。删除后无法撤销。`;
        $('chapterDeleteMask').hidden = false;
        $('chapterDeleteSheet').hidden = false;
        return true;
    }
    function openChapterBatchDeleteSheet(indices) {
        const book = state.book;
        if (!book || !Array.isArray(book.chapters)) return false;
        const list = Array.from(new Set((indices || [])
            .filter(i => Number.isInteger(i) && i >= 0 && i < book.chapters.length)))
            .sort((a, b) => a - b);
        if (!list.length) return false;
        if (book.chapters.length - list.length < 1) {
            toast('至少保留一章，不能全部删除', 2600);
            return false;
        }
        if (list.length === 1) return openChapterDeleteSheet(list[0]);
        closeReaderMenu();
        chapterDeleteIndex = -1;
        chapterBatchDeleteIndices = list;
        $('chapterDeleteTitle').textContent = `删除 ${list.length} 章？`;
        $('chapterDeleteHint').textContent = `将删除选中的 ${list.length} 章，连同这些章节里的划线、备注和书签。删除后无法撤销。`;
        $('chapterDeleteConfirm').textContent = `删除 ${list.length} 章`;
        $('chapterDeleteSheet').setAttribute('aria-label', '删除选中的章节');
        $('chapterDeleteMask').hidden = false;
        $('chapterDeleteSheet').hidden = false;
        return true;
    }
    function closeChapterDeleteSheet() {
        $('chapterDeleteMask').hidden = true;
        $('chapterDeleteSheet').hidden = true;
        chapterDeleteIndex = -1;
        chapterBatchDeleteIndices = [];
        $('chapterDeleteTitle').textContent = '删除本章？';
        $('chapterDeleteConfirm').textContent = '删除本章';
        $('chapterDeleteSheet').setAttribute('aria-label', '删除本章');
    }
    async function confirmDeleteChapter() {
        const oldBook = state.book;
        if (!oldBook || !Array.isArray(oldBook.chapters)) { closeChapterDeleteSheet(); return false; }
        const requested = chapterBatchDeleteIndices.length ? chapterBatchDeleteIndices : [chapterDeleteIndex];
        const indices = Array.from(new Set(requested
            .filter(i => Number.isInteger(i) && i >= 0 && i < oldBook.chapters.length)))
            .sort((a, b) => a - b);
        if (!indices.length) { closeChapterDeleteSheet(); return false; }
        if (oldBook.chapters.length <= indices.length) {
            toast(oldBook.chapters.length <= 1 ? '至少保留一章，不能删除最后一章' : '至少保留一章，不能全部删除', 2600);
            closeChapterDeleteSheet();
            return false;
        }
        if (state.animating) { toast('正在翻页，请稍后再试', 1600); return false; }
        const oldChapter = state.chapter;
        const removedSet = new Set(indices);
        const removedTitles = [];
        const removedMids = new Set();
        const removedBids = new Set();
        for (const idx of indices) {
            const removedChapter = oldBook.chapters[idx];
            removedTitles.push(getChapterTitle(removedChapter, idx));
            for (const b of (removedChapter.blocks || [])) {
                if (!b) continue;
                if (b.mid) removedMids.add(b.mid);
                if (b.bid) removedBids.add(b.bid);
            }
        }
        for (const mid of removedMids) {
            const entry = oldBook.versions && oldBook.versions[mid];
            if (!entry || !Array.isArray(entry.versions)) continue;
            for (const version of entry.versions) for (const b of (version && version.blocks) || []) if (b && b.bid) removedBids.add(b.bid);
        }
        const chapters = oldBook.chapters.filter((_, i) => !removedSet.has(i));
        const remainingMids = new Set();
        for (const ch of chapters) for (const b of (ch.blocks || [])) if (b && b.mid) remainingMids.add(b.mid);
        const newBook = { ...oldBook, chapters };
        renumberAutoTitles(newBook.chapters);
        newBook.deletedChapterKeys = Array.from(new Set([
            ...(Array.isArray(oldBook.deletedChapterKeys) ? oldBook.deletedChapterKeys : []),
            ...indices.map(i => chapterSignature(oldBook.chapters[i])),
        ]));
        if (oldBook.messageSources && typeof oldBook.messageSources === 'object') {
            const sources = {};
            for (const [mid, source] of Object.entries(oldBook.messageSources)) if (remainingMids.has(mid)) sources[mid] = source;
            if (Object.keys(sources).length) newBook.messageSources = sources; else delete newBook.messageSources;
        }
        if (oldBook.versions && typeof oldBook.versions === 'object') {
            const versions = {};
            for (const [mid, entry] of Object.entries(oldBook.versions)) if (remainingMids.has(mid)) versions[mid] = entry;
            if (Object.keys(versions).length) newBook.versions = versions; else delete newBook.versions;
        }
        if (Array.isArray(oldBook.annotations)) {
            const annotations = oldBook.annotations.filter(a => a && !annotationSpans(a).some(s => removedBids.has(s.bid)));
            if (annotations.length) newBook.annotations = annotations; else delete newBook.annotations;
        }
        if (oldBook.blockEdits && typeof oldBook.blockEdits === 'object') {
            const edits = {};
            for (const [bid, edit] of Object.entries(oldBook.blockEdits)) if (!removedBids.has(bid)) edits[bid] = edit;
            if (Object.keys(edits).length) newBook.blockEdits = edits; else delete newBook.blockEdits;
        }
        if (Array.isArray(oldBook.deletedBlockBids)) {
            const deleted = oldBook.deletedBlockBids.filter(bid => !removedBids.has(bid));
            if (deleted.length) newBook.deletedBlockBids = deleted; else delete newBook.deletedBlockBids;
        }
        if (Array.isArray(oldBook.hiddenUserMids)) {
            const hidden = oldBook.hiddenUserMids.filter(mid => remainingMids.has(mid));
            if (hidden.length) newBook.hiddenUserMids = hidden; else delete newBook.hiddenUserMids;
        }
        const nextBookmarks = state.bookmarks
            .filter(b => !removedSet.has(b.chapter))
            .map(b => {
                const shift = indices.filter(i => i < b.chapter).length;
                return shift ? { ...b, chapter: b.chapter - shift } : b;
            });
        const removedBefore = indices.filter(i => i < oldChapter).length;
        // 当前章被删时把同一新下标当作后继章；若已超出末尾，clamp 回最后一章。
        const target = clamp(oldChapter - removedBefore, 0, chapters.length - 1);
        const ok = await commitBookChange(newBook, { render: false });
        if (!ok) return false;
        state.chapter = target;
        state.page = 0;
        state.bookmarks = nextBookmarks;
        state.mergeMode = false;
        state.mergeSelected.clear();
        if (state.searchNav) hideSearchNav();
        saveBookmarks();
        renderChapter(target, { restoreRatio: 0, animateDir: '' });
        saveProgressNow();
        if (!$('tocDrawer').hidden) renderToc();
        updateBookmarkUI();
        closeChapterDeleteSheet();
        toast(indices.length === 1 ? `已删除「${removedTitles[0]}」` : `已删除 ${indices.length} 章`, 2400);
        return true;
    }
    function openRenameSheet(id) {
        const meta = state.shelf.find(m => m.id === id);
        if (!meta) return;
        renameTargetId = id;
        $('renameInput').value = meta.title || '';
        $('renameMask').hidden = false;
        $('renameSheet').hidden = false;
        setTimeout(() => { try { const input = $('renameInput'); input.focus(); input.select(); } catch (e) { /* ignore */ } }, 100);
    }
    function closeRenameSheet() {
        $('renameMask').hidden = true;
        $('renameSheet').hidden = true;
        renameTargetId = '';
    }
    async function saveRenameSheet() {
        const id = renameTargetId;
        if (!id) return;
        const newTitle = $('renameInput').value.replace(/\s+/g, ' ').trim().slice(0, 120);
        if (!newTitle) { toast('书名不能为空'); return; }
        try {
            const book = await bookGet(id);
            if (!book) throw new Error('missing book');
            if (book.title !== newTitle) {
                book.title = newTitle;
                book.titleCustom = true;
                await saveBook(book, { keepAddedAt: true });
                if (state.book && state.book.id === id) {
                    state.book.title = newTitle;
                    $('readerBookTitle').textContent = newTitle;
                }
            }
            closeRenameSheet();
            await refreshShelf();
            toast(`已重命名为《${newTitle}》`);
        } catch (e) {
            console.warn('重命名失败', e);
            toast('重命名失败，书名没有改动');
        }
    }
    function openCoverPicker(id) {
        if (!state.shelf.some(m => m.id === id)) return;
        coverUploadBookId = id;
        $('coverFileInput').value = '';
        $('coverFileInput').click();
    }
    async function installBookCover(id, file) {
        if (!file || !state.db) return;
        const meta = state.shelf.find(m => m.id === id);
        if (!meta) return;
        const name = file.name || '封面图片';
        if (!String(file.type || '').startsWith('image/')) { toast('请选择一张图片作为封面（JPG / PNG / WebP 等）', 2600); return; }
        if (file.size > 20 * 1024 * 1024) { toast('封面图片太大了（上限 20 MB）', 2800); return; }
        const blob = file.slice(0, file.size, file.type);
        const url = URL.createObjectURL(blob);
        try {
            await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = resolve;
                img.onerror = () => reject(new Error('图片无法读取'));
                img.src = url;
            });
        } catch (e) { URL.revokeObjectURL(url); toast('这张图片无法读取，请换一张 JPG / PNG / WebP 图片'); return; }
        try {
            await assetPut({ id: 'cover:' + id, name, type: file.type, size: file.size, blob, updatedAt: Date.now() });
        } catch (e) {
            URL.revokeObjectURL(url);
            console.warn('封面上传失败', e);
            toast('封面保存失败，可能是本地存储空间不够');
            return;
        }
        if (!state.shelf.some(m => m.id === id)) { URL.revokeObjectURL(url); return; }
        if (state.bookCovers[id]) URL.revokeObjectURL(state.bookCovers[id]);
        state.bookCovers[id] = url;
        renderShelf();
        toast(`已换好《${meta.title || '这本书'}》的封面`, 2400);
    }
    async function clearBookCover(id) {
        if (!state.db) return;
        try { await assetDelete('cover:' + id); } catch (e) { console.warn('封面删除失败', e); toast('恢复默认封面失败'); return; }
        if (state.bookCovers[id]) URL.revokeObjectURL(state.bookCovers[id]);
        delete state.bookCovers[id];
        renderShelf();
        toast('已恢复默认封面');
    }
    function closeShelfMenus(exceptId = '') {
        document.querySelectorAll('.book-item-menu').forEach(menu => {
            if (exceptId && menu.dataset.menuFor === exceptId) return;
            menu.hidden = true;
        });
        document.querySelectorAll('.book-menu-btn').forEach(btn => {
            if (exceptId && btn.dataset.bookMenu === exceptId) return;
            btn.setAttribute('aria-expanded', 'false');
        });
    }
    function normalizeStatusFilterRules(raw) {
        const out = [], seen = new Set();
        if (!Array.isArray(raw)) return out;
        for (const item of raw) {
            let pattern = '', disabled = false;
            if (typeof item === 'string') pattern = item;
            else if (item && typeof item === 'object' && typeof item.pattern === 'string') { pattern = item.pattern; disabled = item.disabled === true; }
            else continue;
            pattern = pattern.trim();
            if (!pattern || pattern.startsWith('#') || seen.has(pattern)) continue;
            try { new RegExp(pattern, 'g'); } catch (e) { continue; }
            seen.add(pattern); out.push({ pattern, disabled });
            if (out.length >= 200) break;
        }
        return out;
    }
    function loadStatusFilterRules() {
        try { return normalizeStatusFilterRules(JSON.parse(kvGet(LS_STATUS_FILTERS) || '[]')); }
        catch (e) { return []; }
    }
    function saveStatusFilterRules(rules) {
        kvSet(LS_STATUS_FILTERS, JSON.stringify(normalizeStatusFilterRules(rules)), '导入过滤规则');
    }
    function getStatusFilterPatterns() {
        return loadStatusFilterRules().filter(r => !r.disabled).map(r => r.pattern);
    }
    function setFilterRuleError(message) {
        const el = $('filterError');
        if (!el) return;
        el.textContent = message || '';
        el.hidden = !message;
    }
    function syncFilterEditorUI() {
        const editing = filterEditingIndex >= 0;
        const label = $('filterComposeLabel');
        if (label) label.textContent = editing ? `编辑第 ${filterEditingIndex + 1} 条过滤规则` : '添加一条过滤规则';
        const save = $('filterSaveBtn');
        if (save) save.textContent = editing ? '保存修改' : '添加规则';
        const cancel = $('filterCancelBtn');
        if (cancel) cancel.textContent = editing ? '取消修改' : '取消';
        const hint = $('filterEditHint');
        if (hint) {
            hint.hidden = !editing;
            hint.textContent = editing ? `正在修改第 ${filterEditingIndex + 1} 条，保存后替换原规则，顺序不变。` : '';
        }
    }
    function resetFilterEditor() {
        filterEditingIndex = -1;
        const input = $('filterRegexInput');
        if (input) input.value = '';
        setFilterRuleError('');
        syncFilterEditorUI();
    }
    function startFilterRuleEdit(index) {
        const rules = loadStatusFilterRules();
        const rule = rules[index];
        if (!rule) return;
        filterEditingIndex = index;
        const input = $('filterRegexInput');
        if (input) {
            input.value = rule.pattern;
            setTimeout(() => { try { input.focus(); input.select(); } catch (e) { /* ignore */ } }, 60);
        }
        setFilterRuleError('');
        syncFilterEditorUI();
        renderFilterRulesList();
    }
    function renderFilterRulesList() {
        const list = $('filterRulesList');
        if (!list) return;
        const rules = loadStatusFilterRules();
        if (filterEditingIndex >= rules.length) filterEditingIndex = -1;
        const summary = $('filterRulesSummary');
        if (summary) summary.textContent = rules.length ? `已保存 ${rules.length} 条 · 启用 ${rules.filter(r => !r.disabled).length} 条` : '还没有导入过滤规则';
        const clear = $('filterClearBtn');
        if (clear) clear.disabled = !rules.length;
        syncFilterEditorUI();
        list.replaceChildren();
        if (!rules.length) {
            const empty = document.createElement('div');
            empty.className = 'rule-empty';
            empty.textContent = '还没有规则。添加第一条以后，每条都能单独开关、编辑或删除。';
            list.appendChild(empty);
            return;
        }
        rules.forEach((rule, i) => {
            const row = document.createElement('div');
            row.className = 'filter-rule-row';
            if (rule.disabled) row.classList.add('is-off');
            if (filterEditingIndex === i) row.classList.add('is-editing');
            const meta = document.createElement('div');
            meta.className = 'filter-rule-meta';
            const no = document.createElement('span');
            no.className = 'filter-rule-no';
            no.textContent = `规则 ${String(i + 1).padStart(2, '0')}`;
            const toggle = document.createElement('label');
            toggle.className = 'filter-rule-toggle rule-switch';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !rule.disabled;
            cb.dataset.filterRuleEnabled = String(i);
            cb.setAttribute('aria-label', `启用过滤规则 ${i + 1}`);
            const ts = document.createElement('span');
            ts.textContent = '启用';
            toggle.append(cb, ts);
            meta.append(no, toggle);
            const pattern = document.createElement('div');
            pattern.className = 'filter-rule-pattern';
            pattern.textContent = rule.pattern;
            const actions = document.createElement('div');
            actions.className = 'filter-rule-actions';
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'rule-mini-btn filter-rule-edit-btn';
            edit.dataset.filterRuleEdit = String(i);
            edit.textContent = '编辑';
            edit.setAttribute('aria-label', `编辑过滤规则 ${i + 1}`);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'rule-mini-btn filter-rule-del-btn';
            del.dataset.filterRuleDelete = String(i);
            del.textContent = '删除';
            del.setAttribute('aria-label', `删除过滤规则 ${i + 1}`);
            actions.append(edit, del);
            row.append(meta, pattern, actions);
            list.appendChild(row);
        });
    }
    function openFilterSheet() {
        closeShelfMenus();
        resetFilterEditor();
        renderFilterRulesList();
        $('filterMask').hidden = false;
        $('filterSheet').hidden = false;
        setTimeout(() => { try { $('filterRegexInput').focus(); } catch (e) { /* ignore */ } }, 120);
    }
    function closeFilterSheet() {
        resetFilterEditor();
        $('filterMask').hidden = true;
        $('filterSheet').hidden = true;
    }
    function saveFilterSheet() {
        const pattern = String($('filterRegexInput').value || '').trim();
        if (!pattern) { setFilterRuleError('请输入一条过滤规则'); return false; }
        if (pattern.startsWith('#')) { setFilterRuleError('以 # 开头的内容会被当作注释，请输入一条正则过滤规则'); return false; }
        try { new RegExp(pattern, 'g'); }
        catch (e) { setFilterRuleError(`正则无效：${e.message}`); return false; }
        const rules = loadStatusFilterRules();
        const editing = filterEditingIndex >= 0 && filterEditingIndex < rules.length;
        if (rules.some((r, i) => (!editing || i !== filterEditingIndex) && r.pattern === pattern)) {
            setFilterRuleError('这条过滤规则已经存在');
            return false;
        }
        if (editing) rules[filterEditingIndex] = { ...rules[filterEditingIndex], pattern };
        else rules.push({ pattern, disabled: false });
        try { saveStatusFilterRules(rules); }
        catch (e) { toast('过滤规则保存失败'); return false; }
        resetFilterEditor();
        renderFilterRulesList();
        toast(editing ? '已修改过滤规则' : '已添加过滤规则', 1800);
        return true;
    }
    function loadChapterTitleRegex() {
        try {
            const raw = kvGet(LS_CHAPTER_TITLE_REGEX);
            state.chapterTitleRegex = raw === null ? DEFAULT_CHAPTER_TITLE_REGEX : (String(raw).trim() || DEFAULT_CHAPTER_TITLE_REGEX);
        } catch (e) { state.chapterTitleRegex = DEFAULT_CHAPTER_TITLE_REGEX; }
    }
    function saveChapterTitleRegex(value) {
        state.chapterTitleRegex = String(value || '').trim() || DEFAULT_CHAPTER_TITLE_REGEX;
        kvSet(LS_CHAPTER_TITLE_REGEX, state.chapterTitleRegex, '章节名提取正则');
    }
    function openChapterTitleRuleSheet() {
        closeProfileSheet();
        $('chapterTitleRegexInput').value = state.chapterTitleRegex || DEFAULT_CHAPTER_TITLE_REGEX;
        $('chapterTitleRuleError').hidden = true;
        $('chapterTitleRuleError').textContent = '';
        $('chapterTitleRuleMask').hidden = false;
        $('chapterTitleRuleSheet').hidden = false;
    }
    function closeChapterTitleRuleSheet() {
        $('chapterTitleRuleMask').hidden = true;
        $('chapterTitleRuleSheet').hidden = true;
        $('chapterTitleRuleError').hidden = true;
    }
    function saveChapterTitleRuleSheet() {
        const raw = String($('chapterTitleRegexInput').value || '').trim() || DEFAULT_CHAPTER_TITLE_REGEX;
        if (!parseChapterTitleRegex(raw)) {
            $('chapterTitleRuleError').textContent = '正则表达式无效，请检查括号、斜杠和 flags';
            $('chapterTitleRuleError').hidden = false;
            return false;
        }
        saveChapterTitleRegex(raw);
        closeChapterTitleRuleSheet();
        renderShelf();
        toast('已保存章节名提取正则', 2000);
        return true;
    }
    function normalizeCustomRenderRules(raw) {
        if (!Array.isArray(raw)) return [];
        const out = [];
        let total = 0;
        for (const r of raw) {
            if (!r || typeof r !== 'object' || typeof r.findRegex !== 'string' || !r.findRegex.trim() || typeof r.replaceString !== 'string') continue;
            const s = r.findRegex, m = /^\/([\s\S]*)\/([dgimsuvy]*)$/.exec(s);
            try { new RegExp(m ? m[1] : s, m ? m[2] : 'g'); } catch (e) { continue; }
            const rule = { scriptName: String(r.scriptName || '').slice(0, 80), findRegex: s.slice(0, 20000), replaceString: r.replaceString.slice(0, 200000), disabled: r.disabled === true, groupId: typeof r.groupId === 'string' ? r.groupId.slice(0, 64) : '' };
            total += rule.replaceString.length;
            if (total > 1000000) break;
            out.push(rule);
            if (out.length >= 100) break;
        }
        return out;
    }
    function loadRenderRuleGroups() {
        try {
            const raw = JSON.parse(kvGet(LS_RENDER_RULE_GROUPS) || '[]');
            return Array.isArray(raw) ? raw.filter(g => g && typeof g.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(g.id) && typeof g.name === 'string' && g.name.trim()).map(g => ({ id: g.id, name: g.name.trim().slice(0, 40) })).slice(0, 50) : [];
        } catch (e) { return []; }
    }
    function saveRenderRuleGroups() {
        kvSet(LS_RENDER_RULE_GROUPS, JSON.stringify(state.renderRuleGroups || []), '渲染规则分组');
    }
    function loadRenderRuleCollapsed() {
        try {
            const raw = JSON.parse(kvGet(LS_RENDER_RULE_COLLAPSED) || '[]');
            state.collapsedRenderRuleGroups = Array.isArray(raw) ? raw.filter(x => typeof x === 'string').slice(0, 100) : [];
        } catch (e) { state.collapsedRenderRuleGroups = []; }
    }
    function saveRenderRuleCollapsed() {
        kvSet(LS_RENDER_RULE_COLLAPSED, JSON.stringify(state.collapsedRenderRuleGroups || []), '渲染规则折叠状态');
    }
    function newRenderRuleGroupId() {
        return 'rg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    function uniqueRenderRuleGroupName(base) {
        let name = String(base || '导入规则').trim().slice(0, 36) || '导入规则';
        if (!state.renderRuleGroups.some(g => g.name === name)) return name;
        for (let n = 2; n < 100; n++) { const candidate = `${name} ${n}`; if (!state.renderRuleGroups.some(g => g.name === candidate)) return candidate; }
        return `${name} ${Date.now().toString(36)}`;
    }
    function getOrCreateRenderRuleGroup(name) {
        let g = state.renderRuleGroups.find(x => x.name === name);
        if (!g) { g = { id: newRenderRuleGroupId(), name }; state.renderRuleGroups.push(g); }
        return g;
    }
    function ensureRenderRuleGroups() {
        if (!Array.isArray(state.renderRuleGroups)) state.renderRuleGroups = [];
        const rules = Array.isArray(state.customRenderRules) ? state.customRenderRules : [];
        if (rules.length && !state.renderRuleGroups.length) state.renderRuleGroups.push({ id: newRenderRuleGroupId(), name: '原有规则' });
        let changed = false;
        for (const r of rules) {
            if (r.groupId && state.renderRuleGroups.some(g => g.id === r.groupId)) continue;
            if (!state.renderRuleGroups.length) state.renderRuleGroups.push({ id: newRenderRuleGroupId(), name: '原有规则' });
            r.groupId = state.renderRuleGroups[0].id; changed = true;
        }
        if (changed) saveCustomRenderRules();
    }
    function loadCustomRenderRules() {
        try { state.customRenderRules = normalizeCustomRenderRules(JSON.parse(kvGet(LS_CUSTOM_RENDER_RULES) || '[]')); }
        catch (e) { state.customRenderRules = []; }
        state.renderRuleGroups = loadRenderRuleGroups();
        ensureRenderRuleGroups();
    }
    function saveCustomRenderRules() {
        kvSet(LS_CUSTOM_RENDER_RULES, JSON.stringify(state.customRenderRules || []), '自定义渲染规则');
    }
    function getCustomRenderRules() {
        return Array.isArray(state.customRenderRules) ? state.customRenderRules : [];
    }
    function updateRenderRulesSummary() {
        const rules = getCustomRenderRules();
        const summary = $('renderRulesSummary');
        if (summary) summary.textContent = rules.length ? `已保存 ${rules.length} 条规则（启用 ${rules.filter(r => !r.disabled).length} 条，按顺序执行）` : '还没有自定义规则';
        if ($('renderRulesClearBtn')) $('renderRulesClearBtn').hidden = !rules.length;
        const list = $('renderRulesList');
        if (!list) return;
        list.replaceChildren();
        const appendRuleRow = (r, i) => {
            const row = document.createElement('div');
            row.className = 'render-rule-row' + (r.disabled ? ' is-off' : '');
            const no = document.createElement('span');
            no.className = 'render-rule-index';
            no.setAttribute('aria-hidden', 'true');
            no.textContent = String(i + 1).padStart(2, '0');
            const info = document.createElement('div');
            info.className = 'render-rule-info';
            const nm = document.createElement('div');
            nm.className = 'render-rule-name';
            nm.textContent = r.scriptName || '未命名';
            const f = document.createElement('div');
            f.className = 'render-rule-find';
            f.textContent = r.findRegex;
            info.append(nm, f);
            const actions = document.createElement('div');
            actions.className = 'render-rule-actions';
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'rule-mini-btn render-rule-edit-btn';
            edit.dataset.renderRuleEdit = String(i);
            edit.textContent = '编辑';
            edit.setAttribute('aria-label', `编辑渲染规则 ${r.scriptName || '未命名'}`);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'rule-mini-btn render-rule-del-btn';
            del.dataset.renderRuleDelete = String(i);
            del.textContent = '删除';
            del.setAttribute('aria-label', `删除渲染规则 ${r.scriptName || '未命名'}`);
            const toggle = document.createElement('label');
            toggle.className = 'render-rule-toggle rule-switch';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.dataset.renderRuleEnabled = String(i);
            cb.checked = !r.disabled;
            cb.setAttribute('aria-label', `启用规则 ${r.scriptName || '未命名'}`);
            const tspan = document.createElement('span');
            tspan.textContent = r.disabled ? '已停用' : '启用';
            toggle.append(cb, tspan);
            actions.append(toggle, edit, del);
            info.appendChild(actions);
            row.append(no, info);
            list.appendChild(row);
        };
        const groups = Array.isArray(state.renderRuleGroups) ? state.renderRuleGroups : [];
        const used = new Set();
        const collapsedSet = new Set(state.collapsedRenderRuleGroups || []);
        const appendGroup = (id, name, indices) => {
            const collapsed = collapsedSet.has(id);
            const title = document.createElement('button');
            title.type = 'button';
            title.className = 'render-rule-group-title render-rule-group-head';
            title.dataset.renderRuleGroupToggle = id;
            title.setAttribute('aria-expanded', String(!collapsed));
            title.textContent = `${collapsed ? '▸' : '▾'} ${name}（${indices.length} 条）`;
            list.appendChild(title);
            for (const i of indices) used.add(i);
            if (!collapsed) for (const i of indices) appendRuleRow(rules[i], i);
        };
        for (const g of groups) {
            const indices = rules.map((r, i) => i).filter(i => rules[i].groupId === g.id);
            if (!indices.length) continue;
            appendGroup(g.id, g.name, indices);
        }
        const rest = rules.map((r, i) => i).filter(i => !used.has(i));
        if (rest.length) {
            appendGroup('__ungrouped', '未分组', rest);
        }
    }
    function validRenderRuleRegex(source) {
        const s = String(source || '');
        if (!s.trim()) return false;
        const m = /^\/([\s\S]*)\/([dgimsuvy]*)$/.exec(s);
        try { new RegExp(m ? m[1] : s, m ? m[2] : 'g'); return true; } catch (e) { return false; }
    }
    function populateRenderRuleGroupSelect(selectedId = '') {
        const select = $('renderRuleGroupSelect');
        if (!select) return;
        select.replaceChildren();
        const groups = Array.isArray(state.renderRuleGroups) ? state.renderRuleGroups : [];
        for (const g of groups) {
            const opt = document.createElement('option');
            opt.value = g.id; opt.textContent = g.name;
            select.appendChild(opt);
        }
        const newOpt = document.createElement('option');
        newOpt.value = '__new__'; newOpt.textContent = '＋新建分组…';
        select.appendChild(newOpt);
        const target = selectedId && groups.some(g => g.id === selectedId) ? selectedId : (groups.find(g => g.name === '手动规则')?.id || '__new__');
        select.value = target;
        const newInput = $('renderRuleNewGroupInput');
        newInput.value = target === '__new__' ? '手动规则' : '';
        newInput.hidden = target !== '__new__';
    }
    function resetRenderRuleTest() {
        const input = $('renderRuleTestInput'), status = $('renderRuleTestStatus'), result = $('renderRuleTestResult');
        if (input) input.value = '';
        if (status) { status.hidden = true; status.textContent = ''; }
        if (result) { result.hidden = true; result.replaceChildren(); }
    }
    function runRenderRuleTest() {
        const sample = String($('renderRuleTestInput').value || '');
        const status = $('renderRuleTestStatus'), result = $('renderRuleTestResult');
        status.hidden = false; result.hidden = true; result.replaceChildren();
        if (!sample.trim()) { status.textContent = '先粘贴一段测试文本'; return false; }
        const find = String($('renderRuleFindInput').value || '').trim();
        if (!validRenderRuleRegex(find)) { status.textContent = 'findRegex 为空或不合法'; return false; }
        const out = window.SrBookChatImport.applyCustomRenderRules(sample, [{ findRegex: find, replaceString: String($('renderRuleReplaceInput').value || ''), disabled: false }]);
        if (!out.changed) { status.textContent = '没有匹配到内容（规则没有改动文本）'; return false; }
        status.textContent = '测试通过：下面是按阅读时同一套规则生成的预览';
        const wrap = document.createElement('div');
        wrap.className = 'custom-html-block';
        wrap.innerHTML = sanitizeCustomHtml(out.text);
        result.replaceChildren(wrap);
        result.hidden = false;
        return true;
    }
    function openRenderRuleEditor(index = -1) {
        const rules = getCustomRenderRules();
        renderRuleEditIndex = index >= 0 && index < rules.length ? index : -1;
        const r = renderRuleEditIndex >= 0 ? rules[renderRuleEditIndex] : null;
        $('renderRuleEditTitle').textContent = r ? '编辑正则' : '新增正则';
        $('renderRuleNameInput').value = r ? (r.scriptName || '') : '';
        $('renderRuleFindInput').value = r ? r.findRegex : '';
        $('renderRuleReplaceInput').value = r ? r.replaceString : '';
        $('renderRuleEnabledInput').checked = r ? !r.disabled : true;
        populateRenderRuleGroupSelect(r ? r.groupId : '');
        resetRenderRuleTest();
        $('renderRuleDeleteBtn').hidden = !r;
        $('renderRuleEditError').hidden = true;
        $('renderRuleEditError').textContent = '';
        $('renderRuleEditMask').hidden = false;
        $('renderRuleEditSheet').hidden = false;
        setTimeout(() => { try { $('renderRuleNameInput').focus(); } catch (e) { /* ignore */ } }, 100);
    }
    function closeRenderRuleEditor() {
        $('renderRuleEditMask').hidden = true;
        $('renderRuleEditSheet').hidden = true;
        $('renderRuleEditError').hidden = true;
        renderRuleEditIndex = -1;
    }
    function saveRenderRuleEditor() {
        const name = String($('renderRuleNameInput').value || '').trim().slice(0, 80) || '自定义规则';
        const find = String($('renderRuleFindInput').value || '').trim();
        const replace = String($('renderRuleReplaceInput').value || '');
        if (!validRenderRuleRegex(find)) {
            $('renderRuleEditError').textContent = 'findRegex 为空或不是合法的正则表达式';
            $('renderRuleEditError').hidden = false;
            return false;
        }
        const rules = getCustomRenderRules().slice();
        const oldRule = renderRuleEditIndex >= 0 && renderRuleEditIndex < rules.length ? rules[renderRuleEditIndex] : null;
        const selectedGroup = $('renderRuleGroupSelect').value;
        let groupId = selectedGroup;
        if (!selectedGroup || selectedGroup === '__new__') {
            const newName = String($('renderRuleNewGroupInput').value || '').trim().slice(0, 40) || '手动规则';
            groupId = getOrCreateRenderRuleGroup(newName).id;
        } else if (!state.renderRuleGroups.some(g => g.id === groupId)) {
            groupId = getOrCreateRenderRuleGroup('手动规则').id;
        }
        const rule = { scriptName: name, findRegex: find.slice(0, 20000), replaceString: replace.slice(0, 200000), disabled: !$('renderRuleEnabledInput').checked, groupId };
        if (renderRuleEditIndex >= 0 && renderRuleEditIndex < rules.length) rules[renderRuleEditIndex] = rule; else rules.push(rule);
        state.customRenderRules = normalizeCustomRenderRules(rules);
        saveCustomRenderRules();
        saveRenderRuleGroups();
        updateRenderRulesSummary();
        closeRenderRuleEditor();
        toast(`已保存正则「${name}」；开关规则即时生效`, 2400);
        return true;
    }
    function deleteRenderRule(index) {
        const rules = getCustomRenderRules().slice();
        if (index < 0 || index >= rules.length) return;
        const name = rules[index].scriptName || '未命名';
        rules.splice(index, 1);
        state.customRenderRules = normalizeCustomRenderRules(rules);
        saveCustomRenderRules();
        updateRenderRulesSummary();
        if (!$('renderRuleEditSheet').hidden) closeRenderRuleEditor();
        toast(`已删除正则「${name}」`, 1800);
    }
    function openRenderRulesSheet() {
        closeProfileSheet();
        updateRenderRulesSummary();
        $('renderRulesMask').hidden = false;
        $('renderRulesSheet').hidden = false;
    }
    function closeRenderRulesSheet() {
        $('renderRulesMask').hidden = true;
        $('renderRulesSheet').hidden = true;
    }
    async function importRenderRulesFile(file) {
        if (!file) return;
        try {
            const raw = JSON.parse(await readFileText(file));
            const rules = normalizeCustomRenderRules(Array.isArray(raw) ? raw : (raw && Array.isArray(raw.rules) ? raw.rules : []));
            if (!rules.length) throw new Error('没有可用的 findRegex/replaceString 规则');
            const groupName = String(file.name || '导入规则').replace(/\.[^.]+$/, '').trim().slice(0, 36) || '导入规则';
            const gid = newRenderRuleGroupId();
            state.renderRuleGroups = [{ id: gid, name: groupName }];
            rules.forEach(r => { r.groupId = gid; });
            state.customRenderRules = rules;
            saveCustomRenderRules();
            saveRenderRuleGroups();
            updateRenderRulesSummary();
            toast(`已导入 ${rules.length} 条自定义渲染规则到分组「${groupName}」；开关规则即时生效`, 2600);
        } catch (e) {
            console.warn('自定义渲染规则导入失败', e);
            toast(`规则 JSON 无法导入：${e.message || '格式不对'}`, 3000);
        }
    }
    function clearCustomRenderRules() {
        state.customRenderRules = [];
        state.renderRuleGroups = [];
        state.collapsedRenderRuleGroups = [];
        saveCustomRenderRules();
        saveRenderRuleGroups();
        saveRenderRuleCollapsed();
        updateRenderRulesSummary();
        toast('已清空自定义渲染规则', 1800);
    }
    async function refreshShelf() {
        try {
            state.shelf = await shelfAll();
            sortShelfMetas();
            await syncShelfCovers();
            renderShelf();
        } catch (e) {
            console.error(e);
            toast('读取书架失败');
        }
    }
    function bindShelf() {
        $('shelfMenuImportBtn').addEventListener('click', openImportSheet);
        $('emptyImportBtn').addEventListener('click', openImportSheet);
        const toggleManage = () => {
            state.manageMode = !state.manageMode;
            state.manageSelected.clear();
            if (state.manageMode) {
                state.shelfQuery = '';
                if ($('shelfSearchPanel')) $('shelfSearchPanel').hidden = true;
                if ($('shelfSearchInput')) $('shelfSearchInput').value = '';
            }
            const batchBtn = $('batchDeleteBtn');
            if (batchBtn) { delete batchBtn.dataset.confirm; batchBtn.textContent = '删除所选'; }
            closeShelfMenu();
            closeShelfMenus();
            renderShelf();
        };
        $('shelfMenuManageBtn').addEventListener('click', toggleManage);
        $('shelfMenuBtn').addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            if ($('shelfMenu').hidden) openShelfMenu(); else closeShelfMenu();
        });
        $('shelfSearchBtn').addEventListener('click', openShelfSearch);
        $('shelfSearchClose').addEventListener('click', closeShelfSearch);
        $('continueReading')?.addEventListener('click', () => {
            const id = $('continueReading')?.dataset.bookId;
            if (id) openBook(id);
        });
        $('shelfSearchInput').addEventListener('input', e => {
            state.shelfQuery = e.target.value || '';
            renderShelf();
        });
        $('shelfMenuSortBtn').addEventListener('click', openSortSheet);
        $('shelfMenuNewGroupBtn').addEventListener('click', () => { closeShelfMenu(); openGroupSheet(); });
        $('sortClose').addEventListener('click', closeSortSheet);
        $('sortMask').addEventListener('click', closeSortSheet);
        $('sortOptions').addEventListener('click', e => {
            const btn = e.target.closest?.('.sort-option');
            if (btn && btn.dataset.sort) applyShelfSort(btn.dataset.sort);
        });
        $('groupTabs').addEventListener('click', e => {
            const btn = e.target.closest?.('.group-tab');
            if (!btn || !btn.dataset.groupFilter) return;
            state.shelfGroupFilter = btn.dataset.groupFilter;
            renderShelf();
        });
        $('batchGroupBtn').addEventListener('click', openGroupSheet);
        $('groupClose').addEventListener('click', closeGroupSheet);
        $('groupMask').addEventListener('click', closeGroupSheet);
        $('groupCancelBtn').addEventListener('click', closeGroupSheet);
        $('groupNameSaveBtn').addEventListener('click', () => { void saveGroupNameAction(); });
        $('groupNameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); void saveGroupNameAction(); }
        });
        $('groupUngroupBtn').addEventListener('click', () => { void assignSelectedToGroup(''); });
        $('groupList').addEventListener('click', e => {
            const rename = e.target.closest?.('[data-group-rename]');
            if (rename) {
                const g = state.groups.find(x => x.id === rename.dataset.groupRename);
                if (!g) return;
                groupEditingId = g.id;
                $('groupNameInput').value = g.name;
                renderGroupSheet();
                $('groupNameInput').focus();
                $('groupNameInput').select();
                return;
            }
            const del = e.target.closest?.('[data-group-delete]');
            if (del) { void deleteGroup(del.dataset.groupDelete); return; }
            const choose = e.target.closest?.('.group-choose-btn');
            if (choose && choose.dataset.groupId) { void assignSelectedToGroup(choose.dataset.groupId); }
        });
        $('profileBtn').addEventListener('click', openProfileSheet);
        $('profileClose').addEventListener('click', closeProfileSheet);
        $('profileMask').addEventListener('click', closeProfileSheet);
        $('profileCancelBtn').addEventListener('click', closeProfileSheet);
        $('profileSaveBtn').addEventListener('click', saveProfileSheet);
        $('profileNameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); saveProfileSheet(); }
        });
        $('profileAvatarChooseBtn').addEventListener('click', () => $('profileAvatarFile').click());
        $('profileAvatarFile').addEventListener('change', async e => {
            const file = (e.target.files || [])[0] || null;
            e.target.value = '';
            if (file) await installProfileAvatar(file);
        });
        $('profileAvatarRemoveBtn').addEventListener('click', () => { void removeProfileAvatar(); });
        $('batchDeleteBtn').addEventListener('click', async () => {
            const btn = $('batchDeleteBtn');
            if (!state.manageMode || !state.manageSelected.size) return;
            if (btn.dataset.confirm !== '1') {
                btn.dataset.confirm = '1';
                btn.textContent = `确认删除 ${state.manageSelected.size} 本？`;
                return;
            }
            const ids = Array.from(state.manageSelected);
            btn.disabled = true;
            for (const id of ids) await removeBook(id);
            state.shelf = state.shelf.filter(m => !ids.includes(m.id));
            state.manageSelected.clear();
            state.manageMode = false;
            delete btn.dataset.confirm;
            renderShelf();
            toast(`已移除 ${ids.length} 本书`);
        });
        $('bookGrid').addEventListener('click', async e => {
            const menuBtn = e.target.closest('.book-menu-btn');
            if (menuBtn) {
                e.stopPropagation();
                const id = menuBtn.dataset.bookMenu;
                const card = menuBtn.closest('.book-card');
                const menu = card && card.querySelector('.book-item-menu');
                if (!menu) return;
                const willOpen = menu.hidden;
                closeShelfMenus(id);
                menu.hidden = !willOpen;
                menuBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                return;
            }
            const actionBtn = e.target.closest('[data-book-action]');
            if (actionBtn) {
                e.stopPropagation();
                const id = actionBtn.dataset.id;
                const action = actionBtn.dataset.bookAction;
                if (action === 'cover') { closeShelfMenus(); openCoverPicker(id); return; }
                if (action === 'cover-clear') { closeShelfMenus(); await clearBookCover(id); return; }
                if (action === 'rename') { closeShelfMenus(); openRenameSheet(id); return; }
                if (action === 'group') { closeShelfMenus(); openGroupSheetFor([id]); return; }
                if (action === 'export') { closeShelfMenus(); await exportSingleBook(id); return; }
                if (action === 'export-txt') { closeShelfMenus(); await exportSingleBookText(id); return; }
                if (action !== 'delete') return;
                if (actionBtn.dataset.confirm === '1') {
                    const meta = state.shelf.find(m => m.id === id);
                    closeShelfMenus();
                    await removeBook(id);
                    state.shelf = state.shelf.filter(m => m.id !== id);
                    delete state.bookCovers[id];
                    if (!state.shelf.length) state.manageMode = false;
                    renderShelf();
                    toast(`已移除《${meta?.title || '这本书'}》`);
                } else {
                    document.querySelectorAll('.book-menu-item.confirming').forEach(b => { b.classList.remove('confirming'); b.textContent = '删除'; delete b.dataset.confirm; });
                    actionBtn.dataset.confirm = '1';
                    actionBtn.classList.add('confirming');
                    actionBtn.textContent = '确认删除？';
                    setTimeout(() => {
                        if (actionBtn.isConnected && actionBtn.dataset.confirm === '1') {
                            actionBtn.classList.remove('confirming');
                            actionBtn.textContent = '删除';
                            delete actionBtn.dataset.confirm;
                        }
                    }, 2600);
                }
                return;
            }
            if (e.target.closest('.book-item-menu')) return;
            closeShelfMenus();
            const card = e.target.closest('.book-card');
            if (!card) return;
            if (state.manageMode) {
                const id = card.dataset.id;
                if (state.manageSelected.has(id)) state.manageSelected.delete(id); else state.manageSelected.add(id);
                const batchBtn = $('batchDeleteBtn');
                if (batchBtn) { delete batchBtn.dataset.confirm; batchBtn.textContent = '删除所选'; }
                renderShelf();
                return;
            }
            openBook(card.dataset.id);
        });
        $('bookGrid').addEventListener('keydown', e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const card = e.target.closest?.('.book-card');
            if (!card) return;
            e.preventDefault();
            if (state.manageMode) {
                const id = card.dataset.id;
                if (state.manageSelected.has(id)) state.manageSelected.delete(id); else state.manageSelected.add(id);
                renderShelf();
                return;
            }
            openBook(card.dataset.id);
        });
        document.addEventListener('click', e => {
            if (!e.target.closest?.('.book-item-menu, .book-menu-btn')) closeShelfMenus();
            if (!e.target.closest?.('#shelfMenu, #shelfMenuBtn')) closeShelfMenu();
        });
        $('coverFileInput').addEventListener('change', async e => {
            const file = (e.target.files || [])[0] || null;
            const id = coverUploadBookId;
            e.target.value = '';
            coverUploadBookId = '';
            if (file && id) await installBookCover(id, file);
        });
        $('renameClose').addEventListener('click', closeRenameSheet);
        $('renameCancel').addEventListener('click', closeRenameSheet);
        $('renameMask').addEventListener('click', closeRenameSheet);
        $('renameSave').addEventListener('click', () => { void saveRenameSheet(); });
        $('renameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); void saveRenameSheet(); }
        });
        $('profileFilterBtn').addEventListener('click', () => { closeProfileSheet(); openFilterSheet(); });
        $('profileRenderRulesBtn').addEventListener('click', openRenderRulesSheet);
        $('profileChapterTitleRuleBtn').addEventListener('click', openChapterTitleRuleSheet);
        $('chapterTitleRuleClose').addEventListener('click', closeChapterTitleRuleSheet);
        $('chapterTitleRuleCancelBtn').addEventListener('click', closeChapterTitleRuleSheet);
        $('chapterTitleRuleMask').addEventListener('click', closeChapterTitleRuleSheet);
        $('chapterTitleRuleSaveBtn').addEventListener('click', saveChapterTitleRuleSheet);
        $('chapterTitleRuleResetBtn').addEventListener('click', () => {
            $('chapterTitleRegexInput').value = DEFAULT_CHAPTER_TITLE_REGEX;
            $('chapterTitleRuleError').hidden = true;
        });
        $('chapterTitleRegexInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); saveChapterTitleRuleSheet(); }
        });
        $('renderRulesClose').addEventListener('click', closeRenderRulesSheet);
        $('renderRulesDoneBtn').addEventListener('click', closeRenderRulesSheet);
        $('renderRulesMask').addEventListener('click', closeRenderRulesSheet);
        $('renderRulesImportBtn').addEventListener('click', () => $('renderRulesFileInput').click());
        $('renderRulesFileInput').addEventListener('change', async e => {
            const file = (e.target.files || [])[0] || null;
            e.target.value = '';
            if (file) await importRenderRulesFile(file);
        });
        $('renderRulesClearBtn').addEventListener('click', clearCustomRenderRules);
        $('renderRulesAddBtn').addEventListener('click', () => openRenderRuleEditor(-1));
        $('renderRulesList').addEventListener('click', e => {
            const groupToggle = e.target.closest?.('[data-render-rule-group-toggle]');
            if (groupToggle) {
                const id = groupToggle.dataset.renderRuleGroupToggle;
                const set = new Set(state.collapsedRenderRuleGroups || []);
                if (set.has(id)) set.delete(id); else set.add(id);
                state.collapsedRenderRuleGroups = Array.from(set);
                saveRenderRuleCollapsed();
                updateRenderRulesSummary();
                return;
            }
            const edit = e.target.closest?.('[data-render-rule-edit]');
            if (edit) { openRenderRuleEditor(Number(edit.dataset.renderRuleEdit)); return; }
            const del = e.target.closest?.('[data-render-rule-delete]');
            if (del) deleteRenderRule(Number(del.dataset.renderRuleDelete));
        });
        $('renderRulesList').addEventListener('change', e => {
            const cb = e.target.closest?.('[data-render-rule-enabled]');
            if (!cb) return;
            const idx = Number(cb.dataset.renderRuleEnabled);
            const rules = getCustomRenderRules().slice();
            if (!rules[idx]) return;
            rules[idx] = { ...rules[idx], disabled: !cb.checked };
            state.customRenderRules = normalizeCustomRenderRules(rules);
            saveCustomRenderRules();
            updateRenderRulesSummary();
            toast(`已${cb.checked ? '启用' : '停用'}正则「${rules[idx].scriptName || '未命名'}」`, 1700);
        });
        $('renderRuleEditClose').addEventListener('click', closeRenderRuleEditor);
        $('renderRuleCancelBtn').addEventListener('click', closeRenderRuleEditor);
        $('renderRuleEditMask').addEventListener('click', closeRenderRuleEditor);
        $('renderRuleSaveBtn').addEventListener('click', saveRenderRuleEditor);
        $('renderRuleTestBtn').addEventListener('click', runRenderRuleTest);
        $('renderRuleGroupSelect').addEventListener('change', () => {
            const isNew = $('renderRuleGroupSelect').value === '__new__';
            $('renderRuleNewGroupInput').hidden = !isNew;
            if (isNew && !$('renderRuleNewGroupInput').value.trim()) $('renderRuleNewGroupInput').value = '手动规则';
        });
        $('renderRuleDeleteBtn').addEventListener('click', () => deleteRenderRule(renderRuleEditIndex));
        $('filterClose').addEventListener('click', closeFilterSheet);
        $('filterMask').addEventListener('click', closeFilterSheet);
        $('filterCancelBtn').addEventListener('click', () => {
            if (filterEditingIndex >= 0) { resetFilterEditor(); renderFilterRulesList(); }
            else closeFilterSheet();
        });
        $('filterSaveBtn').addEventListener('click', saveFilterSheet);
        $('filterRegexInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); saveFilterSheet(); }
        });
        $('filterClearBtn').addEventListener('click', () => {
            if (!loadStatusFilterRules().length) return;
            try { saveStatusFilterRules([]); } catch (e) { toast('过滤规则保存失败'); return; }
            resetFilterEditor();
            renderFilterRulesList();
            toast('已清空全部过滤规则', 1800);
        });
        $('filterRulesList').addEventListener('change', e => {
            const cb = e.target.closest?.('[data-filter-rule-enabled]');
            if (!cb) return;
            const rules = loadStatusFilterRules();
            const idx = Number(cb.dataset.filterRuleEnabled);
            if (!rules[idx]) return;
            rules[idx].disabled = !cb.checked;
            try { saveStatusFilterRules(rules); } catch (e) { toast('过滤规则保存失败'); return; }
            renderFilterRulesList();
            toast(`已${cb.checked ? '启用' : '停用'}过滤规则`, 1600);
        });
        $('filterRulesList').addEventListener('click', e => {
            const edit = e.target.closest?.('[data-filter-rule-edit]');
            if (edit) { startFilterRuleEdit(Number(edit.dataset.filterRuleEdit)); return; }
            const del = e.target.closest?.('[data-filter-rule-delete]');
            if (!del) return;
            const rules = loadStatusFilterRules();
            const idx = Number(del.dataset.filterRuleDelete);
            if (!rules[idx]) return;
            rules.splice(idx, 1);
            try { saveStatusFilterRules(rules); } catch (e) { toast('过滤规则保存失败'); return; }
            if (filterEditingIndex === idx) resetFilterEditor();
            else if (filterEditingIndex > idx) filterEditingIndex--;
            renderFilterRulesList();
            toast('已删除过滤规则', 1600);
        });
    }

    /* ───────────────────────── 书格式 ───────────────────────── */
    const BLOCK_TYPES = ['p', 'h', 'q', 'u', 'code', 'hr', 'card', 'html'];
