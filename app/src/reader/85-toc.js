    async function openBook(id) {
        let book = null;
        try { book = await bookGet(id); } catch (e) { console.warn(e); }
        if (!book) { toast('没有找到这本书，可能已被移除'); await refreshShelf(); return; }
        if (migrateLegacyMessageIds(book)) {
            try { await saveBook(book, { keepAddedAt: true }); } catch (e) { console.warn('旧书用户消息编号保存失败', e); }
        }
        // v1.2.6：每次打开书都按当前启用的自定义渲染规则重建（规则没变时签名相同直接跳过）。
        // 关掉规则 → 重建回原文 base 块；没有原文快照的书保持原样，不再弹提示。
        try {
            if (applyRenderRulesToBook(book)) await saveBook(book, { keepAddedAt: true });
        } catch (e) { console.warn('自定义渲染规则动态应用失败', e); }
        state.session += 1;
        state.animating = false;
        state.merging = false;
        gesture = null;
        clearPageTransients();
        clearSlideNeighbors();
        state.book = book;
        const p = loadProgress(id);
        const startChapter = p ? clamp(p.chapter, 0, book.chapters.length - 1) : 0;
        const restoreRatio = p ? clamp(p.ratio, 0, 1) : 0;
        state.mergeMode = false;
        state.mergeSelected.clear();
        closeSettings();
        closeToc();
        $('versionsMask').hidden = true;
        $('versionsSheet').hidden = true;
        closeAnnotationSheet();
        closeEditSheet();
        closeEditPageSheet();
        hideSearchSheet();
        closeReaderMenu();
        dismissSelection();
        $('shelfView').hidden = true;
        $('readerView').hidden = false;
        setChromeVisible(false);
        setNativeImmersive(true);
        document.body.classList.add('is-reading');
        syncNativeReadingFlags();
        $('readerBookTitle').textContent = book.title || '未命名';
        state.bookmarks = loadBookmarks(id).filter(b => b.chapter >= 0 && b.chapter < book.chapters.length);
        updateCornerClock();
        refreshBattery();
        renderChapter(startChapter, { restoreRatio, animateDir: '' });
    }
    function closeReader() {
        if (!state.book) { return; }
        saveProgressNow();
        clearTimeout(state.progressTimer);
        state.session += 1;
        state.animating = false;
        state.merging = false;
        gesture = null;
        clearPageTransients();
        clearSlideNeighbors();
        setNativeImmersive(false);
        $('tocMask').hidden = true;
        $('tocDrawer').hidden = true;
        $('settingsMask').hidden = true;
        $('settingsSheet').hidden = true;
        $('versionsMask').hidden = true;
        $('versionsSheet').hidden = true;
        closeAnnotationSheet();
        closeEditSheet();
        closeEditPageSheet();
        hideSearchSheet();
        closeReaderMenu();
        dismissSelection();
        $('readerView').hidden = true;
        $('shelfView').hidden = false;
        document.body.classList.remove('is-reading');
        state.bookmarks = [];
        updateBookmarkUI();
        state.book = null;
        syncNativeReadingFlags();
        state.chapter = 0;
        state.page = 0;
        state.pageCount = 1;
        state.pageWidth = 0;
        state.mergeMode = false;
        state.mergeSelected.clear();
        setChromeVisible(false);
        refreshShelf();
        $('shelfView').scrollTop = 0;
    }

    /* ───────────────────────── 目录 ───────────────────────── */
    function closeTocItemMenu() {
        const menu = $('tocItemMenu');
        if (menu) menu.hidden = true;
        const anchor = tocMenuAnchor;
        if (anchor && anchor.isConnected) anchor.setAttribute('aria-expanded', 'false');
        tocMenuAnchor = null;
        tocMenuItemIndex = -1;
    }
    function openTocItemMenu(idx, anchor) {
        if (!state.book || state.mergeMode || !anchor || !Number.isInteger(idx) || !state.book.chapters[idx]) return;
        if (tocMenuAnchor === anchor && !$('tocItemMenu').hidden) { closeTocItemMenu(); return; }
        closeTocItemMenu();
        tocMenuAnchor = anchor;
        tocMenuItemIndex = idx;
        const menu = $('tocItemMenu');
        const deleteAction = $('tocItemMenuDelete');
        deleteAction.disabled = state.book.chapters.length <= 1;
        deleteAction.title = deleteAction.disabled ? '至少保留一章' : '';
        menu.hidden = false;
        anchor.setAttribute('aria-expanded', 'true');
        const rect = anchor.getBoundingClientRect();
        const mw = menu.offsetWidth;
        const mh = menu.offsetHeight;
        const left = Math.max(8, Math.min(rect.right - mw, window.innerWidth - mw - 8));
        let top = rect.bottom + 4;
        if (top + mh > window.innerHeight - 8) top = Math.max(8, rect.top - mh - 4);
        menu.style.left = left + 'px';
        menu.style.top = top + 'px';
    }
    function renderToc() {
        if (!state.book) return;
        cancelTocLongPress();
        closeTocItemMenu();
        const book = state.book;
        const bookmarksTab = state.tocTab === 'bookmarks';
        if (bookmarksTab && state.mergeMode) {
            state.mergeMode = false;
            state.mergeSelected.clear();
        }
        $('tocBookTitle').textContent = book.title || '未命名';
        const chars = bookChaptersChars(book.chapters);
        $('tocCount').textContent = bookmarksTab
            ? (state.bookmarks.length ? `${state.bookmarks.length} 个书签` : '还没有书签')
            : (state.mergeMode ? `共 ${book.chapters.length} 章 · 点选章节后可合并或批量删除` : `${book.chapters.length} 章 · 约 ${formatCount(chars)} 字`);
        $('tocTabChapters').classList.toggle('is-on', !bookmarksTab);
        $('tocTabBookmarks').classList.toggle('is-on', bookmarksTab);
        $('tocTabChapters').setAttribute('aria-selected', bookmarksTab ? 'false' : 'true');
        $('tocTabBookmarks').setAttribute('aria-selected', bookmarksTab ? 'true' : 'false');
        $('tocTabBookmarkCount').textContent = state.bookmarks.length ? String(state.bookmarks.length) : '';
        $('tocTools').hidden = bookmarksTab;
        if ($('tocLongPressHint')) $('tocLongPressHint').hidden = bookmarksTab || state.mergeMode;
        $('tocList').hidden = bookmarksTab;
        $('tocMergeBtn').textContent = state.mergeMode ? '退出多选' : '多选';
        $('tocMergeBtn').classList.toggle('is-on', state.mergeMode);
        $('tocMergeHint').hidden = bookmarksTab || !state.mergeMode;
        $('tocMergeBar').hidden = bookmarksTab || !state.mergeMode;

        const list = $('tocList');
        list.replaceChildren();
        const frag = document.createDocumentFragment();
        book.chapters.forEach((ch, i) => {
            const row = document.createElement('li');
            row.className = 'toc-row';
            const btn = document.createElement('button');
            btn.type = 'button';
            const isSelected = state.mergeMode && state.mergeSelected.has(i);
            btn.className = 'toc-item' + (i === state.chapter ? ' is-active' : '') + (isSelected ? ' is-selected' : '');
            btn.dataset.chapter = String(i);
            btn.title = '长按可多选';
            if (state.mergeMode) {
                btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
                const check = document.createElement('span');
                check.className = 'toc-check';
                check.setAttribute('aria-hidden', 'true');
                check.textContent = '✓';
                btn.appendChild(check);
            }
            const idx = document.createElement('span');
            idx.className = 'idx';
            idx.textContent = String(getChapterDisplayNo(ch, i)).padStart(2, '0');
            const tt = document.createElement('span');
            tt.className = 'tt';
            tt.textContent = getChapterTitle(ch, i);
            const copy = document.createElement('span');
            copy.className = 'toc-item-copy';
            const meta = document.createElement('span');
            meta.className = 'toc-meta';
            const chars = bookChaptersChars([ch]);
            meta.textContent = `${formatCount(chars)}字` + (chapterHasMultipleVersions(ch) ? ' · 多版本' : '');
            copy.append(tt, meta);
            btn.append(idx, copy);
            row.appendChild(btn);
            const menuBtn = document.createElement('button');
            menuBtn.type = 'button';
            menuBtn.className = 'toc-menu-btn';
            menuBtn.dataset.tocMenu = String(i);
            menuBtn.setAttribute('aria-label', `章节操作：${getChapterTitle(ch, i)}`);
            menuBtn.setAttribute('aria-haspopup', 'menu');
            menuBtn.setAttribute('aria-expanded', 'false');
            const dots = document.createElement('span');
            dots.className = 'toc-menu-dots';
            dots.setAttribute('aria-hidden', 'true');
            dots.append(document.createElement('i'), document.createElement('i'));
            menuBtn.appendChild(dots);
            menuBtn.hidden = state.mergeMode;
            row.appendChild(menuBtn);
            frag.appendChild(row);
        });
        list.appendChild(frag);
        renderTocBookmarks();
        updateTocMergeUI();
    }
    function setTocTab(tab) {
        if (!state.book) return;
        if (tab !== 'chapters' && tab !== 'bookmarks') return;
        state.tocTab = tab;
        if (tab === 'bookmarks' && state.mergeMode) {
            state.mergeMode = false;
            state.mergeSelected.clear();
        }
        renderToc();
        if (tab === 'chapters') {
            requestAnimationFrame(() => {
                const active = $('tocList').querySelector('.toc-item.is-active');
                if (active) active.scrollIntoView({ block: 'center' });
            });
        }
    }
    function openToc() {
        if (!state.book) return;
        closeReaderMenu();
        setChromeVisible(true);
        state.tocTab = 'chapters';
        state.mergeMode = false;
        state.mergeSelected.clear();
        renderToc();
        $('tocMask').hidden = false;
        $('tocDrawer').hidden = false;
        requestAnimationFrame(() => {
            const active = $('tocList').querySelector('.toc-item.is-active');
            if (active) active.scrollIntoView({ block: 'center' });
        });
    }
    function closeToc() {
        cancelTocLongPress();
        closeTocItemMenu();
        $('tocMask').hidden = true;
        $('tocDrawer').hidden = true;
        state.mergeMode = false;
        state.mergeSelected.clear();
        if (state.book && !$('readerView').hidden && state.chromeVisible && $('settingsSheet').hidden) setChromeVisible(false);
    }
    /* ── v1.8.0 目录长按：按住约 0.5 秒进入多选，不干扰正常轻点与滚动 ── */
    function cancelTocLongPress() {
        if (!tocLongPress) return;
        if (tocLongPress.timer) clearTimeout(tocLongPress.timer);
        if (tocLongPress.el) tocLongPress.el.classList.remove('is-pressing');
        tocLongPress = null;
    }
    function beginTocLongPress(e) {
        if (!state.book || state.mergeMode || !Array.isArray(state.book.chapters)) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.isPrimary === false) return;
        const btn = e.target.closest?.('.toc-item');
        if (!btn) return;
        const idx = Number(btn.dataset.chapter);
        if (!Number.isInteger(idx) || !state.book.chapters[idx]) return;
        cancelTocLongPress();
        const press = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, idx, el: btn, timer: 0, triggered: false };
        btn.classList.add('is-pressing');
        press.timer = setTimeout(() => {
            if (tocLongPress !== press) return;
            press.timer = 0;
            press.el.classList.remove('is-pressing');
            // 计时到点时再确认：目录仍开着、还是同一本书、没切进多选或重命名状态
            if (!state.book || state.mergeMode || $('tocDrawer').hidden || !state.book.chapters[idx]) { tocLongPress = null; return; }
            if (!$('chapterRenameSheet').hidden) { tocLongPress = null; return; }
            press.triggered = true;
            enterTocSelection(idx);
            // renderToc 会重建列表并清掉正在按住的项；保留 press 到 pointerup，才能在抬手时吞掉补发的 click
            tocLongPress = press;
        }, TOC_LONG_PRESS_MS);
        tocLongPress = press;
    }
    function moveTocLongPress(e) {
        const press = tocLongPress;
        if (!press || e.pointerId !== press.pointerId || press.triggered) return;
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TOC_LONG_PRESS_MOVE) cancelTocLongPress();
    }
    function endTocLongPress(e) {
        const press = tocLongPress;
        if (!press || (e && e.pointerId !== undefined && e.pointerId !== press.pointerId)) return;
        if (press.triggered) {
            // 长按进入多选后，抬起手指可能再补发一次 click；捕获阶段吞掉它，避免立刻取消选中
            tocSuppressClickUntil = Date.now() + 380;
        }
        cancelTocLongPress();
    }
    function updateTocActive() {
        const items = $('tocList').querySelectorAll('.toc-item');
        items.forEach(btn => btn.classList.toggle('is-active', Number(btn.dataset.chapter) === state.chapter));
    }
    function updateTocMergeUI() {
        const count = state.mergeSelected.size;
        $('tocMergeCount').textContent = `已选 ${count} 章`;
        $('tocMergeConfirm').disabled = count < 2;
        $('tocBatchDeleteBtn').disabled = count < 1;
        $('tocList').querySelectorAll('.toc-item').forEach(btn => {
            const i = Number(btn.dataset.chapter);
            const on = state.mergeMode && state.mergeSelected.has(i);
            btn.classList.toggle('is-selected', on);
            if (state.mergeMode) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }
    function setMergeMode(on) {
        if (!state.book) return;
        if (on) state.tocTab = 'chapters';
        state.mergeMode = Boolean(on);
        state.mergeSelected.clear();
        renderToc();
        requestAnimationFrame(() => {
            const active = $('tocList').querySelector('.toc-item.is-active');
            if (active) active.scrollIntoView({ block: 'center' });
        });
    }
    function enterTocSelection(idx) {
        if (!state.book || !Number.isInteger(idx) || !state.book.chapters[idx]) return;
        state.tocTab = 'chapters';
        state.mergeMode = true;
        state.mergeSelected.clear();
        state.mergeSelected.add(idx);
        renderToc();
        requestAnimationFrame(() => {
            const row = $('tocList').querySelector(`.toc-item[data-chapter="${idx}"]`);
            if (row) row.scrollIntoView({ block: 'nearest' });
        });
    }
    function toggleTocSelection(idx) {
        if (!state.book || !state.mergeMode || !Number.isInteger(idx) || idx < 0 || idx >= state.book.chapters.length) return;
        if (state.mergeSelected.has(idx)) state.mergeSelected.delete(idx);
        else state.mergeSelected.add(idx);
        updateTocMergeUI();
    }
    function renumberAutoTitles(chapters) {
        let n = 0;
        for (const ch of chapters) {
            if (ch.title === '序章') continue;
            if (/^第\s*\d+\s*章$/.test(ch.title)) {
                n += 1;
                ch.title = `第 ${n} 章`;
            }
        }
    }
    async function mergeSelectedChapters() {
        if (!state.book || !state.mergeMode || state.merging || state.animating) return false;
        const oldBook = state.book;
        const selected = Array.from(state.mergeSelected)
            .filter(i => Number.isInteger(i) && i >= 0 && i < oldBook.chapters.length)
            .sort((a, b) => a - b);
        if (selected.length < 2) { toast('至少选择 2 章才能合并'); return false; }
        state.merging = true;
        try {
            const selSet = new Set(selected);
            const first = selected[0];
            const charsOf = blocks => bookChaptersChars([{ blocks }]);
            const mergedBlocks = [];
            for (const i of selected) {
                for (const b of oldBook.chapters[i].blocks) mergedBlocks.push({ ...b });
            }
            const oldChapter = state.chapter;
            const oldRatio = currentReadingRatio();

            const newChapters = [];
            const oldToNew = new Array(oldBook.chapters.length).fill(-1);
            let mergedIndex = -1;
            for (let i = 0; i < oldBook.chapters.length; i++) {
                if (selSet.has(i)) {
                    if (i === first) {
                        mergedIndex = newChapters.length;
                        newChapters.push({ title: oldBook.chapters[i].title, blocks: mergedBlocks });
                    }
                    oldToNew[i] = mergedIndex;
                } else {
                    oldToNew[i] = newChapters.length;
                    newChapters.push({ title: oldBook.chapters[i].title, blocks: oldBook.chapters[i].blocks });
                }
            }
            renumberAutoTitles(newChapters);
            const mergedTitle = newChapters[mergedIndex].title;

            const newChapter = oldToNew[oldChapter];
            let newRatio = oldRatio;
            if (selSet.has(oldChapter)) {
                let before = 0;
                for (const i of selected) if (i < oldChapter) before += charsOf(oldBook.chapters[i].blocks);
                const current = charsOf(oldBook.chapters[oldChapter].blocks);
                const total = Math.max(1, charsOf(mergedBlocks));
                newRatio = clamp((before + oldRatio * current) / total, 0, 1);
            }

            const newBookmarks = [];
            for (const bm of state.bookmarks) {
                if (!bm || bm.chapter < 0 || bm.chapter >= oldBook.chapters.length) continue;
                const chIdx = oldToNew[bm.chapter];
                if (chIdx < 0) continue;
                let bmRatio = bm.ratio;
                if (selSet.has(bm.chapter)) {
                    let before = 0;
                    for (const i of selected) if (i < bm.chapter) before += charsOf(oldBook.chapters[i].blocks);
                    const current = charsOf(oldBook.chapters[bm.chapter].blocks);
                    bmRatio = clamp((before + bm.ratio * current) / Math.max(1, charsOf(mergedBlocks)), 0, 1);
                }
                newBookmarks.push({ ...bm, chapter: chIdx, ratio: Number(bmRatio.toFixed(6)) });
            }

            const newBook = Object.assign({}, oldBook, { chapters: newChapters });
            try {
                await saveBook(newBook, { keepAddedAt: true });
            } catch (err) {
                console.warn('合并章节保存失败', err);
                toast('合并失败，章节没有改动');
                return false;
            }
            if (state.book !== oldBook) return false;
            state.book = newBook;
            state.chapter = clamp(newChapter, 0, newChapters.length - 1);
            state.bookmarks = newBookmarks;
            saveBookmarks();
            state.mergeMode = false;
            state.mergeSelected.clear();
            if (!$('tocDrawer').hidden) renderToc();
            renderChapter(state.chapter, { restoreRatio: newRatio, animateDir: '' });
            toast(`已将 ${selected.length} 章合并为《${mergedTitle}》`, 2800);
            void refreshShelf();
            return true;
        } finally {
            state.merging = false;
        }
    }
    function bindToc() {
        $('tocBtn').addEventListener('click', openToc);
        $('tocTabChapters').addEventListener('click', () => setTocTab('chapters'));
        $('tocTabBookmarks').addEventListener('click', () => setTocTab('bookmarks'));
        $('tocClose').addEventListener('click', closeToc);
        $('tocMask').addEventListener('click', closeToc);
        $('tocMergeBtn').addEventListener('click', () => setMergeMode(!state.mergeMode));
        $('tocMergeCancel').addEventListener('click', () => { if (state.mergeMode) setMergeMode(false); });
        $('tocMergeConfirm').addEventListener('click', () => { void mergeSelectedChapters(); });
        $('tocBatchDeleteBtn').addEventListener('click', () => {
            if (!state.book || !state.mergeMode) return;
            const indices = [...state.mergeSelected]
                .filter(i => Number.isInteger(i) && state.book.chapters[i])
                .sort((a, b) => a - b);
            if (!indices.length) return;
            if (state.book.chapters.length - indices.length < 1) {
                toast('至少保留一章，不能全部删除', 2600);
                return;
            }
            openChapterBatchDeleteSheet(indices);
        });
        $('tocItemMenuRename').addEventListener('click', () => {
            const idx = tocMenuItemIndex;
            closeTocItemMenu();
            if (!state.book || !Number.isInteger(idx) || !state.book.chapters[idx]) return;
            openChapterRenameSheet(idx);
        });
        $('tocItemMenuDelete').addEventListener('click', () => {
            const idx = tocMenuItemIndex;
            closeTocItemMenu();
            if (!state.book || !Number.isInteger(idx) || !state.book.chapters[idx]) return;
            if (state.book.chapters.length <= 1) {
                toast('至少保留一章，不能删除最后一章', 2400);
                return;
            }
            closeToc();
            openChapterDeleteSheet(idx);
        });
        document.addEventListener('pointerdown', e => {
            if ($('tocItemMenu').hidden) return;
            if (e.target.closest?.('#tocItemMenu, .toc-menu-btn')) return;
            closeTocItemMenu();
        }, true);
        $('tocList').addEventListener('scroll', closeTocItemMenu, { passive: true });
        $('tocList').addEventListener('pointerdown', beginTocLongPress);
        document.addEventListener('pointermove', moveTocLongPress);
        document.addEventListener('pointerup', endTocLongPress);
        document.addEventListener('pointercancel', endTocLongPress);
        document.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') cancelTocLongPress(); }, true);
        $('tocList').addEventListener('contextmenu', e => { if (e.target.closest?.('.toc-item')) e.preventDefault(); });
        document.addEventListener('click', e => {
            if (Date.now() >= tocSuppressClickUntil) return;
            tocSuppressClickUntil = 0;
            e.preventDefault();
            e.stopPropagation();
        }, true);
        $('tocList').addEventListener('click', e => {
            const menuBtn = e.target.closest?.('.toc-menu-btn');
            if (menuBtn) {
                e.preventDefault();
                e.stopPropagation();
                if (state.mergeMode || !state.book) return;
                const idx = Number(menuBtn.dataset.tocMenu);
                if (!Number.isInteger(idx) || !state.book.chapters[idx]) return;
                openTocItemMenu(idx, menuBtn);
                return;
            }
            const btn = e.target.closest('.toc-item');
            if (!btn || !state.book) return;
            const idx = Number(btn.dataset.chapter);
            if (state.mergeMode) { toggleTocSelection(idx); return; }
            closeToc();
            if (Number.isFinite(idx) && idx !== state.chapter) {
                goChapter(idx, idx > state.chapter ? 'next' : 'prev');
            }
        });
        $('tocBookmarkList').addEventListener('click', e => {
            const del = e.target.closest('.toc-bookmark-del');
            if (del) {
                state.bookmarks = state.bookmarks.filter(b => b.id !== del.dataset.bmDel);
                saveBookmarks();
                updateBookmarkUI();
                renderToc();
                toast('已移除这个书签');
                return;
            }
            const jump = e.target.closest('.toc-bookmark-jump');
            if (!jump || !state.book) return;
            const bm = state.bookmarks.find(b => b.id === jump.dataset.bmId);
            if (!bm || bm.chapter < 0 || bm.chapter >= state.book.chapters.length) return;
            closeToc();
            saveProgressNow();
            renderChapter(bm.chapter, { restoreRatio: bm.ratio, animateDir: '' });
            setChromeVisible(false);
        });
        $('tocAnnotationList').addEventListener('click', e => {
            const btn = e.target.closest('.toc-annotation-jump');
            if (!btn || !btn.dataset.annId) return;
            jumpToAnnotation(btn.dataset.annId);
        });
        $('tocExportNotesBtn').addEventListener('click', () => { void exportCurrentBookNotes(); });
    }
    function bindReaderTools() {
        $('menuTopBtn').addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            if ($('readerMenu').hidden) openReaderMenu(); else closeReaderMenu();
        });
        $('menuBookmarkBtn').addEventListener('click', () => { closeReaderMenu(); toggleBookmarkAtCurrent(); });
        $('menuRenameChapterBtn').addEventListener('click', openChapterRenameSheet);
        $('menuDeleteChapterBtn').addEventListener('click', () => openChapterDeleteSheet());
        $('menuEditPageBtn').addEventListener('click', () => { closeReaderMenu(); openEditPageSheet(); });
        $('menuSearchBtn').addEventListener('click', () => { closeReaderMenu(); openSearch(); });
        $('menuExportBookBtn').addEventListener('click', async () => {
            closeReaderMenu();
            saveProgressNow();
            await exportSingleBook(state.book.id);
        });
        $('menuExportTxtBtn').addEventListener('click', async () => {
            closeReaderMenu();
            saveProgressNow();
            await exportSingleBookText(state.book.id);
        });

        $('annotCopyBtn').addEventListener('click', () => { void copySelectionText(); });
        $('annotBookmarkBtn').addEventListener('click', () => { void underlineSelection(); });
        $('annotNoteBtn').addEventListener('click', noteSelection);
        $('annotEditBtn').addEventListener('click', editSelectionBlock);
        $('annotCancelBtn').addEventListener('click', dismissSelection);
        document.addEventListener('selectionchange', scheduleSelectionRefresh);
        document.addEventListener('scroll', () => { if (!$('annotToolbar').hidden) positionAnnotationToolbar(); }, true);
        // Android 拖选区手柄越出段落时，原生选区会自动横滚 pageViewport，把后面的页顶走；
        // 选区活动时把滚动钉回当前页，选区本身仍由 refreshSelectionToolbar 夹回起始段落。
        $('pageViewport').addEventListener('scroll', () => {
            if (state.settings.mode !== 'slide' || state.animating || !hasLiveSelection()) return;
            const vp = $('pageViewport');
            const left = slidePageLeft(state.page);
            if (Math.abs(vp.scrollLeft - left) > 0.5) vp.scrollLeft = left;
        }, { passive: true });
        window.addEventListener('resize', () => { if (!$('annotToolbar').hidden) positionAnnotationToolbar(); });

        $('chapterRenameClose').addEventListener('click', closeChapterRenameSheet);
        $('chapterRenameMask').addEventListener('click', closeChapterRenameSheet);
        $('chapterRenameCancel').addEventListener('click', closeChapterRenameSheet);
        $('chapterRenameSave').addEventListener('click', () => { void saveChapterRenameSheet(); });
        $('chapterRenameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); void saveChapterRenameSheet(); }
        });
        $('chapterDeleteClose').addEventListener('click', closeChapterDeleteSheet);
        $('chapterDeleteMask').addEventListener('click', closeChapterDeleteSheet);
        $('chapterDeleteCancel').addEventListener('click', closeChapterDeleteSheet);
        $('chapterDeleteConfirm').addEventListener('click', () => { void confirmDeleteChapter(); });

        $('annotationClose').addEventListener('click', closeAnnotationSheet);
        $('annotationMask').addEventListener('click', closeAnnotationSheet);
        $('annotationCancelBtn').addEventListener('click', cancelAnnotationEdit);
        $('annotationEditBtn').addEventListener('click', () => { if (annotationPreviewId) openAnnotationEditor(annotationPreviewId); });
        $('annotationSaveBtn').addEventListener('click', () => { void saveAnnotationSheet(); });
        $('annotationDeleteBtn').addEventListener('click', () => { void deleteCurrentAnnotation(); });

        $('editPageClose').addEventListener('click', closeEditPageSheet);
        $('editPageMask').addEventListener('click', closeEditPageSheet);
        $('editPageList').addEventListener('click', e => {
            const btn = e.target.closest('.edit-page-item');
            if (!btn || !btn.dataset.bid) return;
            const bid = btn.dataset.bid;
            closeEditPageSheet();
            openEditSheet(bid);
        });
        $('editClose').addEventListener('click', closeEditSheet);
        $('editMask').addEventListener('click', closeEditSheet);
        $('editCancelBtn').addEventListener('click', closeEditSheet);
        $('editSaveBtn').addEventListener('click', () => { void saveEditSheet(); });
        $('editRestoreBtn').addEventListener('click', () => { void restoreEditOriginal(); });
        $('editDeleteBtn').addEventListener('click', requestDeleteEditBlock);

        $('searchClose').addEventListener('click', closeSearch);
        $('searchMask').addEventListener('click', closeSearch);
        $('searchInput').addEventListener('input', () => {
            syncSearchInputState();
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(renderSearchResults, 110);
        });
        $('searchClearBtn').addEventListener('click', () => {
            $('searchInput').value = '';
            syncSearchInputState();
            if (searchTimer) clearTimeout(searchTimer);
            $('searchInput').focus();
            renderSearchResults();
        });
        $('searchScopeAll').addEventListener('click', () => setSearchScope(false));
        $('searchScopeCurrent').addEventListener('click', () => setSearchScope(true));
        $('searchResults').addEventListener('click', e => {
            const btn = e.target.closest('.search-result');
            if (!btn || btn.dataset.resultIndex == null) return;
            jumpToSearchResult(Number(btn.dataset.resultIndex));
        });
        $('searchChapterOnly').addEventListener('change', () => {
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(renderSearchResults, 60);
        });
        $('searchJumpPrev').addEventListener('click', () => { stepSearchNav(-1); });
        $('searchJumpNext').addEventListener('click', () => { stepSearchNav(1); });
        $('searchJumpClose').addEventListener('click', hideSearchNav);
    }

    /* ───────────────────────── 启动 ───────────────────────── */
    let splashDismissed = false;
