    /* ───────────────────────── 书架 ───────────────────────── */
    function coverColors(id) {
        const h = hashStr(String(id)) % 360;
        return { h1: h, h2: (h + 26) % 360 };
    }
    function loadProfileSettings() {
        try {
            const raw = JSON.parse(kvGet(LS_PROFILE) || '{}');
            state.profile.name = String(raw && raw.name || '').trim().slice(0, 24);
        } catch (e) { state.profile.name = ''; }
    }
    function saveProfileSettings() {
        kvSet(LS_PROFILE, JSON.stringify({ name: state.profile.name || '' }), '设置中心');
    }
    function updateProfileUI() {
        const name = String(state.profile.name || '').trim();
        const fallback = name ? Array.from(name)[0] : '我';
        const avatarUrl = state.profile.avatarUrl || '';
        // 首页标题：有昵称显示「昵称 书架」，没有昵称就保持默认的「尺素 书架」
        const brandName = $('shelfBrandName');
        if (brandName) brandName.textContent = name || '尺素';
        for (const [imgId, fallbackId] of [['profileAvatarImg', 'profileAvatarFallback'], ['profileAvatarPreviewImg', 'profileAvatarPreviewFallback']]) {
            const img = $(imgId), fb = $(fallbackId);
            if (!img || !fb) continue;
            if (avatarUrl) { img.src = avatarUrl; img.hidden = false; fb.hidden = true; }
            else { img.hidden = true; img.removeAttribute('src'); fb.hidden = false; }
            fb.textContent = fallback;
        }
        if ($('profileAvatarRemoveBtn')) $('profileAvatarRemoveBtn').hidden = !avatarUrl;
        if ($('profileBtn')) $('profileBtn').setAttribute('aria-label', name ? `设置中心：${name}` : '设置中心');
    }
    async function loadProfileAvatar() {
        try {
            const rec = await assetGet('profileAvatar');
            if (rec && rec.blob) {
                if (state.profile.avatarUrl) URL.revokeObjectURL(state.profile.avatarUrl);
                state.profile.avatarUrl = URL.createObjectURL(rec.blob);
            }
        } catch (e) { console.warn('读取头像失败', e); }
        updateProfileUI();
    }
    function openProfileSheet() {
        closeShelfMenu();
        closeShelfMenus();
        $('profileNameInput').value = state.profile.name || '';
        updateProfileUI();
        $('profileMask').hidden = false;
        $('profileSheet').hidden = false;
    }
    function closeProfileSheet() {
        $('profileMask').hidden = true;
        $('profileSheet').hidden = true;
    }
    function saveProfileSheet() {
        state.profile.name = String($('profileNameInput').value || '').trim().slice(0, 24);
        saveProfileSettings();
        updateProfileUI();
        closeProfileSheet();
        toast(state.profile.name ? `你好，${state.profile.name}` : '已保存设置', 1800);
    }
    async function installProfileAvatar(file) {
        if (!file || !state.db) return;
        if (!String(file.type || '').startsWith('image/')) { toast('请选择一张图片作为头像（JPG / PNG / WebP 等）', 2600); return; }
        if (file.size > 20 * 1024 * 1024) { toast('头像图片太大了（上限 20 MB）', 2600); return; }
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
            await assetPut({ id: 'profileAvatar', name: file.name || '头像', type: file.type, size: file.size, blob, updatedAt: Date.now() });
        } catch (e) {
            URL.revokeObjectURL(url);
            console.warn('头像保存失败', e);
            toast('头像保存失败，可能是本地存储空间不够');
            return;
        }
        if (state.profile.avatarUrl) URL.revokeObjectURL(state.profile.avatarUrl);
        state.profile.avatarUrl = url;
        updateProfileUI();
        toast('头像已换好', 1800);
    }
    async function removeProfileAvatar() {
        if (!state.db) return;
        try { await assetDelete('profileAvatar'); } catch (e) { console.warn('头像删除失败', e); toast('移除头像失败'); return; }
        if (state.profile.avatarUrl) URL.revokeObjectURL(state.profile.avatarUrl);
        state.profile.avatarUrl = '';
        updateProfileUI();
        toast('已移除头像', 1600);
    }
    const SHELF_SORT_LABELS = { recent: '最近阅读', added: '最近导入', title: '书名', author: '作者' };
    function loadShelfSort() {
        try {
            const raw = kvGet(LS_SHELF_SORT) || 'recent';
            state.shelfSort = Object.prototype.hasOwnProperty.call(SHELF_SORT_LABELS, raw) ? raw : 'recent';
        } catch (e) { state.shelfSort = 'recent'; }
    }
    function sortShelfMetas() {
        const mode = state.shelfSort || 'recent';
        const added = (a, b) => (b.addedAt || 0) - (a.addedAt || 0);
        state.shelf.sort((a, b) => {
            if (mode === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN') || added(a, b);
            if (mode === 'author') return String(a.author || '').localeCompare(String(b.author || ''), 'zh-CN') || String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN') || added(a, b);
            if (mode === 'added') return added(a, b);
            const pa = loadProgress(a.id), pb = loadProgress(b.id);
            return ((pb && pb.updated) || b.addedAt || 0) - ((pa && pa.updated) || a.addedAt || 0) || added(a, b);
        });
    }
    function openShelfMenu() {
        closeShelfMenus();
        $('shelfMenu').hidden = false;
        $('shelfMenuBtn').setAttribute('aria-expanded', 'true');
        if ($('shelfMenuManageBtn')) $('shelfMenuManageBtn').textContent = state.manageMode ? '退出批量管理' : '批量管理';
    }
    function closeShelfMenu() {
        if (!$('shelfMenu')) return;
        $('shelfMenu').hidden = true;
        $('shelfMenuBtn').setAttribute('aria-expanded', 'false');
    }
    function syncSortOptions() {
        document.querySelectorAll('#sortOptions .sort-option').forEach(btn => {
            const on = btn.dataset.sort === (state.shelfSort || 'recent');
            btn.classList.toggle('is-on', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }
    function openSortSheet() {
        closeShelfMenu();
        syncSortOptions();
        $('sortMask').hidden = false;
        $('sortSheet').hidden = false;
    }
    function closeSortSheet() {
        $('sortMask').hidden = true;
        $('sortSheet').hidden = true;
    }
    function applyShelfSort(mode) {
        if (!Object.prototype.hasOwnProperty.call(SHELF_SORT_LABELS, mode)) return;
        state.shelfSort = mode;
        kvSet(LS_SHELF_SORT, mode, '书架排序');
        sortShelfMetas();
        closeSortSheet();
        renderShelf();
        toast(`书架已按${SHELF_SORT_LABELS[mode]}排序`, 1700);
    }
    function openShelfSearch() {
        closeShelfMenu();
        closeShelfMenus();
        $('shelfSearchPanel').hidden = false;
        $('shelfSearchInput').value = state.shelfQuery || '';
        setTimeout(() => { try { $('shelfSearchInput').focus(); } catch (e) { /* ignore */ } }, 80);
    }
    function closeShelfSearch() {
        state.shelfQuery = '';
        if ($('shelfSearchInput')) $('shelfSearchInput').value = '';
        if ($('shelfSearchPanel')) $('shelfSearchPanel').hidden = true;
        renderShelf();
    }
    function loadGroups() {
        try {
            const raw = JSON.parse(kvGet(LS_GROUPS) || '[]');
            state.groups = Array.isArray(raw) ? raw.filter(g => g && typeof g.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(g.id) && typeof g.name === 'string' && g.name.trim()).map(g => ({ id: g.id, name: g.name.trim().slice(0, 30) })).slice(0, 100) : [];
        } catch (e) { state.groups = []; }
    }
    function saveGroups() {
        kvSet(LS_GROUPS, JSON.stringify(state.groups || []), '书架分组');
    }
    function newGroupId() {
        return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    function groupNameTaken(name, exceptId = '') {
        const low = String(name || '').trim().toLowerCase();
        return state.groups.some(g => g.id !== exceptId && g.name.trim().toLowerCase() === low);
    }
    async function setBooksGroup(ids, groupId) {
        for (const id of ids) {
            const book = await bookGet(id);
            if (!book) continue;
            if (groupId) book.groupId = groupId; else delete book.groupId;
            await saveBook(book, { keepAddedAt: true });
            const meta = state.shelf.find(m => m.id === id);
            if (meta) { if (groupId) meta.groupId = groupId; else delete meta.groupId; }
        }
    }
    function renderGroupTabs() {
        const nav = $('groupTabs');
        if (!nav) return;
        nav.replaceChildren();
        if (!state.groups.length) { nav.hidden = true; return; }
        nav.hidden = false;
        const active = state.shelfGroupFilter || 'all';
        const add = (id, name, count) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'group-tab' + (active === id ? ' is-on' : '');
            btn.dataset.groupFilter = id;
            btn.textContent = name;
            const c = document.createElement('span');
            c.className = 'group-tab-count';
            c.textContent = String(count);
            btn.appendChild(c);
            nav.appendChild(btn);
        };
        add('all', '全部', state.shelf.length);
        for (const g of state.groups) add(g.id, g.name, state.shelf.filter(m => m.groupId === g.id).length);
        add('ungrouped', '未分组', state.shelf.filter(m => !m.groupId || !state.groups.some(g => g.id === m.groupId)).length);
    }
    function renderGroupSheet() {
        const list = $('groupList');
        if (!list) return;
        const selected = groupTargetCount();
        $('groupSelectedInfo').textContent = selected ? `已选 ${selected} 本 · 点下方分组即可移入` : '还没有勾选书。可以先新建、改名或删除分组；在书架勾选书后再回来移入。';
        $('groupNameSaveBtn').textContent = groupEditingId ? '保存名称' : (selected ? '新建并移入' : '新建分组');
        $('groupNameInput').placeholder = groupEditingId ? '输入新的分组名称' : '新分组名称';
        $('groupUngroupBtn').disabled = selected === 0;
        list.replaceChildren();
        if (!state.groups.length) {
            const empty = document.createElement('div');
            empty.className = 'group-empty';
            empty.textContent = '还没有分组。给书架起个名字，比如「慢慢读」。';
            list.appendChild(empty);
            return;
        }
        for (const g of state.groups) {
            const row = document.createElement('div');
            row.className = 'group-row' + (g.id === groupEditingId ? ' is-editing' : '');
            const choose = document.createElement('button');
            choose.type = 'button';
            choose.className = 'group-choose-btn';
            choose.dataset.groupId = g.id;
            choose.setAttribute('aria-label', `移入分组 ${g.name}`);
            const mark = document.createElement('span');
            mark.className = 'group-mark';
            mark.setAttribute('aria-hidden', 'true');
            mark.textContent = Array.from(g.name || '组')[0] || '组';
            const info = document.createElement('span');
            info.className = 'group-row-info';
            const nm = document.createElement('span');
            nm.className = 'group-row-name';
            nm.textContent = g.name;
            const ct = document.createElement('span');
            ct.className = 'group-count';
            ct.textContent = `${state.shelf.filter(m => m.groupId === g.id).length} 本`;
            info.append(nm, ct);
            choose.append(mark, info);
            const actions = document.createElement('span');
            actions.className = 'group-row-actions';
            const rename = document.createElement('button');
            rename.type = 'button';
            rename.className = 'group-rename-btn';
            rename.dataset.groupRename = g.id;
            rename.textContent = '改名';
            rename.setAttribute('aria-label', `重命名分组 ${g.name}`);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'group-delete-btn';
            del.dataset.groupDelete = g.id;
            del.textContent = '删除';
            del.setAttribute('aria-label', `删除分组 ${g.name}`);
            actions.append(rename, del);
            row.append(choose, actions);
            list.appendChild(row);
        }
    }
    function openGroupSheet() {
        groupBookTargets = [];
        openGroupSheetFor([]);
    }
    function openGroupSheetFor(bookIds) {
        closeShelfMenu();
        closeShelfMenus();
        groupBookTargets = Array.isArray(bookIds) ? bookIds.filter(id => typeof id === 'string' && id) : [];
        groupEditingId = '';
        $('groupNameInput').value = '';
        renderGroupSheet();
        $('groupMask').hidden = false;
        $('groupSheet').hidden = false;
    }
    function closeGroupSheet() {
        $('groupMask').hidden = true;
        $('groupSheet').hidden = true;
        groupEditingId = '';
        groupBookTargets = [];
        $('groupNameInput').value = '';
    }
    function groupTargetCount() {
        return groupBookTargets.length || (state.manageSelected ? state.manageSelected.size : 0);
    }
    function groupTargetIds() {
        return groupBookTargets.length ? groupBookTargets.slice() : Array.from(state.manageSelected || []);
    }
    async function assignSelectedToGroup(groupId) {
        const ids = groupTargetIds();
        if (!ids.length) { toast('先在管理里勾选要移动的书', 2000); return false; }
        await setBooksGroup(ids, groupId || '');
        groupBookTargets = [];
        state.manageSelected.clear();
        state.manageMode = false;
        state.shelfQuery = '';
        if ($('shelfSearchPanel')) $('shelfSearchPanel').hidden = true;
        if ($('shelfSearchInput')) $('shelfSearchInput').value = '';
        state.shelfGroupFilter = groupId || 'ungrouped';
        closeGroupSheet();
        renderShelf();
        const g = state.groups.find(x => x.id === groupId);
        toast(groupId ? `已移动 ${ids.length} 本到「${g ? g.name : '分组'}」` : `已移出 ${ids.length} 本到未分组`, 2000);
        return true;
    }
    async function saveGroupNameAction() {
        const name = String($('groupNameInput').value || '').replace(/\s+/g, ' ').trim().slice(0, 30);
        if (!name) { toast('分组名不能为空', 1800); return; }
        if (groupEditingId) {
            const g = state.groups.find(x => x.id === groupEditingId);
            if (!g) { groupEditingId = ''; renderGroupSheet(); return; }
            if (groupNameTaken(name, g.id)) { toast('已经有同名分组', 1800); return; }
            g.name = name;
            saveGroups();
            groupEditingId = '';
            $('groupNameInput').value = '';
            renderGroupSheet();
            renderShelf();
            toast('分组已改名', 1600);
            return;
        }
        if (groupNameTaken(name)) { toast('已经有同名分组', 1800); return; }
        const g = { id: newGroupId(), name };
        state.groups.push(g);
        saveGroups();
        if (groupTargetCount()) { await assignSelectedToGroup(g.id); return; }
        $('groupNameInput').value = '';
        renderGroupSheet();
        renderShelf();
        toast(`已新建分组「${name}」`, 1800);
    }
    async function deleteGroup(id) {
        const g = state.groups.find(x => x.id === id);
        if (!g) return;
        const ids = state.shelf.filter(m => m.groupId === id).map(m => m.id);
        if (ids.length) await setBooksGroup(ids, '');
        state.groups = state.groups.filter(x => x.id !== id);
        saveGroups();
        if (state.shelfGroupFilter === id) state.shelfGroupFilter = 'all';
        if (groupEditingId === id) { groupEditingId = ''; $('groupNameInput').value = ''; }
        renderGroupSheet();
        renderShelf();
        toast(`已删除分组「${g.name}」，书回到未分组`, 2200);
    }
    function shelfProgressPercent(meta, progress) {
        if (!progress) return 0;
        return Math.min(100, Math.floor(((progress.chapter + (progress.ratio || 0)) / Math.max(1, meta.chapterCount)) * 100));
    }

    function renderShelf() {
        const grid = $('bookGrid');
        const empty = $('shelfEmpty');
        const allMetas = state.shelf;
        if (state.shelfGroupFilter !== 'all' && state.shelfGroupFilter !== 'ungrouped' && !state.groups.some(g => g.id === state.shelfGroupFilter)) state.shelfGroupFilter = 'all';
        const groupFilter = state.shelfGroupFilter || 'all';
        const grouped = groupFilter === 'ungrouped' ? allMetas.filter(m => !m.groupId || !state.groups.some(g => g.id === m.groupId)) : (groupFilter === 'all' ? allMetas : allMetas.filter(m => m.groupId === groupFilter));
        const rawQuery = String(state.shelfQuery || '').trim();
        const query = rawQuery.toLowerCase();
        const metas = query ? grouped.filter(m => `${m.title || ''}\n${m.author || ''}`.toLowerCase().includes(query)) : grouped;
        $('shelfSub').textContent = query ? (metas.length ? `找到 ${metas.length} 本 · ${rawQuery}` : '搜索书架') : (allMetas.length ? `${metas.length} 本藏书 · 离线阅读` : '离线阅读 · 把聊天读成长信');
        document.body.classList.toggle('managing', state.manageMode);
        const manageSelected = state.manageSelected || (state.manageSelected = new Set());
        const batchBtn = $('batchDeleteBtn');
        if (batchBtn) {
            batchBtn.hidden = !state.manageMode;
            batchBtn.disabled = manageSelected.size === 0;
            if (!state.manageMode) { batchBtn.textContent = '删除所选'; delete batchBtn.dataset.confirm; }
            else if (batchBtn.dataset.confirm !== '1') batchBtn.textContent = manageSelected.size ? `删除所选 (${manageSelected.size})` : '删除所选';
        }
        if ($('shelfSearchBtn')) $('shelfSearchBtn').hidden = state.manageMode;
        if ($('batchGroupBtn')) $('batchGroupBtn').hidden = !state.manageMode;
        if ($('shelfMenuManageBtn')) $('shelfMenuManageBtn').textContent = state.manageMode ? '退出批量管理' : '批量管理';
        empty.hidden = allMetas.length > 0 || Boolean(query);
        const groupEmpty = !query && groupFilter !== 'all' && allMetas.length > 0 && grouped.length === 0;
        const noResults = (query && allMetas.length > 0 && metas.length === 0) || groupEmpty;
        $('shelfSearchEmpty').hidden = !noResults;
        $('shelfSearchEmpty').textContent = groupEmpty ? '这个分组还没有书' : '没有找到匹配的书';
        renderGroupTabs();
        $('shelfTip').hidden = metas.length === 0;
        const progressById = new Map();
        const progressOf = meta => {
            if (!progressById.has(meta.id)) progressById.set(meta.id, loadProgress(meta.id));
            return progressById.get(meta.id);
        };
        let continueBook = null;
        if (!state.manageMode && !query) {
            for (const meta of metas) {
                const progress = progressOf(meta);
                if (!progress || !progress.updated) continue;
                if (!continueBook || progress.updated > continueBook.progress.updated) continueBook = { meta, progress };
            }
        }
        const continueEl = $('continueReading');
        if (continueEl) {
            if (!continueBook) {
                continueEl.hidden = true;
            } else {
                const total = Math.max(1, Number(continueBook.meta.chapterCount) || 1);
                const percent = shelfProgressPercent(continueBook.meta, continueBook.progress);
                const chapterNo = Math.min(total, Math.max(1, continueBook.progress.chapter + 1));
                continueEl.dataset.bookId = continueBook.meta.id;
                continueEl.hidden = false;
                $('continueTitle').textContent = continueBook.meta.title || '未命名';
                $('continueMeta').textContent = percent >= 100
                    ? `已读完 · 共 ${total} 章`
                    : `第 ${chapterNo} / ${total} 章 · 已读 ${percent}%`;
                $('continueFill').style.width = percent + '%';
            }
        }
        grid.replaceChildren();
        const frag = document.createDocumentFragment();
        metas.forEach((meta, index) => {
            const card = document.createElement('article');
            card.className = 'book-card';
            card.tabIndex = 0;
            card.setAttribute('role', 'button');
            card.dataset.id = meta.id;
            if (state.manageMode && manageSelected.has(meta.id)) card.classList.add('is-selected');
            card.style.animationDelay = Math.min(index, 12) * 32 + 'ms';
            const colors = coverColors(meta.id);
            card.style.setProperty('--h1', String(colors.h1));
            card.style.setProperty('--h2', String(colors.h2));

            const cover = document.createElement('div');
            cover.className = 'book-cover';
            const coverUrl = state.bookCovers && state.bookCovers[meta.id];
            if (coverUrl) {
                cover.classList.add('has-custom-cover');
                const img = document.createElement('img');
                img.className = 'book-cover-img';
                img.src = coverUrl;
                img.alt = '';
                cover.appendChild(img);
            } else {
                const kicker = document.createElement('div');
                kicker.className = 'cover-kicker';
                kicker.textContent = 'CHISU · NOVEL';
                const title = document.createElement('div');
                title.className = 'cover-title';
                title.textContent = meta.title || '未命名';
                cover.append(kicker, title);
                const author = document.createElement('div');
                author.className = 'cover-author';
                author.textContent = (meta.author || '佚名') + ' 著';
                cover.appendChild(author);
            }

            const info = document.createElement('div');
            info.className = 'book-meta';
            const titleRow = document.createElement('div');
            titleRow.className = 'book-title-row';
            const t2 = document.createElement('div');
            t2.className = 'book-title';
            t2.textContent = meta.title || '未命名';
            const menuBtn = document.createElement('button');
            menuBtn.type = 'button';
            menuBtn.className = 'book-menu-btn';
            menuBtn.dataset.bookMenu = meta.id;
            menuBtn.setAttribute('aria-label', `《${meta.title || '未命名'}》的更多操作`);
            menuBtn.setAttribute('aria-haspopup', 'menu');
            menuBtn.setAttribute('aria-expanded', 'false');
            menuBtn.textContent = '⋮';
            titleRow.append(t2, menuBtn);
            const prog = document.createElement('div');
            prog.className = 'book-progress';
            const p = progressOf(meta);
            const pct = shelfProgressPercent(meta, p);
            const st = document.createElement('span');
            st.className = 'state' + (p ? '' : ' idle');
            st.textContent = p ? (pct >= 100 ? '已读完' : `已读 ${pct}%`) : '未开始';
            const dot = document.createElement('span');
            dot.className = 'dot';
            const au = document.createElement('span');
            au.className = 'person';
            au.textContent = meta.author || '佚名';
            prog.append(st, dot, au);
            const menu = document.createElement('div');
            menu.className = 'book-item-menu';
            menu.dataset.menuFor = meta.id;
            menu.setAttribute('role', 'menu');
            menu.hidden = true;
            const menuItem = (action, label) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'book-menu-item';
                b.dataset.bookAction = action;
                b.dataset.id = meta.id;
                b.setAttribute('role', 'menuitem');
                b.textContent = label;
                menu.appendChild(b);
            };
            menuItem('rename', '重命名');
            menuItem('group', '移入分组');
            menuItem('cover', coverUrl ? '更换封面' : '上传封面');
            if (coverUrl) menuItem('cover-clear', '恢复默认封面');
            menuItem('export', '导出这本书');
            menuItem('export-txt', '导出 TXT');
            menuItem('delete', '删除');
            info.append(titleRow, prog, menu);
            const check = document.createElement('span');
            check.className = 'book-check';
            check.setAttribute('aria-hidden', 'true');
            check.textContent = '✓';
            card.append(cover, info, check);
            frag.appendChild(card);
        });
        grid.appendChild(frag);
    }
    async function syncShelfCovers() {
        if (!state.db) return;
        const ids = new Set(state.shelf.map(m => m.id));
        for (const id of Object.keys(state.bookCovers || {})) {
            if (ids.has(id)) continue;
            if (state.bookCovers[id]) URL.revokeObjectURL(state.bookCovers[id]);
            delete state.bookCovers[id];
        }
        for (const meta of state.shelf) {
            if (Object.prototype.hasOwnProperty.call(state.bookCovers, meta.id)) continue;
            try {
                const rec = await assetGet('cover:' + meta.id);
                state.bookCovers[meta.id] = rec && rec.blob ? URL.createObjectURL(rec.blob) : '';
            } catch (e) { state.bookCovers[meta.id] = ''; }
        }
    }
