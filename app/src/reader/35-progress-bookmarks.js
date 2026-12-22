    /* ───────────────────────── 进度 ───────────────────────── */
    function loadProgress(id) {
        try {
            const p = JSON.parse(kvGet(LS_PROGRESS + id) || 'null');
            if (!p || typeof p !== 'object') return null;
            return { chapter: Math.max(0, Math.floor(Number(p.chapter) || 0)), ratio: clamp(Number(p.ratio) || 0, 0, 1), updated: Number(p.updated) || 0 };
        } catch (e) { return null; }
    }
    /** 当前章内已读比例：滚动模式取滚动距离，翻页模式取页码（每张纸对应相同的 0..1 区间）。 */
    function currentReadingRatio() {
        if (!state.book) return 0;
        if (state.settings.mode === 'scroll') {
            const sc = $('readerScroll');
            return sc.scrollHeight > sc.clientHeight ? clamp(sc.scrollTop / (sc.scrollHeight - sc.clientHeight), 0, 1) : 0;
        }
        return state.pageCount > 1 ? clamp(state.page / (state.pageCount - 1), 0, 1) : 0;
    }
    function saveProgressNow() {
        if (!state.book) return;
        const ratio = currentReadingRatio();
        kvSet(LS_PROGRESS + state.book.id, JSON.stringify({ chapter: state.chapter, ratio, updated: Date.now() }), '阅读进度');
    }
    function scheduleSaveProgress() {
        clearTimeout(state.progressTimer);
        state.progressTimer = setTimeout(saveProgressNow, 220);
    }

    /* ───────────────────────── 书签 ───────────────────────── */
    function loadBookmarks(id) {
        try {
            const raw = JSON.parse(kvGet(LS_BOOKMARKS + id) || '[]');
            if (!Array.isArray(raw)) return [];
            return raw.filter(b => b && Number.isInteger(b.chapter) && b.chapter >= 0 && Number.isFinite(Number(b.ratio)))
                .map(b => ({
                    id: String(b.id || ('b' + Math.random().toString(36).slice(2))),
                    chapter: b.chapter,
                    ratio: clamp(Number(b.ratio) || 0, 0, 1),
                    createdAt: Number(b.createdAt) || 0,
                    preview: typeof b.preview === 'string' ? b.preview.slice(0, 240) : '',
                }));
        } catch (e) { return []; }
    }
    function saveBookmarks() {
        if (!state.book) return;
        kvSet(LS_BOOKMARKS + state.book.id, JSON.stringify(state.bookmarks), '书签');
    }
    function bookmarkMatchesCurrent(bm, ratioOverride) {
        if (!bm || bm.chapter !== state.chapter) return false;
        const ratio = typeof ratioOverride === 'number' && Number.isFinite(ratioOverride) ? ratioOverride : currentReadingRatio();
        if (state.settings.mode === 'scroll') {
            const sc = $('readerScroll');
            const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
            if (max <= 0) return true;
            const tolerancePx = Math.max(24, state.settings.fontSize * state.settings.lineHeight * 0.6);
            return Math.abs((Number(bm.ratio) || 0) - ratio) * max <= tolerancePx;
        }
        const tolerance = 0.5 / Math.max(1, state.pageCount - 1) + 0.000001;
        return Math.abs((Number(bm.ratio) || 0) - ratio) <= tolerance;
    }
    function findBookmarkAtCurrent(ratioOverride) {
        if (!state.bookmarks || !state.bookmarks.length) return null;
        const ratio = typeof ratioOverride === 'number' && Number.isFinite(ratioOverride) ? ratioOverride : currentReadingRatio();
        return state.bookmarks.find(bm => bookmarkMatchesCurrent(bm, ratio)) || null;
    }
    function bookmarkPreviewText(chapterIdx, ratio) {
        const ch = state.book && state.book.chapters && state.book.chapters[chapterIdx];
        if (!ch) return '';
        const parts = [];
        for (const b of ch.blocks || []) {
            if (!b || b.t === 'hr' || isBlockDeleted(b)) continue;
            if (b.t === 'u' && state.settings.showUserMessages === false) continue;
            if (typeof b.x === 'string' && b.x.trim()) parts.push(b.x.trim());
        }
        const full = parts.join(' ').replace(/\s+/g, ' ').trim();
        if (!full) return '';
        const max = 92;
        const pos = Math.floor(clamp(Number(ratio) || 0, 0, 1) * Math.max(0, full.length - 1));
        const start = clamp(pos - 10, 0, Math.max(0, full.length - max));
        let text = full.slice(start, start + max).trim();
        if (start > 0) text = '…' + text;
        if (start + max < full.length) text += '…';
        return text;
    }
    function updateBookmarkUI(ratioOverride) {
        const btn = $('bookmarkTopBtn');
        if (!btn) return;
        const on = Boolean(state.book && state.bookmarks && state.bookmarks.length && findBookmarkAtCurrent(ratioOverride));
        const label = on ? '移除当前书签' : '添加书签';
        // v1.2.8：滚动时这些更新每帧都会调用，值为空/未变就不重复写 DOM。
        if (btn.classList.contains('is-on') !== on) btn.classList.toggle('is-on', on);
        if (btn.getAttribute('aria-pressed') !== (on ? 'true' : 'false')) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label);
        if (btn.title !== label) btn.title = label;
        const menuBtn = $('menuBookmarkBtn');
        if (menuBtn) {
            const menuLabel = on ? '取消书签' : '添加书签';
            if (menuBtn.textContent !== menuLabel) menuBtn.textContent = menuLabel;
            if (menuBtn.classList.contains('is-on') !== on) menuBtn.classList.toggle('is-on', on);
        }
    }
    function renderTocBookmarks() {
        const section = $('tocBookmarks');
        const list = $('tocBookmarkList');
        if (!section || !list) return;
        const marks = (state.bookmarks || []).slice().sort((a, b) => a.chapter - b.chapter || a.ratio - b.ratio || a.createdAt - b.createdAt);
        const annotations = getResolvedAnnotations();
        section.hidden = state.tocTab !== 'bookmarks';
        const total = marks.length + annotations.length;
        $('tocBookmarksCount').textContent = marks.length ? `${marks.length} 个` : '';
        $('tocBookmarksEmpty').hidden = total > 0;
        $('tocTabBookmarkCount').textContent = total ? String(total) : '';
        if (state.tocTab === 'bookmarks' && annotations.length) {
            $('tocCount').textContent = [marks.length ? `${marks.length} 个书签` : '', `${annotations.length} 条划线`].filter(Boolean).join(' · ');
        }
        const frag = document.createDocumentFragment();
        for (const bm of marks) {
            if (!state.book || bm.chapter < 0 || bm.chapter >= state.book.chapters.length) continue;
            const li = document.createElement('li');
            li.className = 'toc-bookmark-row';
            const jump = document.createElement('button');
            jump.type = 'button';
            jump.className = 'toc-bookmark-jump';
            jump.dataset.bmId = bm.id;
            const title = document.createElement('span');
            title.className = 'toc-bookmark-title';
        title.textContent = getChapterTitle(state.book.chapters[bm.chapter], bm.chapter);
            const meta = document.createElement('span');
            meta.className = 'toc-bookmark-meta';
            const when = new Date(bm.createdAt || 0);
            const date = bm.createdAt ? `${String(when.getMonth() + 1).padStart(2, '0')}/${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}` : '';
            meta.textContent = [`章内 ${Math.round(clamp(bm.ratio, 0, 1) * 100)}%`, date].filter(Boolean).join(' · ');
            const preview = document.createElement('span');
            preview.className = 'toc-bookmark-preview';
            preview.textContent = bm.preview || bookmarkPreviewText(bm.chapter, bm.ratio);
            jump.append(title);
            if (preview.textContent) jump.appendChild(preview);
            jump.appendChild(meta);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'toc-bookmark-del';
            del.dataset.bmDel = bm.id;
            del.setAttribute('aria-label', '移除这个书签');
            del.textContent = '×';
            li.append(jump, del);
            frag.appendChild(li);
        }
        list.replaceChildren(frag);
        const wrap = $('tocAnnotationsWrap');
        const annList = $('tocAnnotationList');
        if (wrap && annList) {
            wrap.hidden = annotations.length === 0;
            $('tocAnnotationsCount').textContent = annotations.length ? `${annotations.length} 条` : '';
            const afrag = document.createDocumentFragment();
            for (const hit of annotations) {
                const li = document.createElement('li');
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'toc-annotation-jump';
                btn.dataset.annId = hit.ann.id;
                const ex = document.createElement('span');
                ex.className = 'toc-annotation-excerpt';
                ex.textContent = hit.ann.excerpt;
                btn.appendChild(ex);
                if (hit.ann.kind === 'note' && String(hit.ann.note || '').trim()) {
                    const note = document.createElement('span');
                    note.className = 'toc-annotation-note';
                    note.textContent = '备注：' + String(hit.ann.note).trim();
                    btn.appendChild(note);
                }
                const meta = document.createElement('span');
                meta.className = 'toc-annotation-meta';
                const when = new Date(hit.ann.createdAt || 0);
                const date = hit.ann.createdAt ? `${String(when.getMonth() + 1).padStart(2, '0')}/${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}` : '';
                meta.textContent = [hit.chapterTitle, hit.ann.kind === 'note' ? '备注' : '收藏', date].filter(Boolean).join(' · ');
                btn.appendChild(meta);
                li.appendChild(btn);
                afrag.appendChild(li);
            }
            annList.replaceChildren(afrag);
        }
    }
    function toggleBookmarkAtCurrent() {
        if (!state.book || state.animating) return false;
        const existing = findBookmarkAtCurrent();
        if (existing) {
            state.bookmarks = state.bookmarks.filter(b => b.id !== existing.id);
            saveBookmarks();
            updateBookmarkUI();
            if (!$('tocDrawer').hidden) renderToc();
            toast('已移除这个书签');
            return false;
        }
        const ratio = Number(clamp(currentReadingRatio(), 0, 1).toFixed(6));
        state.bookmarks.push({
            id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            chapter: state.chapter,
            ratio,
            createdAt: Date.now(),
            preview: bookmarkPreviewText(state.chapter, ratio),
        });
        state.bookmarks.sort((a, b) => a.chapter - b.chapter || a.ratio - b.ratio || a.createdAt - b.createdAt);
        saveBookmarks();
        updateBookmarkUI();
        if (!$('tocDrawer').hidden) renderToc();
        toast('已添加书签 · ' + getChapterTitle(state.book.chapters[state.chapter], state.chapter), 2400);
        return true;
    }
