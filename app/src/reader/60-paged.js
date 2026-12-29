    function prefersReducedMotion() {
        try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
    }
    function animMs(ms) { return prefersReducedMotion() ? 1 : ms; }
    function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

    function clearPageTransients() {
        const vp = $('pageViewport');
        if (!vp) return;
        vp.querySelectorAll('.page-underlay').forEach(n => n.remove());
        const stage = $('curlStage');
        if (!stage) return;
        stage.hidden = true;
        stage.style.visibility = '';
        const sheet = $('curlSheet');
        const content = $('curlSheetContent');
        const back = $('curlBack');
        if (sheet) {
            sheet.style.transition = 'none';
            sheet.style.clipPath = '';
        }
        if (content) content.replaceChildren();
        if (back) {
            back.style.transition = 'none';
            back.style.clipPath = '';
        }
    }

    /** p=0：当前页完整盖在上面；p→1：斜折线向左走，纸背从左下角卷起，露出底下的下一页。 */
    function setCurlProgress(tr, p) {
        const width = tr.width || state.pageWidth || 360;
        const height = tr.height || (tr.height = $('pageViewport').clientHeight || 1);
        const q = clamp(Number(p) || 0, 0, 1);
        tr.progress = q;
        // 折线随进度轻微倾斜（中段最斜），起止两端回到直线，避免初始/落定时露出缺口。
        const baseFold = width * (1 - q);
        const tilt = width * 0.18 * Math.sin(Math.PI * q);
        const topFold = clamp(baseFold + tilt, 0, width);
        const bottomFold = clamp(baseFold - tilt, 0, width);
        tr.sheet.style.clipPath = `polygon(0px 0px, ${topFold.toFixed(2)}px 0px, ${bottomFold.toFixed(2)}px ${height}px, 0px ${height}px)`;
        const topLeft = 2 * topFold - width;
        const bottomLeft = 2 * bottomFold - width;
        tr.back.style.clipPath = `polygon(${topLeft.toFixed(2)}px 0px, ${topFold.toFixed(2)}px 0px, ${bottomFold.toFixed(2)}px ${height}px, ${bottomLeft.toFixed(2)}px ${height}px)`;
    }

    /** 拖拽松手/程序化翻页：两层 clip-path 同步走 CSS 过渡，纸背的投影由父层的 drop-shadow 自动跟随。 */
    function animateCurlProgress(tr, toProgress, duration) {
        const total = animMs(duration);
        const to = clamp(toProgress, 0, 1);
        void tr.sheet.offsetWidth;
        const easing = 'cubic-bezier(.22,.61,.36,1)';
        tr.sheet.style.transition = `clip-path ${total}ms ${easing}`;
        tr.back.style.transition = `clip-path ${total}ms ${easing}`;
        setCurlProgress(tr, to);
        return sleep(total + 36).then(() => {
            setCurlProgress(tr, to);
        });
    }

    function prepareColumnStyle(flow, width) {
        flow.style.columnWidth = Math.max(120, width - PAGE_GAP) + 'px';
        flow.style.columnGap = PAGE_GAP + 'px';
        flow.style.transition = 'none';
    }
    function countFlowPages(flow, width) {
        return Math.max(1, Math.round(flow.scrollWidth / Math.max(1, width)));
    }
    function buildChapterFlow(chapterIdx) {
        const flow = document.createElement('div');
        flow.className = 'page-flow chapter-article';
        flow.replaceChildren(buildChapterFragment(state.book.chapters[chapterIdx], chapterIdx));
        return flow;
    }
    function cloneBaseFlow() {
        const clone = $('pageFlow').cloneNode(true);
        clone.removeAttribute('id');
        clone.style.transition = 'none';
        return clone;
    }
    function setFlowX(flow, x, { animate = false, duration = 300 } = {}) {
        const ms = animMs(duration);
        flow.style.transition = animate ? `transform ${ms}ms cubic-bezier(.2,.72,.25,1)` : 'none';
        flow.style.transform = `translate3d(${x}px,0,0)`;
    }
    /** 滚动宽度比整数页略短（列末尾差一点 padding），补上尾部让最后一页也能对齐。 */
    function syncPageScrollTail(flow, width) {
        const tail = $('pageScrollTail');
        if (!tail) return;
        if (state.settings.mode !== 'slide') { tail.hidden = true; return; }
        const missing = Math.max(0, state.pageCount * width - flow.scrollWidth);
        tail.hidden = missing <= 0;
        tail.style.left = (slideOrigin + flow.scrollWidth) + 'px';
        tail.style.width = missing + 'px';
    }
    function slidePageLeft(page) {
        return slideOrigin + (Number(page) || 0) * state.pageWidth;
    }
    function clearSlideNeighbors() {
        if (slideNeighborTimer) { clearTimeout(slideNeighborTimer); slideNeighborTimer = 0; }
        if (slideNeighborIdle) {
            try { if (typeof cancelIdleCallback === 'function') cancelIdleCallback(slideNeighborIdle); } catch (e) { /* ignore */ }
            slideNeighborIdle = 0;
        }
        if (slideWindow) {
            if (slideWindow.prev) slideWindow.prev.flow.remove();
            if (slideWindow.next) slideWindow.next.flow.remove();
        }
        slideWindow = null;
        slideOrigin = 0;
        const flow = $('pageFlow');
        if (flow) {
            flow.style.left = '';
            flow.style.right = '';
            flow.style.width = '';
            flow.removeAttribute('aria-hidden');
        }
    }
    function slideWindowMatches() {
        return Boolean(slideWindow && state.book && slideWindow.session === state.session && slideWindow.book === state.book &&
            slideWindow.chapter === state.chapter && slideWindow.width === state.pageWidth && slideWindow.book === state.book);
    }
    function slideNeighborReady(dir) {
        return slideWindowMatches() && Boolean(dir === 'next' ? slideWindow.next : slideWindow.prev);
    }
    function fillSlideNeighbors() {
        if (state.settings.mode !== 'slide' || !state.book || $('readerView').hidden || $('readerPaged').hidden) return false;
        if (!slideWindowMatches()) return false;
        const vp = $('pageViewport');
        const tail = $('pageScrollTail');
        const width = state.pageWidth;
        const total = state.book.chapters.length;
        let built = false;
        const add = (dir) => {
            const idx = state.chapter + (dir === 'next' ? 1 : -1);
            if (idx < 0 || idx >= total) return;
            if (dir === 'next' ? slideWindow.next : slideWindow.prev) return;
            const flow = buildChapterFlow(idx);
            flow.removeAttribute('id');
            flow.setAttribute('aria-hidden', 'true');
            prepareColumnStyle(flow, width);
            flow.style.right = 'auto';
            flow.style.width = width + 'px';
            flow.style.left = (dir === 'next' ? slideOrigin + state.pageCount * width : 0) + 'px';
            vp.insertBefore(flow, tail || null);
            const pages = countFlowPages(flow, width);
            if (dir === 'prev') {
                const left = slideOrigin - pages * width;
                if (left < 0) { flow.remove(); return; }
                flow.style.left = left + 'px';
            } else if (slideOrigin + state.pageCount * width + pages * width > 30000000) {
                flow.remove();
                return;
            }
            slideWindow[dir] = { flow, pages, chapter: idx };
            built = true;
        };
        add('next');
        add('prev');
        return built;
    }
    function cancelSlideNeighborSchedule() {
        if (slideNeighborTimer) { clearTimeout(slideNeighborTimer); slideNeighborTimer = 0; }
        if (slideNeighborIdle) {
            try { if (typeof cancelIdleCallback === 'function') cancelIdleCallback(slideNeighborIdle); } catch (e) { /* ignore */ }
            slideNeighborIdle = 0;
        }
    }
    function scheduleSlideNeighbors(force = false) {
        if (state.settings.mode !== 'slide' || !state.book || $('readerView').hidden || $('readerPaged').hidden) return;
        const wantsNext = state.chapter < state.book.chapters.length - 1;
        const wantsPrev = state.chapter > 0;
        if (slideWindowMatches() && Boolean(slideWindow.next) === wantsNext && Boolean(slideWindow.prev) === wantsPrev) return;
        if (!force && (slideNeighborTimer || slideNeighborIdle)) return;
        if (force) cancelSlideNeighborSchedule();
        const session = state.session, book = state.book, chapter = state.chapter;
        slideNeighborTimer = setTimeout(() => {
            slideNeighborTimer = 0;
            if (state.settings.mode !== 'slide' || !state.book || state.session !== session || state.book !== book || state.chapter !== chapter || $('readerView').hidden || $('readerPaged').hidden) return;
            if (state.animating || gesture) { scheduleSlideNeighbors(); return; }
            const run = () => {
                slideNeighborIdle = 0;
                if (state.settings.mode !== 'slide' || !state.book || state.session !== session || state.book !== book || state.chapter !== chapter || $('readerView').hidden || $('readerPaged').hidden) return;
                if (state.animating || gesture) { scheduleSlideNeighbors(); return; }
                fillSlideNeighbors();
            };
            if (typeof requestIdleCallback === 'function') slideNeighborIdle = requestIdleCallback(run, { timeout: 900 });
            else slideNeighborTimer = setTimeout(run, 80);
        }, 260);
    }
    function animateSlideScrollTo(left) {
        const vp = $('pageViewport');
        const max = Math.max(0, vp.scrollWidth - vp.clientWidth);
        const target = clamp(Number(left) || 0, 0, max);
        const start = vp.scrollLeft;
        if (prefersReducedMotion() || Math.abs(start - target) < 0.5) {
            vp.scrollLeft = target;
            return Promise.resolve();
        }
        const duration = 300;
        return new Promise(resolve => {
            const startedAt = performance.now();
            const tick = now => {
                const p = clamp((now - startedAt) / duration, 0, 1);
                const eased = 1 - Math.pow(1 - p, 3);
                vp.scrollLeft = start + (target - start) * eased;
                if (p < 1) requestAnimationFrame(tick);
                else { vp.scrollLeft = target; resolve(); }
            };
            requestAnimationFrame(tick);
        });
    }
    function commitSlidePage(page) {
        const width = state.pageWidth;
        state.page = clamp(Math.floor(Number(page) || 0), 0, state.pageCount - 1);
        const vp = $('pageViewport');
        const left = slidePageLeft(state.page);
        if (Math.abs(vp.scrollLeft - left) > 0.5) vp.scrollLeft = left;
        updatePagedChrome();
        updateProgressUI();
        saveProgressNow();
        scheduleSlideNeighbors();
    }
    async function animateSlideCrossChapter(dir, session) {
        if (!slideNeighborReady(dir) || !state.book) return null;
        const target = dir === 'next' ? slideWindow.next : slideWindow.prev;
        if (!target || target.chapter !== state.chapter + (dir === 'next' ? 1 : -1)) return null;
        const left = dir === 'next' ? slideOrigin + state.pageCount * state.pageWidth : slideOrigin - state.pageWidth;
        await animateSlideScrollTo(left);
        if (session !== state.session || !state.book || !slideNeighborReady(dir)) return null;
        return promoteSlideNeighbor(dir);
    }
    function promoteSlideNeighbor(dir) {
        if (!slideNeighborReady(dir)) return false;
        const win = slideWindow;
        const target = dir === 'next' ? win.next : win.prev;
        const oldFlow = $('pageFlow');
        if (!oldFlow || !target) return false;
        const oldPages = state.pageCount;
        const oldChapter = state.chapter;
        const oldOrigin = slideOrigin;
        const width = state.pageWidth;
        if (dir === 'next') {
            if (win.prev) win.prev.flow.remove();
            oldFlow.removeAttribute('id');
            oldFlow.setAttribute('aria-hidden', 'true');
            target.flow.id = 'pageFlow';
            target.flow.removeAttribute('aria-hidden');
            slideOrigin = oldOrigin + oldPages * width;
            state.chapter = target.chapter;
            state.page = 0;
            state.pageCount = target.pages;
            slideWindow = { ...win, chapter: target.chapter, prev: { flow: oldFlow, pages: oldPages, chapter: oldChapter }, next: null };
        } else {
            if (win.next) win.next.flow.remove();
            oldFlow.removeAttribute('id');
            oldFlow.setAttribute('aria-hidden', 'true');
            target.flow.id = 'pageFlow';
            target.flow.removeAttribute('aria-hidden');
            slideOrigin = oldOrigin - target.pages * width;
            state.chapter = target.chapter;
            state.page = target.pages - 1;
            state.pageCount = target.pages;
            slideWindow = { ...win, chapter: target.chapter, prev: null, next: { flow: oldFlow, pages: oldPages, chapter: oldChapter } };
        }
        state.pageWidth = width;
        state.pageScrollWidth = target.flow.scrollWidth;
        syncPageScrollTail(target.flow, width);
        $('pageViewport').scrollLeft = slidePageLeft(state.page);
        dismissSelection();
        const total = state.book.chapters.length;
        const idx = state.chapter;
        $('readerChapterMini').textContent = `第 ${idx + 1} / ${total} 章`;
        $('chapterPos').textContent = `${idx + 1} / ${total}`;
        $('prevChapter').disabled = idx <= 0;
        $('nextChapter').disabled = idx >= total - 1;
        $('prevChapterBar').disabled = idx <= 0;
        $('nextChapterBar').disabled = idx >= total - 1;
        updateTocActive();
        updateCornerInfo();
        updateVersionButton();
        updateProgressUI();
        saveProgressNow();
        scheduleSlideNeighbors(true);
        return true;
    }

    /** 按当前纸面宽度重新分列（更改字号/行距/旋转后也会走这里），并回到 ratio 对应的页。 */
    function layoutPaged({ ratio = 0, page = null } = {}) {
        if (!state.book) return;
        clearSlideNeighbors();
        const vp = $('pageViewport');
        const flow = $('pageFlow');
        let width = Math.floor(vp.clientWidth || 0);
        if (width < 40) width = Math.floor(window.innerWidth || 360);
        state.pageWidth = width;
        prepareColumnStyle(flow, width);
        state.pageScrollWidth = flow.scrollWidth;
        state.pageCount = countFlowPages(flow, width);
        let p = page;
        if (p == null || !Number.isFinite(Number(p))) {
            p = Math.round(clamp(ratio, 0, 1) * (state.pageCount - 1));
        }
        state.page = clamp(Math.floor(Number(p) || 0), 0, state.pageCount - 1);
        flow.style.clipPath = '';
        slideWindow = { session: state.session, book: state.book, width, chapter: state.chapter, prev: null, next: null };
        if (state.settings.mode === 'slide') {
            slideOrigin = SLIDE_NEIGHBOR_PAD_PAGES * width;
            flow.style.transition = 'none';
            flow.style.transform = 'none';
            flow.style.left = slideOrigin + 'px';
            flow.style.right = 'auto';
            flow.style.width = width + 'px';
            syncPageScrollTail(flow, width);
            vp.scrollLeft = slidePageLeft(state.page);
        } else {
            vp.scrollLeft = 0;
            setFlowX(flow, -state.page * width);
            syncPageScrollTail(flow, width);
        }
        updatePagedChrome();
        updateProgressUI();
        scheduleSlideNeighbors();
    }
    function updatePagedChrome() {
        if (!state.book) return;
        const total = state.book.chapters.length;
        const p = Math.min(state.page + 1, state.pageCount);
        $('readerChapterMini').textContent = `第 ${state.chapter + 1} / ${total} 章 · ${p} / ${state.pageCount} 页`;
    }
    function updateProgressUI() {
        if (!state.book) return;
        const ratio = currentReadingRatio();
        const overall = (state.chapter + ratio) / Math.max(1, state.book.chapters.length);
        const width = (clamp(overall, 0, 1) * 100).toFixed(2) + '%';
        const fill = $('progressFill');
        if (fill && fill.style.width !== width) fill.style.width = width;
        updateCornerInfo(ratio);
        updateBookmarkUI(ratio);
    }

    /* ── 沉浸阅读的四角信息：书名 / 时间+电量 / 章节名 / 阅读进度 ── */
    function updateCornerClock() {
        const d = new Date();
        const el = $('cornerClock');
        if (el) el.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    function paintCornerBattery() {
        const fill = $('cornerBatteryFill');
        const text = $('cornerBatteryText');
        if (!fill || !text) return;
        if (batteryPercent == null) {
            fill.style.width = '0%';
            text.textContent = '--%';
            return;
        }
        const pct = clamp(Math.round(Number(batteryPercent) || 0), 0, 100);
        fill.style.width = pct + '%';
        text.textContent = pct + '%';
    }
    function refreshBattery() {
        try {
            const native = window.SrBookNative;
            if (native && typeof native.getBatteryPercent === 'function') {
                const level = Number(native.getBatteryPercent());
                if (Number.isFinite(level) && level >= 0) {
                    batteryPercent = level;
                    paintCornerBattery();
                    return;
                }
            }
        } catch (e) { /* 浏览器或旧壳没有电量桥 */ }
        try {
            if (navigator.getBattery) {
                navigator.getBattery().then(b => {
                    batteryPercent = Math.round(b.level * 100);
                    paintCornerBattery();
                    if (!batteryListening) {
                        batteryListening = true;
                        b.addEventListener('levelchange', () => {
                            batteryPercent = Math.round(b.level * 100);
                            paintCornerBattery();
                        });
                    }
                }).catch(() => {});
            }
        } catch (e) { /* ignore */ }
    }
    let cornerTitleCache = null;
    function updateCornerInfo(ratioOverride) {
        if (!state.book) return;
        const total = state.book.chapters.length;
        const ch = state.book.chapters[state.chapter];
        const regex = state.chapterTitleRegex || '';
        // v1.2.8：滚动每帧都调用；书的对象/章节/章名正则没变时复用标题解析结果，
        // 不再每帧把整章文本 join 起来跑章节名正则。编辑/重命名/批注保存都会换新的 book 对象，缓存自然失效。
        if (!cornerTitleCache || cornerTitleCache.book !== state.book || cornerTitleCache.chapter !== state.chapter || cornerTitleCache.ch !== ch || cornerTitleCache.regex !== regex) {
            cornerTitleCache = { book: state.book, chapter: state.chapter, ch, regex, chapterTitle: getChapterTitle(ch, state.chapter) };
        }
        const bookTitle = state.book.title || '未命名';
        const bookEl = $('cornerBookTitle');
        if (bookEl && bookEl.textContent !== bookTitle) bookEl.textContent = bookTitle;
        const chapterEl = $('cornerChapterTitle');
        if (chapterEl && chapterEl.textContent !== cornerTitleCache.chapterTitle) chapterEl.textContent = cornerTitleCache.chapterTitle;
        const ratio = typeof ratioOverride === 'number' && Number.isFinite(ratioOverride) ? ratioOverride : currentReadingRatio();
        const overall = (state.chapter + ratio) / Math.max(1, total);
        const pct = Math.round(clamp(overall, 0, 1) * 1000) / 10;
        const pctText = pct.toFixed(1).replace(/\.0$/, '') + '%';
        const progressEl = $('cornerProgress');
        if (progressEl && progressEl.textContent !== pctText) progressEl.textContent = pctText;
    }
    function startCornerStatus() {
        updateCornerClock();
        refreshBattery();
        if (clockTimer) clearInterval(clockTimer);
        clockTimer = setInterval(() => {
            updateCornerClock();
            refreshBattery();
        }, 30000);
    }

    /** 菜单隐藏时只显示正文+四角信息；菜单显示时上下栏滑入。系统栏由 Android 壳在进入/离开阅读时一起切换。 */
    function setChromeVisible(visible) {
        state.chromeVisible = Boolean(visible);
        const rv = $('readerView');
        if (!rv) return;
        rv.classList.toggle('chrome-on', state.chromeVisible);
        const top = $('readerTopChrome');
        const bottom = $('readerBottomChrome');
        if (top) top.inert = !state.chromeVisible;
        if (bottom) bottom.inert = !state.chromeVisible;
        if (state.chromeVisible) {
            updateCornerClock();
            refreshBattery();
        }
        if (!state.chromeVisible) closeReaderMenu();
    }
    function toggleChrome() {
        if (!state.book || state.animating || gesture) return;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden) return;
        setChromeVisible(!state.chromeVisible);
    }
    const TAP_ZONE_LIMITS = { top: 0.20, bottom: 0.24, left: 0.26, right: 0.26 };
    function getTapZone(x, y) {
        const surface = state.settings.mode === 'scroll' ? $('readerScroll') : $('pageViewport');
        const r = surface.getBoundingClientRect();
        if (!r.width || !r.height) return 'center';
        if (y < r.top + r.height * TAP_ZONE_LIMITS.top) return 'top';
        if (y > r.bottom - r.height * TAP_ZONE_LIMITS.bottom) return 'bottom';
        if (x < r.left + r.width * TAP_ZONE_LIMITS.left) return 'left';
        if (x > r.right - r.width * TAP_ZONE_LIMITS.right) return 'right';
        return 'center';
    }
    function scrollReaderByPage(dir) {
        const sc = $('readerScroll');
        const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
        if (max <= 0) { toast(dir > 0 ? '已经在底部了' : '已经在顶部了'); return; }
        const amount = Math.max(80, sc.clientHeight - state.settings.fontSize * state.settings.lineHeight * 1.5);
        const target = clamp(sc.scrollTop + dir * amount, 0, max);
        if (Math.abs(target - sc.scrollTop) < 1) { toast(dir > 0 ? '已经在底部了' : '已经在顶部了'); return; }
        try { sc.scrollTo({ top: target, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); }
        catch (e) { sc.scrollTop = target; }
    }
    function performTapAction(action) {
        if (!state.book || state.animating || gesture) return false;
        if (action === 'prevPage') {
            if (state.settings.mode === 'scroll') scrollReaderByPage(-1);
            else void turnPage('prev');
            return true;
        }
        if (action === 'nextPage') {
            if (state.settings.mode === 'scroll') scrollReaderByPage(1);
            else void turnPage('next');
            return true;
        }
        if (action === 'prevChapter') {
            if (state.chapter <= 0) { toast('已经是第一章'); return false; }
            goChapter(state.chapter - 1, 'prev');
            return true;
        }
        if (action === 'nextChapter') {
            if (state.chapter >= state.book.chapters.length - 1) { toast('已经是最后一章'); return false; }
            goChapter(state.chapter + 1, 'next');
            return true;
        }
        if (action === 'toggleChrome') { toggleChrome(); return true; }
        if (action === 'toggleBookmark') return toggleBookmarkAtCurrent();
        if (action === 'openToc') { openToc(); return true; }
        if (action === 'openSettings') { openSettings(); return true; }
        return false;
    }
    function handleReaderTap(x, y) {
        if (!state.book || state.animating || gesture) return false;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden) return false;
        if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) {
            if (state.chromeVisible) setChromeVisible(false); else toggleChrome();
            return true;
        }
        const zone = getTapZone(x, y);
        const action = (state.settings.tapZones || DEFAULT_TAP_ZONES)[zone] || 'none';
        if (state.chromeVisible) {
            setChromeVisible(false);
            if (zone === 'center' || action === 'none' || action === 'toggleChrome') return true;
            return performTapAction(action);
        }
        if (zone === 'center') { toggleChrome(); return true; }
        return performTapAction(action);
    }
    function performSwipeAction(direction) {
        if (direction !== 'down' || !state.book || state.animating || gesture) return false;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden || state.chromeVisible) return false;
        const action = state.settings.swipeDown || DEFAULT_SETTINGS.swipeDown;
        return performTapAction(action);
    }
    function setNativeImmersive(hidden) {
        try { window.SrBookNative?.setImmersive?.(Boolean(hidden)); } catch (e) { /* 浏览器里没有 Android 壳 */ }
    }

    function getAdjacentTarget(dir) {
        if (!state.book) return null;
        if (dir === 'next') {
            if (state.page < state.pageCount - 1) return { chapter: state.chapter, page: state.page + 1, cross: false };
            if (state.chapter < state.book.chapters.length - 1) return { chapter: state.chapter + 1, page: 0, cross: true };
            return null;
        }
        if (state.page > 0) return { chapter: state.chapter, page: state.page - 1, cross: false };
        if (state.chapter > 0) return { chapter: state.chapter - 1, page: -1, cross: true };
        return null;
    }

    /* ── 仿真翻页：把纸背沿卷曲折线翻过去，跟着手指走 ── */
    function setupFlip(dir, target) {
        const width = state.pageWidth;
        const stage = $('curlStage');
        const sheet = $('curlSheet');
        const content = $('curlSheetContent');
        const back = $('curlBack');
        clearPageTransients();
        if (dir === 'next') {
            const oldFlow = cloneBaseFlow();
            oldFlow.style.transform = `translate3d(${-state.page * width}px,0,0)`;
            content.replaceChildren(oldFlow);
            if (target.cross) {
                const underFlow = buildChapterFlow(target.chapter);
                const under = document.createElement('div');
                under.className = 'page-underlay';
                under.setAttribute('aria-hidden', 'true');
                under.appendChild(underFlow);
                $('pageViewport').appendChild(under);
                prepareColumnStyle(underFlow, width);
                const pages = countFlowPages(underFlow, width);
                target.page = 0;
                target.pages = pages;
                setFlowX(underFlow, 0);
            } else {
                // 同章：底下的 pageFlow 直接显示目标页，上面只盖一张当前页的克隆。
                target.pages = state.pageCount;
                setFlowX($('pageFlow'), -target.page * width);
            }
            const tr = {
                dir, width, target, sheet, back,
                startProgress: 0, endProgress: 1, progress: 0,
                session: state.session, bounceBackBase: !target.cross,
            };
            setCurlProgress(tr, 0);
            stage.style.visibility = '';
            stage.hidden = false;
            return tr;
        }

        // 往回翻：底下仍是当前页；上一层放“上一页”的完整克隆。
        // 初始让上一页处于已卷走的状态（p=1，看不见），往回翻到 p=0 盖住当前页。
        let prevFlow;
        const tr = {
            dir, width, target, sheet, back,
            startProgress: 1, endProgress: 0, progress: 1,
            session: state.session, bounceBackBase: false,
        };
        if (target.cross) {
            prevFlow = buildChapterFlow(target.chapter);
            content.replaceChildren(prevFlow);
            stage.style.visibility = 'hidden';
            stage.hidden = false;
            prepareColumnStyle(prevFlow, width);
            const pages = countFlowPages(prevFlow, width);
            target.page = pages - 1;
            target.pages = pages;
            setFlowX(prevFlow, -target.page * width);
        } else {
            prevFlow = cloneBaseFlow();
            target.pages = state.pageCount;
            prevFlow.style.transform = `translate3d(${-target.page * width}px,0,0)`;
            content.replaceChildren(prevFlow);
            stage.style.visibility = 'hidden';
            stage.hidden = false;
        }
        setCurlProgress(tr, 1);
        stage.style.visibility = '';
        return tr;
    }
    function commitFlip(tr) {
        if (!state.book || tr.session !== state.session) return false;
        const target = tr.target;
        if (!target.cross) {
            state.page = clamp(target.page, 0, state.pageCount - 1);
            setFlowX($('pageFlow'), -state.page * tr.width);
            clearPageTransients();
            updatePagedChrome();
            updateProgressUI();
            saveProgressNow();
            return true;
        }
        saveProgressNow();
        renderChapter(target.chapter, { targetPage: target.page, animateDir: '' });
        return true;
    }
    async function finishFlipDrag(g, complete) {
        const tr = g.flip;
        if (!tr || g.session !== state.session) return false;
        if (complete) {
            await animateCurlProgress(tr, tr.endProgress, 480);
            if (g.session !== state.session || !state.book) return false;
            return commitFlip(tr);
        }
        await animateCurlProgress(tr, tr.startProgress, 260);
        if (g.session !== state.session) return false;
        if (tr.bounceBackBase) setFlowX($('pageFlow'), -state.page * tr.width);
        clearPageTransients();
        return false;
    }

    function animatePagedEnter(dir) {
        if (prefersReducedMotion()) return;
        try {
            $('pageViewport').animate(
                [{ opacity: .35, transform: `translateX(${dir === 'next' ? 12 : -12}px)` }, { opacity: 1, transform: 'translateX(0)' }],
                { duration: 180, easing: 'ease-out' }
            );
        } catch (e) { /* 旧 WebView 没有 WAAPI 也不影响阅读 */ }
    }
