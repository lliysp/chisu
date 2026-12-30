    function renderChapter(idx, { restoreRatio = 0, animateDir = '', targetPage = null } = {}) {
        const book = state.book;
        if (!book) return;
        const total = book.chapters.length;
        idx = clamp(Math.floor(idx), 0, total - 1);
        clearSlideNeighbors();
        state.chapter = idx;
        dismissSelection();
        const mode = state.settings.mode;
        $('readerView').dataset.mode = mode;
        $('readerChapterMini').textContent = `第 ${idx + 1} / ${total} 章`;
        $('chapterPos').textContent = `${idx + 1} / ${total}`;
        $('prevChapter').disabled = idx <= 0;
        $('nextChapter').disabled = idx >= total - 1;
        $('prevChapterBar').disabled = idx <= 0;
        $('nextChapterBar').disabled = idx >= total - 1;
        updateTocActive();
        updateCornerInfo();
        updateVersionButton();

        if (mode === 'scroll') {
            clearPageTransients();
            $('pageFlow').style.clipPath = '';
            $('pageScrollTail').hidden = true;
            $('pageViewport').scrollLeft = 0;
            $('readerScroll').hidden = false;
            $('readerPaged').hidden = true;
            const article = $('chapterArticle');
            article.classList.remove('turn-next', 'turn-prev');
            article.replaceChildren(buildChapterFragment(book.chapters[idx], idx));
            if (animateDir) {
                void article.offsetWidth;
                article.classList.add(animateDir === 'next' ? 'turn-next' : 'turn-prev');
            }
            const sc = $('readerScroll');
            requestAnimationFrame(() => {
                if (!state.book || state.chapter !== idx || state.settings.mode !== 'scroll') return;
                const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
                sc.scrollTop = restoreRatio > 0 ? Math.round(clamp(restoreRatio, 0, 1) * max) : 0;
                updateProgressUI();
                saveProgressNow();
            });
            return;
        }

        clearPageTransients();
        $('readerScroll').hidden = true;
        $('readerPaged').hidden = false;
        const flow = $('pageFlow');
        flow.replaceChildren(buildChapterFragment(book.chapters[idx], idx));
        layoutPaged({ ratio: restoreRatio, page: targetPage });
        if (animateDir) animatePagedEnter(animateDir);
        saveProgressNow();
    }
    async function switchMessageVersion(mid, delta) {
        const oldBook = state.book;
        if (!oldBook || state.animating || gesture) return false;
        const entry = oldBook.versions && oldBook.versions[mid];
        if (!entry || !Array.isArray(entry.versions) || entry.versions.length < 2) return false;
        const len = entry.versions.length;
        const next = ((entry.selected + (Number(delta) || 1)) % len + len) % len;
        if (next === entry.selected) return false;
        const oldRatio = currentReadingRatio();
        const oldChapter = state.chapter;
        let found = false;
        const newChapters = oldBook.chapters.map(ch => {
            if (!ch.blocks.some(b => b.mid === mid)) return ch;
            found = true;
            const blocks = [];
            let inserted = false;
            for (const b of ch.blocks) {
                if (b.mid === mid) {
                    if (!inserted) { for (const nb of entry.versions[next].blocks) blocks.push({ ...nb }); inserted = true; }
                } else blocks.push(b);
            }
            return { ...ch, blocks };
        });
        if (!found) return false;
        const newBook = {
            ...oldBook,
            chapters: newChapters,
            versions: { ...oldBook.versions, [mid]: { ...entry, selected: next } },
        };
        state.animating = true;
        try {
            await saveBook(newBook, { keepAddedAt: true });
        } catch (err) {
            console.warn('切换版本保存失败', err);
            state.animating = false;
            toast('版本切换失败，内容没有改动');
            return false;
        }
        if (state.book !== oldBook) return false;
        state.book = newBook;
        state.animating = false;
        renderChapter(oldChapter, { restoreRatio: oldRatio, animateDir: '' });
        void refreshShelf();
        if (!$('versionsSheet').hidden) renderVersionsSheet();
        else toast(`版本 ${next + 1} / ${len}`, 1600);
        return true;
    }
    function chapterVersionEntries(chapterIdx) {
        const book = state.book;
        const ch = book && book.chapters && book.chapters[chapterIdx];
        if (!ch) return [];
        const seen = new Set();
        const out = [];
        for (const b of ch.blocks || []) {
            if (!b || !b.mid || isBlockDeleted(b) || seen.has(b.mid)) continue;
            const entry = book.versions && book.versions[b.mid];
            if (!entry || !Array.isArray(entry.versions) || entry.versions.length < 2) continue;
            if ((b.t === 'u' || entry.user === true) && (state.settings.showUserMessages === false || isUserMidHidden(b.mid))) continue;
            seen.add(b.mid);
            out.push({ mid: b.mid, entry });
        }
        return out;
    }
    function chapterHeadingTitle(ch) {
        const h = (ch && ch.blocks || []).find(b => b && !isBlockDeleted(b) && b.t === 'h' && String(b.x || '').trim());
        return h ? String(h.x).replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    }
    function parseChapterTitleRegex(pattern) {
        const s = String(pattern || '').trim();
        if (!s) return null;
        const m = /^\/([\s\S]*)\/([dgimsuvy]*)$/.exec(s);
        try {
            if (m) {
                const flags = m[2].includes('m') ? m[2] : m[2] + 'm';
                return new RegExp(m[1], flags);
            }
            return new RegExp(s, 'm');
        } catch (e) { return null; }
    }
    function chapterTitleSourceText(ch) {
        return (ch && ch.blocks || []).map(b => {
            if (!b || isBlockDeleted(b)) return '';
            if (b.t === 'h') return '## ' + String(b.x || '');
            return String(b.x || '');
        }).join('\n');
    }
    function chapterTitleByRegex(ch) {
        const re = parseChapterTitleRegex(state.chapterTitleRegex || DEFAULT_CHAPTER_TITLE_REGEX);
        if (!re) return '';
        let m = null;
        try { m = re.exec(chapterTitleSourceText(ch)); } catch (e) { return ''; }
        if (!m) return '';
        return String(m[1] !== undefined ? m[1] : m[0]).replace(/^#{1,6}\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    }
    function getChapterTitle(ch, idx) {
        const title = String(ch && ch.title || '').trim();
        const heading = chapterHeadingTitle(ch);
        const isDefault = !title || title === '未命名' || title === '序章' || /^第\s*\d+\s*章$/.test(title);
        const isAuto = isDefault || (heading && title === heading);
        if (isAuto) {
            const custom = chapterTitleByRegex(ch);
            if (custom) return custom;
            if (heading) return heading;
        }
        return title || `第 ${idx + 1} 章`;
    }
    /** 章节显示编号：序章是 Chapter.0，之后按非序章的先后从 1 开始编号。 */
    function getChapterDisplayNo(ch, idx) {
        if (getChapterTitle(ch, idx).trim() === '序章') return 0;
        let n = 0;
        const chapters = state.book && Array.isArray(state.book.chapters) ? state.book.chapters : [];
        for (let i = 0; i <= idx && i < chapters.length; i++) {
            if (getChapterTitle(chapters[i], i).trim() !== '序章') n++;
        }
        return n;
    }
    function chapterHasMultipleVersions(ch) {
        const versions = state.book && state.book.versions;
        if (!ch || !versions) return false;
        return (ch.blocks || []).some(b => b && !isBlockDeleted(b) && b.mid && versions[b.mid] && Array.isArray(versions[b.mid].versions) && versions[b.mid].versions.length > 1);
    }
    function versionEntryPreview(entry) {
        const blocks = entry && entry.versions && entry.versions[entry.selected] && entry.versions[entry.selected].blocks;
        const text = (Array.isArray(blocks) ? blocks : []).filter(b => b && b.t !== 'hr' && typeof b.x === 'string' && !isBlockDeleted(b))
            .map(b => b.x).join(' ').replace(/\s+/g, ' ').trim();
        return text.length > 76 ? text.slice(0, 76) + '…' : text;
    }
    function renderVersionsSheet() {
        const list = $('versionsList');
        if (!list) return;
        const entries = chapterVersionEntries(state.chapter);
        list.replaceChildren();
        if (!entries.length) {
            const empty = document.createElement('p');
            empty.className = 'version-empty';
            empty.textContent = '这一章没有可切换的版本';
            list.appendChild(empty);
            return;
        }
        for (const { mid, entry } of entries) {
            const blocks = entry.versions[entry.selected] && entry.versions[entry.selected].blocks || [];
            const isUser = entry.user === true || blocks.some(b => b.t === 'u');
            const row = document.createElement('div');
            row.className = 'version-row';
            row.dataset.mid = mid;
            const info = document.createElement('div');
            info.className = 'version-info';
            const title = document.createElement('div');
            title.className = 'version-row-title';
            title.textContent = isUser ? '用户消息' : '角色消息';
            const preview = document.createElement('div');
            preview.className = 'version-row-preview';
            preview.textContent = versionEntryPreview(entry);
            info.append(title, preview);
            const steps = document.createElement('div');
            steps.className = 'version-steps';
            const prev = document.createElement('button');
            prev.type = 'button';
            prev.className = 'version-step';
            prev.dataset.mid = mid;
            prev.dataset.verDir = '-1';
            prev.setAttribute('aria-label', '上一版本');
            prev.textContent = '‹';
            const count = document.createElement('span');
            count.className = 'version-count';
            count.textContent = `${entry.selected + 1} / ${entry.versions.length}`;
            const next = document.createElement('button');
            next.type = 'button';
            next.className = 'version-step';
            next.dataset.mid = mid;
            next.dataset.verDir = '1';
            next.setAttribute('aria-label', '下一版本');
            next.textContent = '›';
            steps.append(prev, count, next);
            row.append(info, steps);
            list.appendChild(row);
        }
    }
    function updateVersionButton() {
        const btn = $('versionTopBtn');
        if (!btn) return;
        btn.hidden = chapterVersionEntries(state.chapter).length === 0;
    }
    function openVersions() {
        if (!state.book || state.animating) return;
        if (!chapterVersionEntries(state.chapter).length) return;
        closeReaderMenu();
        setChromeVisible(true);
        renderVersionsSheet();
        $('versionsMask').hidden = false;
        $('versionsSheet').hidden = false;
    }
    function closeVersions() {
        $('versionsMask').hidden = true;
        $('versionsSheet').hidden = true;
        if (state.book && !$('readerView').hidden && state.chromeVisible && $('settingsSheet').hidden && $('tocDrawer').hidden) setChromeVisible(false);
    }
    async function setUserMessageHidden(mid, hidden) {
        const oldBook = state.book;
        if (!oldBook || state.animating || gesture || !mid) return false;
        const set = new Set(Array.isArray(oldBook.hiddenUserMids) ? oldBook.hiddenUserMids : []);
        if (hidden) set.add(mid); else set.delete(mid);
        const newBook = { ...oldBook, hiddenUserMids: Array.from(set) };
        const ratio = currentReadingRatio();
        const chapter = state.chapter;
        state.animating = true;
        try {
            await saveBook(newBook, { keepAddedAt: true });
        } catch (err) {
            console.warn('用户消息显隐保存失败', err);
            state.animating = false;
            toast('操作失败，内容没有改动');
            return false;
        }
        if (state.book !== oldBook) return false;
        state.book = newBook;
        state.animating = false;
        renderChapter(chapter, { restoreRatio: ratio, animateDir: '' });
        void refreshShelf();
        return true;
    }
    /* ── 划线 / 备注 / 编辑 / 全文搜索 ── */
    function findBlockByBid(bid) {
        if (!bid || !state.book) return null;
        for (let ci = 0; ci < state.book.chapters.length; ci++) {
            const ch = state.book.chapters[ci];
            const block = (ch.blocks || []).find(b => b && b.bid === bid && !isBlockDeleted(b));
        if (block) return { chapter: ci, chapterTitle: getChapterTitle(ch, ci), block };
        }
        return null;
    }
    function resolveAnnotationOnText(span, text) {
        const excerpt = String(span && span.excerpt || '');
        if (!excerpt || typeof text !== 'string' || !text) return null;
        let start = -1;
        if (Number.isInteger(span.start) && text.slice(span.start, span.start + excerpt.length) === excerpt) start = span.start;
        else start = text.indexOf(excerpt);
        return start < 0 ? null : { start, end: start + excerpt.length };
    }
    function getResolvedAnnotations() {
        const out = [];
        if (!state.book || !Array.isArray(state.book.annotations)) return out;
        for (const ann of state.book.annotations) {
            for (const span of annotationSpans(ann)) {
                const loc = findBlockByBid(span.bid);
                if (!loc) continue;
                const eb = getEffectiveBlock(loc.block);
                const parts = blockParagraphs(eb);
                const part = parts.find(p => p.index === (span.part | 0)) || parts[0];
                if (!part) continue;
                const range = resolveAnnotationOnText(span, part.text);
                if (!range) continue;
                out.push({ ann, chapter: loc.chapter, chapterTitle: loc.chapterTitle, block: loc.block, part: part.index, start: range.start, end: range.end });
                break;
            }
        }
        out.sort((a, b) => a.chapter - b.chapter || (a.ann.createdAt || 0) - (b.ann.createdAt || 0));
        return out;
    }
