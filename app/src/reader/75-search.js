    function searchBook(rawQuery, options = {}) {
        const query = String(rawQuery || '').trim();
        const lower = query.toLowerCase();
        const matches = [];
        let total = 0;
        const hitChapters = new Set();
        if (!query || !state.book) return { matches, total, truncated: false, chapterCount: 0 };
        const MAX = 200;
        const chapterOnly = Boolean(options && options.chapterOnly);
        state.book.chapters.forEach((ch, ci) => {
            if (chapterOnly && ci !== state.chapter) return;
            for (const b of ch.blocks || []) {
                if (!b || b.t === 'hr' || isBlockDeleted(b)) continue;
                if (b.t === 'u' && (state.settings.showUserMessages === false || (b.mid && isUserMidHidden(b.mid)))) continue;
                const eb = getEffectiveBlock(b);
                for (const part of blockParagraphs(eb)) {
                    const text = part.text || '';
                    let from = 0;
                    let idx;
                    while ((idx = text.toLowerCase().indexOf(lower, from)) >= 0) {
                        total++;
                        hitChapters.add(ci);
                        if (matches.length < MAX) {
                            const s = Math.max(0, idx - 28);
                            const e = Math.min(text.length, idx + query.length + 48);
                            let snippet = text.slice(s, e).replace(/\s+/g, ' ').trim();
                            if (s > 0) snippet = '…' + snippet;
                            if (e < text.length) snippet += '…';
                            const matchIndex = snippet.toLowerCase().indexOf(lower);
        matches.push({ chapter: ci, chapterTitle: getChapterTitle(ch, ci), bid: b.bid || '', part: part.index, offset: idx, queryLength: query.length, snippet, matchIndex });
                        }
                        from = idx + Math.max(1, query.length);
                    }
                }
            }
        });
        return { matches, total, truncated: total > matches.length, chapterCount: hitChapters.size };
    }
    function syncSearchInputState() {
        const input = $('searchInput');
        const clear = $('searchClearBtn');
        if (clear && input) clear.hidden = !String(input.value || '').length;
        const chapterOnly = Boolean($('searchChapterOnly') && $('searchChapterOnly').checked);
        const all = $('searchScopeAll');
        const current = $('searchScopeCurrent');
        if (all) {
            all.classList.toggle('is-on', !chapterOnly);
            all.setAttribute('aria-pressed', String(!chapterOnly));
        }
        if (current) {
            current.classList.toggle('is-on', chapterOnly);
            current.setAttribute('aria-pressed', String(chapterOnly));
        }
    }
    function setSearchScope(chapterOnly) {
        const checkbox = $('searchChapterOnly');
        if (!checkbox) return;
        checkbox.checked = Boolean(chapterOnly);
        syncSearchInputState();
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(renderSearchResults, 60);
    }
    function appendSearchBlank(list, mark, titleText, bodyText) {
        const blank = document.createElement('div');
        blank.className = 'search-blank';
        const badge = document.createElement('span');
        badge.className = 'search-blank-mark';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = mark;
        const title = document.createElement('p');
        title.className = 'search-blank-title';
        title.textContent = titleText;
        const body = document.createElement('p');
        body.className = 'search-blank-body';
        body.textContent = bodyText;
        blank.append(badge, title, body);
        list.appendChild(blank);
    }
    function renderSearchResults() {
        const input = $('searchInput');
        const list = $('searchResults');
        const meta = $('searchMeta');
        if (!input || !list || !meta) return;
        const query = input.value;
        list.replaceChildren();
        searchMatches = [];
        const chapterOnly = Boolean($('searchChapterOnly') && $('searchChapterOnly').checked);
        syncSearchInputState();
        if (!String(query || '').trim()) {
            meta.textContent = chapterOnly ? '输入关键词搜索当前章' : '输入关键词搜索全书';
            appendSearchBlank(list, '找', '在书里找一句话', '输入关键词，回看它在这本书里出现过的每一处。');
            return;
        }
        const res = searchBook(query, { chapterOnly });
        searchMatches = res.matches;
        searchLastTotal = res.total;
        list.scrollTop = 0;
        const scopeLabel = chapterOnly ? '当前章' : '';
        if (!res.matches.length) {
            meta.textContent = `${scopeLabel}没有找到「${String(query).trim()}」`;
            appendSearchBlank(list, '空', '没有找到', chapterOnly ? '换一个关键词试试，或者切到「全书」再搜。' : '换一个短一点的关键词试试。');
            return;
        }
        const summary = [`${scopeLabel}找到 ${res.total} 处`];
        if (!chapterOnly && res.chapterCount) summary.push(`涉及 ${res.chapterCount} 章`);
        if (res.truncated) summary.push(`显示前 ${res.matches.length} 处`);
        meta.textContent = summary.join(' · ');
        const groups = new Map();
        res.matches.forEach((m, i) => {
            let group = groups.get(m.chapter);
            if (!group) {
                group = { title: m.chapterTitle, items: [] };
                groups.set(m.chapter, group);
            }
            group.items.push({ m, i, n: group.items.length + 1 });
        });
        const frag = document.createDocumentFragment();
        for (const group of groups.values()) {
            const section = document.createElement('section');
            section.className = 'search-group';
            const head = document.createElement('div');
            head.className = 'search-group-head';
            const title = document.createElement('span');
            title.className = 'search-group-title';
            title.textContent = group.title;
            const count = document.createElement('span');
            count.className = 'search-group-count';
            count.textContent = `${group.items.length} 处`;
            head.append(title, count);
            const items = document.createElement('div');
            items.className = 'search-group-list';
            for (const { m, i, n } of group.items) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'search-result';
                btn.dataset.resultIndex = String(i);
                btn.setAttribute('aria-label', `第 ${n} 处：${m.snippet}`);
                const metaRow = document.createElement('span');
                metaRow.className = 'search-result-meta';
                const order = document.createElement('span');
                order.className = 'search-result-order';
                order.textContent = `第 ${n} 处`;
                const go = document.createElement('span');
                go.className = 'search-result-go';
                go.setAttribute('aria-hidden', 'true');
                go.textContent = '›';
                metaRow.append(order, go);
                const snippet = document.createElement('span');
                snippet.className = 'search-result-snippet';
                if (m.matchIndex >= 0) {
                    const a = m.matchIndex, b = Math.min(m.snippet.length, a + m.queryLength);
                    if (a > 0) snippet.appendChild(document.createTextNode(m.snippet.slice(0, a)));
                    const mark = document.createElement('mark');
                    mark.textContent = m.snippet.slice(a, b);
                    snippet.appendChild(mark);
                    if (b < m.snippet.length) snippet.appendChild(document.createTextNode(m.snippet.slice(b)));
                } else snippet.textContent = m.snippet;
                btn.append(metaRow, snippet);
                items.appendChild(btn);
            }
            section.append(head, items);
            frag.appendChild(section);
        }
        list.appendChild(frag);
    }
    function openSearch() {
        if (!state.book || state.animating) return;
        closeReaderMenu();
        hideSearchNav();
        setChromeVisible(true);
        $('searchMask').hidden = false;
        $('searchSheet').hidden = false;
        renderSearchResults();
        setTimeout(() => { try { $('searchInput').focus(); } catch (e) { /* ignore */ } }, 140);
    }
    function hideSearchSheet() {
        $('searchMask').hidden = true;
        $('searchSheet').hidden = true;
        if (searchTimer) { clearTimeout(searchTimer); searchTimer = 0; }
        hideSearchNav();
    }
    function closeSearch() {
        hideSearchSheet();
        if (state.book && !$('readerView').hidden && state.chromeVisible && $('settingsSheet').hidden && $('tocDrawer').hidden && $('versionsSheet').hidden) setChromeVisible(false);
    }
    function targetRatioForLocation(chapterIdx, bid, part, offset) {
        const ch = state.book && state.book.chapters && state.book.chapters[chapterIdx];
        if (!ch) return 0;
        let before = 0, total = 0, target = null;
        for (const b of ch.blocks || []) {
            if (!b || b.t === 'hr' || isBlockDeleted(b)) continue;
            if (b.t === 'u' && (state.settings.showUserMessages === false || (b.mid && isUserMidHidden(b.mid)))) continue;
            const parts = blockParagraphs(getEffectiveBlock(b));
            const len = parts.reduce((n, p) => n + p.text.length, 0);
            if (b.bid === bid) {
                let inBlock = 0;
                for (const p of parts) {
                    if (p.index === (part | 0)) { inBlock += Math.min(Math.max(0, offset | 0), p.text.length); break; }
                    inBlock += p.text.length;
                }
                target = before + inBlock;
            }
            before += len;
            total += len;
        }
        if (target == null || total <= 0) return 0;
        return clamp(target / total, 0, 1);
    }
    function jumpToLocation(chapterIdx, bid, part, offset, annId) {
        if (!state.book || !state.book.chapters[chapterIdx]) return;
        const ratio = targetRatioForLocation(chapterIdx, bid, part, offset);
        saveProgressNow();
        state.animating = false;
        gesture = null;
        setChromeVisible(false);
        renderChapter(chapterIdx, { restoreRatio: ratio, animateDir: '' });
        if (state.settings.mode !== 'scroll' && annId) {
            requestAnimationFrame(() => {
                if (!state.book || state.chapter !== chapterIdx) return;
                const mark = Array.from($('pageFlow').querySelectorAll('.underline-mark[data-ann-id]')).find(el => el.dataset.annId === annId);
                if (!mark) return;
                const rect = mark.getBoundingClientRect();
                const vr = $('pageViewport').getBoundingClientRect();
                if (!(rect.width > 0 && rect.height > 0)) return;
                if (rect.left < vr.left - 1 || rect.right > vr.right + 1) {
                    const offsetX = rect.left - vr.left + state.page * state.pageWidth + rect.width / 2;
                    const page = clamp(Math.floor(offsetX / Math.max(1, state.pageWidth)), 0, state.pageCount - 1);
                    if (page !== state.page) { layoutPaged({ page }); saveProgressNow(); }
                }
            });
        }
    }
    function jumpToAnnotation(annId) {
        const hit = getResolvedAnnotations().find(x => x.ann.id === annId);
        if (!hit) { toast('这条划线所在的版本当前没有显示'); return; }
        closeToc();
        jumpToLocation(hit.chapter, hit.block.bid, hit.part, hit.start, annId);
        openAnnotationPreview(annId);
    }
    function jumpToSearchResult(index) {
        const m = searchMatches[index];
        if (!m) return;
        const navMatches = searchMatches.slice();
        hideSearchSheet();
        jumpToLocation(m.chapter, m.bid, m.part, m.offset, '');
        state.searchNav = { matches: navMatches, index, total: searchLastTotal || navMatches.length };
        updateSearchNavBar();
    }
    /**
     * v1.2.4：删除正文后清理底部搜索浮条里的失效命中（软删除的 bid 不再可跳）。
     * 当前命中还在就保持原命中；当前命中被删就落到原位置后的第一条，没有则前一条；全删光则收起浮条。
     */
    function pruneSearchNavAfterDelete() {
        const nav = state.searchNav;
        if (!nav || !Array.isArray(nav.matches) || !nav.matches.length) return;
        const alive = new Set();
        if (state.book) {
            for (const ch of state.book.chapters || []) {
                for (const b of (ch && ch.blocks) || []) if (b && b.bid && !isBlockDeleted(b)) alive.add(b.bid);
            }
        }
        const current = nav.matches[nav.index] || null;
        const kept = [];
        let nextIndex = 0;
        let beforeCount = 0;
        for (let i = 0; i < nav.matches.length; i++) {
            const m = nav.matches[i];
            if (!m || !alive.has(m.bid)) continue;
            if (m === current) nextIndex = kept.length;
            if (i < nav.index) beforeCount++;
            kept.push(m);
        }
        if (!kept.length) { hideSearchNav(); return; }
        if (!current || !alive.has(current.bid)) nextIndex = Math.min(beforeCount, kept.length - 1);
        nav.matches = kept;
        nav.index = clamp(nextIndex, 0, kept.length - 1);
        updateSearchNavBar();
    }
    /** 搜索结果浮条：上一条 / 下一条（只在跳进正文后用，不遮挡搜索面板） */
    function hideSearchNav() {
        state.searchNav = null;
        const bar = $('searchJumpBar');
        if (bar) bar.hidden = true;
    }
    function updateSearchNavBar() {
        const nav = state.searchNav;
        const bar = $('searchJumpBar');
        if (!bar) return;
        if (!nav || !Array.isArray(nav.matches) || !nav.matches.length) { bar.hidden = true; return; }
        bar.hidden = false;
        $('searchJumpPos').textContent = `${nav.index + 1} / ${nav.matches.length}`;
        $('searchJumpPrev').disabled = nav.index <= 0;
        $('searchJumpNext').disabled = nav.index >= nav.matches.length - 1;
    }
    function stepSearchNav(delta) {
        const nav = state.searchNav;
        if (!nav || !Array.isArray(nav.matches)) return false;
        const next = clamp((Number(nav.index) || 0) + (Number(delta) || 0), 0, nav.matches.length - 1);
        if (next === nav.index) return false;
        const m = nav.matches[next];
        if (!m) return false;
        nav.index = next;
        hideSearchSheet();
        jumpToLocation(m.chapter, m.bid, m.part, m.offset, '');
        state.searchNav = nav;
        updateSearchNavBar();
        return true;
    }
    function jumpToSearchNavMatch(index) {
        const nav = state.searchNav;
        if (!nav || !nav.matches[index]) return false;
        return stepSearchNav(index - (Number(nav.index) || 0));
    }
    function closeReaderMenu() {
        const menu = $('readerMenu');
        const btn = $('menuTopBtn');
        if (menu) menu.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    function openReaderMenu() {
        if (!state.book || state.animating || !state.chromeVisible) return;
        const menu = $('readerMenu');
        const btn = $('menuTopBtn');
        if (!menu || !btn) return;
        updateBookmarkUI();
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
    }
