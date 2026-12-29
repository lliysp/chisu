    async function turnPage(dir, { silent = false } = {}) {
        if (!state.book || state.animating || gesture) return false;
        const mode = state.settings.mode;
        if (mode === 'scroll') return false;
        const target = getAdjacentTarget(dir);
        if (!target) {
            if (!silent) toast(dir === 'next' ? '已经是最后一页' : '已经是第一页');
            return false;
        }
        const session = state.session;
        state.animating = true;
        let trialFlip = null;
        try {
            if (mode === 'slide') {
                if (target.cross) {
                    if (slideNeighborReady(dir)) {
                        const promoted = await animateSlideCrossChapter(dir, session);
                        if (promoted) return true;
                        if (session !== state.session || !state.book) return false;
                    }
                    saveProgressNow();
                    renderChapter(target.chapter, { restoreRatio: target.page === 0 ? 0 : 1, animateDir: dir });
                    return true;
                }
                await animateSlideScrollTo(slidePageLeft(target.page));
                if (session !== state.session || !state.book) return false;
                commitSlidePage(target.page);
                return true;
            }
            trialFlip = setupFlip(dir, target);
            await animateCurlProgress(trialFlip, trialFlip.endProgress, 480);
            if (session !== state.session || !state.book) return false;
            return commitFlip(trialFlip);
        } catch (err) {
            console.warn('翻页失败', err);
            if (session === state.session) {
                if (trialFlip?.bounceBackBase) setFlowX($('pageFlow'), -state.page * trialFlip.width);
                clearPageTransients();
                toast('翻页失败，请再试一次');
            }
            return false;
        } finally {
            if (session === state.session) state.animating = false;
        }
    }

    /* ── 手势：横向拖动跟手，松手过阈值才翻；不拖动的轻触用来呼出/收起上下栏 ── */
    function pointerDown(e) {
        if (!state.book || state.settings.mode === 'scroll' || state.animating || gesture) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest?.('button, a, .underline-mark, input, textarea, select')) return;
        if (hasLiveSelection()) return;
        gesture = {
            id: e.pointerId, startX: e.clientX, startY: e.clientY, startTime: performance.now(),
            dir: null, locked: false, vertical: false, verticalDir: '', target: null, extra: null, flip: null,
            width: state.pageWidth, session: state.session, targetMode: state.settings.mode,
            startScroll: state.settings.mode === 'slide' ? $('pageViewport').scrollLeft : 0,
        };
        try { $('pageViewport').setPointerCapture(e.pointerId); } catch (err) { /* 旧内核忽略 */ }
    }
    function pointerMove(e) {
        const g = gesture;
        if (!g || e.pointerId !== g.id) return;
        if (g.session !== state.session) { gesture = null; return; }
        if (hasLiveSelection()) { gesture = null; return; }
        const rx = e.clientX - g.startX;
        const ry = e.clientY - g.startY;
        if (g.vertical) return;
        if (!g.locked) {
            if (Math.abs(rx) < 14 && Math.abs(ry) < 14) return;
            if (Math.abs(ry) > Math.abs(rx)) {
                g.vertical = true;
                g.verticalDir = ry > 0 ? 'down' : 'up';
                return;
            }
            g.locked = true;
            g.dir = rx < 0 ? 'next' : 'prev';
            g.target = getAdjacentTarget(g.dir);
            if (!g.target) return;
            if (g.targetMode === 'flip') {
                const tr = setupFlip(g.dir, g.target);
                g.flip = tr;
                g.target = tr.target;
            }
        }
        const signed = g.dir === 'next' ? Math.min(0, rx) : Math.max(0, rx);
        if (g.targetMode === 'slide') {
            const vp = $('pageViewport');
            const base = Number.isFinite(g.startScroll) ? g.startScroll : slideOrigin + state.page * (g.width || state.pageWidth);
            const pageWidth = g.width || state.pageWidth;
            let low = 0;
            let high = Math.max(0, vp.scrollWidth - vp.clientWidth);
            if (g.dir === 'next' && g.target) high = Math.min(high, slideOrigin + (g.target.cross ? state.pageCount : g.target.page) * pageWidth);
            else if (g.dir === 'prev' && g.target) low = Math.max(low, slideOrigin + (g.target.cross ? -1 : g.target.page) * pageWidth);
            vp.scrollLeft = clamp(base - signed, low, high);
        } else if (g.targetMode === 'flip' && g.flip) {
            const tr = g.flip;
            const progress = g.dir === 'next'
                ? clamp(-signed / tr.width, 0, 1)
                : 1 - clamp(signed / tr.width, 0, 1);
            setCurlProgress(tr, progress);
        }
    }
    async function endPointer(e, cancelled) {
        const g = gesture;
        if (!g || e.pointerId !== g.id) return;
        gesture = null;
        try { $('pageViewport').releasePointerCapture(g.id); } catch (err) { /* ignore */ }
        if (g.session !== state.session) return;
        if (hasLiveSelection()) return;
        if (!g.locked) {
            if (g.vertical) {
                const dy = e.clientY - g.startY;
                const dx = e.clientX - g.startX;
                if (!cancelled && g.verticalDir === 'down' && dy >= 36 && Math.abs(dx) <= dy) performSwipeAction('down');
                else if (!cancelled && Math.abs(dy) < 24 && Math.abs(dx) < 24) handleReaderTap(e.clientX, e.clientY);
                return;
            }
            if (!cancelled) handleReaderTap(e.clientX, e.clientY);
            return;
        }
        const rawX = e.clientX - g.startX;
        const signed = g.dir === 'next' ? Math.min(0, rawX) : Math.max(0, rawX);
        const dist = Math.abs(signed);
        const elapsed = Math.max(1, performance.now() - g.startTime);
        const threshold = Math.min(92, Math.max(36, (g.width || state.pageWidth) * 0.17));
        const complete = !cancelled && Boolean(g.target) && (dist >= threshold || (dist >= 28 && dist / elapsed > 0.35));
        if (g.targetMode === 'slide') {
            const width = g.width || state.pageWidth;
            if (dist < 24) {
                $('pageViewport').scrollLeft = slideOrigin + state.page * width;
                if (!cancelled) handleReaderTap(e.clientX, e.clientY);
                return;
            }
            state.animating = true;
            try {
                if (complete && g.target) {
                    if (g.target.cross) {
                        const promoted = slideNeighborReady(g.dir) ? await animateSlideCrossChapter(g.dir, g.session) : null;
                        if (g.session !== state.session || !state.book) return;
                        if (!promoted) {
                            saveProgressNow();
                            renderChapter(g.target.chapter, { restoreRatio: g.target.page === 0 ? 0 : 1, animateDir: g.dir });
                        }
                    } else {
                        await animateSlideScrollTo(slideOrigin + g.target.page * width);
                        if (g.session !== state.session || !state.book) return;
                        commitSlidePage(g.target.page);
                    }
                } else {
                    await animateSlideScrollTo(slideOrigin + state.page * width);
                }
            } catch (err) {
                console.warn('手势翻页失败', err);
                if (g.session === state.session) $('pageViewport').scrollLeft = slideOrigin + state.page * width;
            } finally {
                if (g.session === state.session) state.animating = false;
            }
            return;
        }
        if (!complete && dist < 24) {
            try {
                if (g.targetMode === 'flip') {
                    clearPageTransients();
                }
            } catch (err) { /* 忽略预览复位失败 */ }
            if (!cancelled) handleReaderTap(e.clientX, e.clientY);
            return;
        }
        if (g.targetMode === 'flip' && !g.target) return;
        state.animating = true;
        try {
            if (g.targetMode === 'flip') await finishFlipDrag(g, complete);
        } catch (err) {
            console.warn('手势翻页失败', err);
            if (g.session === state.session) {
                if (g.flip?.bounceBackBase) setFlowX($('pageFlow'), -state.page * g.flip.width);
                clearPageTransients();
            }
        } finally {
            if (g.session === state.session) state.animating = false;
        }
    }
    function handleKey(e) {
        if (!state.book || state.settings.mode === 'scroll') return;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden) return;
        if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); void turnPage('next'); }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); void turnPage('prev'); }
    }
    /** Android 原生壳拦截音量键后调用（通过 window.__readerVolumeKey）；返回 true 表示已处理。 */
    function handleVolumeKey(dir) {
        if (!state.book || state.settings.volumeKeys !== true || $('readerView').hidden) return false;
        if (!$('settingsSheet').hidden || !$('tocDrawer').hidden || !$('versionsSheet').hidden || !$('annotationSheet').hidden || !$('editSheet').hidden || !$('editPageSheet').hidden || !$('searchSheet').hidden || !$('readerMenu').hidden || !$('chapterRenameSheet').hidden || !$('chapterDeleteSheet').hidden || !$('markStyleSheet').hidden) return false;
        if (hasLiveSelection()) return false;
        if (dir === 'down') return performTapAction('nextPage');
        if (dir === 'up') return performTapAction('prevPage');
        return false;
    }
    window.__readerVolumeKey = function (dir) {
        try { return handleVolumeKey(dir) ? '1' : '0'; } catch (e) { return '0'; }
    };
    function handleResize() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            if (!state.book || state.settings.mode === 'scroll' || $('readerPaged').hidden || state.animating || gesture) return;
            const ratio = currentReadingRatio();
            clearPageTransients();
            layoutPaged({ ratio });
            saveProgressNow();
        }, 90);
    }
    let scrollProgressFrame = 0;
    function bindReader() {
        $('backBtn').addEventListener('click', closeReader);
        // 系统浮动 ActionMode 在长按的早期就可能已经启动，不能等 selectionchange 才关；
        // 在正文上按下时先把原生壳的抑制开关拨到 true，输入框仍保留系统剪贴板菜单。
        document.addEventListener('pointerdown', e => {
            if (!$('readerView').hidden) setNativeSelectionMenuSuppressed(!isEditableElement(e.target));
        }, true);
        document.addEventListener('focusin', e => {
            if (!$('readerView').hidden && isEditableElement(e.target)) setNativeSelectionMenuSuppressed(false);
        });
        $('readerView').addEventListener('click', e => {
            const annMark = e.target.closest?.('.underline-mark[data-ann-id]');
            if (annMark) {
                e.preventDefault();
                e.stopPropagation();
                closeReaderMenu();
                dismissSelection();
                openAnnotationPreview(annMark.dataset.annId);
                return;
            }
            if (!$('readerMenu').hidden && !e.target.closest?.('#readerMenu, #menuTopBtn')) closeReaderMenu();
            const hideBtn = e.target.closest?.('.user-hide-btn');
            if (hideBtn && hideBtn.dataset.mid) {
                e.preventDefault();
                e.stopPropagation();
                void setUserMessageHidden(hideBtn.dataset.mid, true);
                return;
            }
            const showBtn = e.target.closest?.('.user-show-btn');
            if (!showBtn || !showBtn.dataset.mid) return;
            e.preventDefault();
            e.stopPropagation();
            void setUserMessageHidden(showBtn.dataset.mid, false);
        });
        $('bookmarkTopBtn').addEventListener('click', () => toggleBookmarkAtCurrent());
        $('prevChapter').addEventListener('click', () => goChapter(state.chapter - 1, 'prev'));
        $('nextChapter').addEventListener('click', () => goChapter(state.chapter + 1, 'next'));
        $('prevChapterBar').addEventListener('click', () => goChapter(state.chapter - 1, 'prev'));
        $('nextChapterBar').addEventListener('click', () => goChapter(state.chapter + 1, 'next'));
        $('readerScroll').addEventListener('scroll', () => {
            if (state.settings.mode !== 'scroll') return;
            scheduleSaveProgress();
            // v1.2.8：一帧最多刷一次进度/书签/四角信息，滚动密集触发时不再每个事件都跑一遍热路径。
            if (scrollProgressFrame) return;
            scrollProgressFrame = requestAnimationFrame(() => {
                scrollProgressFrame = 0;
                if (!state.book || state.settings.mode !== 'scroll' || $('readerView').hidden) return;
                updateProgressUI();
            });
        }, { passive: true });
        const scEl = $('readerScroll');
        scEl.addEventListener('touchstart', e => {
            scrollSwipe = null;
            if (e.target.closest?.('button, a, .underline-mark')) return;
            if (hasLiveSelection()) return;
            if (state.settings.mode !== 'scroll' || !state.book || state.animating || state.chromeVisible) return;
            if (e.touches.length !== 1 || scEl.scrollTop > 0.5) return;
            const t = e.touches[0];
            scrollSwipe = { id: t.identifier, startX: t.clientX, startY: t.clientY };
        }, { passive: true });
        scEl.addEventListener('touchmove', e => {
            const s = scrollSwipe;
            if (!s) return;
            const t = [...e.touches].find(x => x.identifier === s.id);
            if (!t) { scrollSwipe = null; return; }
            if (hasLiveSelection()) { scrollSwipe = null; return; }
            const dx = t.clientX - s.startX;
            const dy = t.clientY - s.startY;
            if ((Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) || dy < -10) scrollSwipe = null;
        }, { passive: true });
        scEl.addEventListener('touchend', e => {
            const s = scrollSwipe;
            scrollSwipe = null;
            if (!s) return;
            const t = [...(e.changedTouches || [])].find(x => x.identifier === s.id);
            if (!t) return;
            if (hasLiveSelection()) return;
            const dx = t.clientX - s.startX;
            const dy = t.clientY - s.startY;
            if (dy >= 36 && Math.abs(dx) <= dy) {
                suppressScrollClickUntil = performance.now() + 450;
                performSwipeAction('down');
            }
        }, { passive: true });
        scEl.addEventListener('touchcancel', () => { scrollSwipe = null; }, { passive: true });
        $('readerScroll').addEventListener('click', e => {
            if (state.settings.mode !== 'scroll' || !state.book || state.animating) return;
            if (performance.now() < suppressScrollClickUntil) { suppressScrollClickUntil = 0; return; }
            if (e.target.closest?.('button, a, .underline-mark')) return;
            const sel = window.getSelection?.();
            if (sel && String(sel).trim()) return;
            handleReaderTap(e.clientX, e.clientY);
        });
        const vp = $('pageViewport');
        vp.addEventListener('pointerdown', pointerDown);
        vp.addEventListener('pointermove', pointerMove);
        vp.addEventListener('pointerup', e => { void endPointer(e, false); });
        vp.addEventListener('pointercancel', e => { void endPointer(e, true); });
        document.addEventListener('keydown', handleKey);
        window.addEventListener('resize', handleResize);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') saveProgressNow();
            else if (state.book) {
                setNativeImmersive(true);
                updateCornerClock();
                refreshBattery();
            }
        });
        window.addEventListener('pagehide', saveProgressNow);
        window.addEventListener('blur', saveProgressNow);
    }
    function bindVersions() {
        $('versionTopBtn').addEventListener('click', openVersions);
        $('versionsClose').addEventListener('click', closeVersions);
        $('versionsMask').addEventListener('click', closeVersions);
        $('versionsList').addEventListener('click', e => {
            const btn = e.target.closest?.('.version-step');
            if (!btn || !btn.dataset.mid) return;
            e.preventDefault();
            e.stopPropagation();
            void switchMessageVersion(btn.dataset.mid, Number(btn.dataset.verDir) || 1);
        });
        document.addEventListener('click', e => {
            const mark = e.target.closest?.('.inline-version-mark');
            if (!mark || !mark.dataset.mid) return;
            e.preventDefault();
            e.stopPropagation();
            void switchMessageVersion(mark.dataset.mid, 1);
        });
    }
    function goChapter(idx, dir) {
        if (!state.book || state.animating) return;
        if (idx < 0 || idx >= state.book.chapters.length) return;
        saveProgressNow();
        renderChapter(idx, { restoreRatio: 0, animateDir: dir });
        setChromeVisible(false);
    }
