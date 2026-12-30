    async function commitBookChange(newBook, { successMessage = '', render = true } = {}) {
        const oldBook = state.book;
        if (!oldBook || state.animating) return false;
        const ratio = currentReadingRatio();
        const chapter = state.chapter;
        state.animating = true;
        try {
            await saveBook(newBook, { keepAddedAt: true });
        } catch (err) {
            console.warn('保存修改失败', err);
            state.animating = false;
            toast('保存失败，内容没有改动');
            return false;
        }
        if (state.book !== oldBook) return false;
        state.book = newBook;
        state.animating = false;
        if (render) renderChapter(chapter, { restoreRatio: ratio, animateDir: '' });
        if (!$('tocDrawer').hidden) renderToc();
        void refreshShelf();
        if (successMessage) toast(successMessage, 2000);
        return true;
    }
    function hasLiveSelection() {
        try { const sel = window.getSelection && window.getSelection(); return Boolean(sel && String(sel).trim()); } catch (e) { return false; }
    }
    /**
     * 正文选中时让原生壳把 WebView 自带的浮动 ActionMode 换成不绘制的占位模式，
     * 避免系统菜单盖住应用自己的工具条；选区、拖动手柄和浏览器自带的复制仍然可用。
     * 输入框聚焦/离开选区时必须解除，否则会连名字、备注等输入框的剪切复制菜单一起禁掉。
     */
    function setNativeSelectionMenuSuppressed(suppressed) {
        const next = Boolean(suppressed);
        const bridge = window.SrBookNative;
        if (!bridge || typeof bridge.setSelectionMenuSuppressed !== 'function') return;
        if (nativeSelectionMenuSuppressed === next) return;
        try {
            bridge.setSelectionMenuSuppressed(next);
            nativeSelectionMenuSuppressed = next;
        } catch (err) {
            console.warn('正文选区菜单开关设置失败', err);
        }
    }
    function isEditableElement(target) {
        return Boolean(target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]'));
    }
    function hideAnnotationToolbar() {
        const bar = $('annotToolbar');
        if (bar) bar.hidden = true;
        pendingSelection = null;
        setNativeSelectionMenuSuppressed(false);
    }
    function clearNativeSelection() {
        try { window.getSelection && window.getSelection().removeAllRanges(); } catch (e) { /* ignore */ }
    }
    function dismissSelection() {
        clearNativeSelection();
        hideAnnotationToolbar();
        selectionLock = null;
    }
    function selectionKeyElement(node) {
        const el = node && node.nodeType === 1 ? node : node && node.parentElement;
        return el && el.closest ? el.closest('[data-ann-key]') : null;
    }
    function markOffsetInElement(el, node, offset) {
        const range = document.createRange();
        range.selectNodeContents(el);
        range.setEnd(node, offset);
        return range.toString().length;
    }
    function rangeForOffsets(root, start, end) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let node, acc = 0, gotStart = false, gotEnd = false;
        while ((node = walker.nextNode())) {
            const len = node.nodeValue.length;
            if (!gotStart && start < acc + len) {
                range.setStart(node, Math.max(0, start - acc));
                gotStart = true;
            }
            if (start <= acc + len && end <= acc + len) {
                range.setEnd(node, Math.max(0, end - acc));
                gotEnd = true;
                break;
            }
            acc += len;
        }
        return gotStart && gotEnd ? range : null;
    }
    function selectionRootFor(el) {
        return el && el.closest ? el.closest('#chapterArticle, #pageFlow') : null;
    }
    /** 取得这次选词允许落到的正文段：左右翻页只在本页可见的段落里选，上下滑动可在整章内选。 */
    function selectionAllowedElements(root, requiredEl) {
        const all = Array.from(root.querySelectorAll('[data-ann-key]'));
        if (state.settings.mode !== 'slide') return all;
        const vp = $('pageViewport').getBoundingClientRect();
        const visible = all.filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.right > vp.left + 1 && r.left < vp.right - 1 && r.bottom > vp.top + 1 && r.top < vp.bottom - 1;
        });
        if (requiredEl && !visible.includes(requiredEl)) return all;
        if (!visible.length) return all;
        return visible;
    }
    /** 把当前 DOM Range 拆成允许段落里的片段；跨段选区会得到多段。 */
    function selectionSpansInElements(elements, range) {
        const out = [];
        if (!Array.isArray(elements) || !range) return out;
        for (const el of elements) {
            if (!el || !el.isConnected) continue;
            if (!range.intersectsNode(el)) continue;
            const full = el.textContent || '';
            if (!full) continue;
            let start = el.contains(range.startContainer) ? markOffsetInElement(el, range.startContainer, range.startOffset) : 0;
            let end = el.contains(range.endContainer) ? markOffsetInElement(el, range.endContainer, range.endOffset) : full.length;
            start = clamp(start, 0, full.length);
            end = clamp(end, 0, full.length);
            if (end <= start) continue;
            const raw = full.slice(start, end);
            start += raw.length - raw.trimStart().length;
            end -= raw.length - raw.trimEnd().length;
            if (end <= start) continue;
            const key = el.dataset.annKey || '';
            const hash = key.lastIndexOf('#');
            const bid = hash > 0 ? key.slice(0, hash) : key;
            const part = hash > 0 ? (Number(key.slice(hash + 1)) || 0) : 0;
            if (!bid) continue;
            out.push({ bid, part, start, end, excerpt: full.slice(start, end), key, el });
        }
        return out;
    }
    /** 原生选区越出本章节时，把它重建为 root 里第一段到最后一正文段的有效范围。 */
    function selectSpanRange(sel, spans) {
        const first = spans[0];
        const last = spans[spans.length - 1];
        const firstRange = rangeForOffsets(first.el, first.start, first.end);
        const lastRange = rangeForOffsets(last.el, last.start, last.end);
        if (!firstRange || !lastRange) return false;
        const next = document.createRange();
        next.setStart(firstRange.startContainer, firstRange.startOffset);
        next.setEnd(lastRange.endContainer, lastRange.endOffset);
        sel.removeAllRanges();
        sel.addRange(next);
        return true;
    }
    function pointIsBefore(aNode, aOffset, bNode, bOffset) {
        try {
            const probe = document.createRange();
            probe.setStart(aNode, aOffset);
            probe.setEnd(bNode, bOffset);
            return !probe.collapsed;
        } catch (e) { return false; }
    }
    function pointIsWithin(node, offset, startNode, startOffset, endNode, endOffset) {
        return !pointIsBefore(node, offset, startNode, startOffset) && !pointIsBefore(endNode, endOffset, node, offset);
    }
    /** 把选区重建为指定边界并把新的 anchor/focus 记到 selectionLock。 */
    function applySelectionBoundaries(sel, startNode, startOffset, endNode, endOffset) {
        try {
            const next = document.createRange();
            next.setStart(startNode, startOffset);
            next.setEnd(endNode, endOffset);
            if (next.collapsed) return false;
            sel.removeAllRanges();
            sel.addRange(next);
            if (selectionLock) {
                selectionLock.anchorNode = sel.anchorNode;
                selectionLock.anchorOffset = sel.anchorOffset;
                selectionLock.focusNode = sel.focusNode;
                selectionLock.focusOffset = sel.focusOffset;
            }
            return true;
        } catch (e) { return false; }
    }
    /** 把选词长条放在当前选区上方；放不下时换到选区下方，并限制在可视区域内。 */
    function positionAnnotationToolbar() {
        const bar = $('annotToolbar');
        if (!bar || bar.hidden) return;
        const sel = window.getSelection && window.getSelection();
        if (!sel || !sel.rangeCount || sel.isCollapsed) return;
        const range = sel.getRangeAt(0);
        const rects = Array.from(range.getClientRects())
            .filter(r => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < window.innerHeight)
            .sort((a, b) => a.top - b.top);
        if (!rects.length) return;
        const first = rects[0];
        const bounds = { left: Math.min(...rects.map(r => r.left)), right: Math.max(...rects.map(r => r.right)) };
        const bw = bar.offsetWidth;
        const bh = bar.offsetHeight;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const margin = 8;
        const gap = 8;
        const left = clamp(Math.round((bounds.left + bounds.right) / 2 - bw / 2), margin, Math.max(margin, vw - bw - margin));
        let top = Math.round(first.top - bh - gap);
        if (top < margin) top = Math.round(first.bottom + gap);
        if (top + bh > vh - margin) top = Math.max(margin, vh - bh - margin);
        bar.style.left = left + 'px';
        bar.style.top = top + 'px';
    }
    function refreshSelectionToolbar() {
        selectionTimer = 0;
        const bar = $('annotToolbar');
        if (!bar || !state.book || $('readerView').hidden) { setNativeSelectionMenuSuppressed(false); return; }
        const active = document.activeElement;
        if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) { hideAnnotationToolbar(); selectionLock = null; return; }
        const sel = window.getSelection && window.getSelection();
        if (!sel || !sel.rangeCount || sel.isCollapsed) { hideAnnotationToolbar(); selectionLock = null; return; }
        const range = sel.getRangeAt(0);
        let root = selectionLock && selectionLock.root;
        if (root && (!root.isConnected || !range.intersectsNode(root))) { root = null; selectionLock = null; }
        if (!root) {
            const startEl = selectionKeyElement(range.startContainer);
            root = selectionRootFor(startEl);
            if (!root) { hideAnnotationToolbar(); return; }
            selectionLock = { root, elements: selectionAllowedElements(root, startEl) };
        }
        // 允许跨段 — 每段落成一个 span；原生选区拖出当前页的允许范围时夹回首尾正文段。
        const allowed = selectionLock.elements || selectionAllowedElements(root, selectionKeyElement(range.startContainer));
        selectionLock.elements = allowed;
        const spans = selectionSpansInElements(allowed, range);
        if (!spans.length) { hideAnnotationToolbar(); return; }
        const anchorNode = sel.anchorNode;
        const anchorOffset = sel.anchorOffset;
        const focusNode = sel.focusNode;
        const focusOffset = sel.focusOffset;
        const anchorOk = Boolean(anchorNode && allowed.includes(selectionKeyElement(anchorNode)));
        const focusOk = Boolean(focusNode && allowed.includes(selectionKeyElement(focusNode)));
        const limit = selectionLock.limit;
        let valid = false;
        if (limit) {
            valid = pointIsWithin(anchorNode, anchorOffset, limit.startNode, limit.startOffset, limit.endNode, limit.endOffset)
                && pointIsWithin(focusNode, focusOffset, limit.startNode, limit.startOffset, limit.endNode, limit.endOffset);
            if (!valid) {
                if (applySelectionBoundaries(sel, limit.startNode, limit.startOffset, limit.endNode, limit.endOffset)) return;
                selectionLock.limit = null;
                hideAnnotationToolbar();
                return;
            }
        } else if (anchorOk && focusOk) {
            valid = true;
        }
        if (!valid) {
            const prev = selectionLock;
            const anchorUnchanged = prev.anchorNode === anchorNode && prev.anchorOffset === anchorOffset;
            const focusUnchanged = prev.focusNode === focusNode && prev.focusOffset === focusOffset;
            const firstEl = allowed[0];
            const lastEl = allowed[allowed.length - 1];
            const setLimit = (startNode, startOffset, endNode, endOffset) => {
                selectionLock.limit = { startNode, startOffset, endNode, endOffset };
                return applySelectionBoundaries(sel, startNode, startOffset, endNode, endOffset);
            };
            if (anchorOk && anchorUnchanged && prev.focusNode) {
                // 拖的是另一端：按上一次有效方向决定夹到允许范围的尾还是头；原生偶发把 focus 甩到 H2/章末。
                if (pointIsBefore(anchorNode, anchorOffset, prev.focusNode, prev.focusOffset)) {
                    if (setLimit(anchorNode, anchorOffset, lastEl, lastEl.childNodes.length)) return;
                } else if (setLimit(firstEl, 0, anchorNode, anchorOffset)) return;
            } else if (focusOk && focusUnchanged && prev.anchorNode) {
                if (pointIsBefore(prev.anchorNode, prev.anchorOffset, focusNode, focusOffset)) {
                    if (setLimit(firstEl, 0, focusNode, focusOffset)) return;
                } else if (setLimit(focusNode, focusOffset, lastEl, lastEl.childNodes.length)) return;
            }
            const first = spans[0];
            const last = spans[spans.length - 1];
            if (first && last && setLimit(first.el, first.start, last.el, last.end)) return;
            hideAnnotationToolbar();
            return;
        }
        selectionLock.anchorNode = anchorNode;
        selectionLock.anchorOffset = anchorOffset;
        selectionLock.focusNode = focusNode;
        selectionLock.focusOffset = focusOffset;
        const first = spans[0];
        const excerpt = spans.map(s => s.excerpt).join('\n');
        if (!excerpt) { hideAnnotationToolbar(); return; }
        pendingSelection = {
            bid: first.bid, part: first.part, start: first.start, end: first.end, excerpt, key: first.key,
            spans: spans.map(({ bid, part, start, end, excerpt }) => ({ bid, part, start, end, excerpt })),
        };
        setNativeSelectionMenuSuppressed(true);
        const primary = $('annotBookmarkBtn');
        if (primary) {
            const existing = matchingAnnotationForSelection(pendingSelection);
            primary.textContent = existing ? (annotationHasNote(existing) ? '查看备注' : '查看划线') : '划线';
            primary.setAttribute('aria-label', existing ? '查看这条划线' : '划线标记选中的文字');
        }
        bar.hidden = false;
        positionAnnotationToolbar();
    }
    function scheduleSelectionRefresh() {
        // 拖选择手柄时 selectionchange 很密；用 rAF 合并，不能无限防抖：
        // 否则 selectionLock 的限制要等松手才跑，拖动中选区能跨段/跨页把页面带跑。
        if (selectionTimer) return;
        selectionTimer = requestAnimationFrame(() => {
            selectionTimer = 0;
            refreshSelectionToolbar();
        });
    }
    function newAnnotationId() {
        return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
    function findAnnotation(id) {
        return ((state.book && state.book.annotations) || []).find(a => a && a.id === id) || null;
    }
    function matchingAnnotationForSelection(anchor) {
        if (!anchor) return null;
        const signature = annotationSignature(anchor);
        return ((state.book && state.book.annotations) || []).find(a => a && annotationSignature(a) === signature) || null;
    }
    function annotationHasNote(ann) {
        return Boolean(String((ann && ann.note) || '').trim());
    }
    function annotationDateText(timestamp) {
        const when = new Date(Number(timestamp) || 0);
        if (!timestamp || Number.isNaN(when.getTime())) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${when.getFullYear()}/${pad(when.getMonth() + 1)}/${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}`;
    }
    function openAnnotationCompose(anchor) {
        if (!anchor || !state.book) return;
        annotationEditingId = '';
        annotationDraft = { ...anchor };
        annotationPreviewId = '';
        $('annotationSheetTitle').textContent = '添加备注';
        $('annotationSheet').setAttribute('aria-label', '添加备注');
        $('annotationExcerpt').textContent = anchor.excerpt;
        $('annotationNoteInput').value = '';
        $('annotationEditor').hidden = false;
        $('annotationPreview').hidden = true;
        $('annotationDeleteBtn').hidden = true;
        $('annotationCancelBtn').hidden = false;
        $('annotationSaveBtn').hidden = false;
        $('annotationEditBtn').hidden = true;
        $('annotationMask').hidden = false;
        $('annotationSheet').hidden = false;
        setTimeout(() => { try { $('annotationNoteInput').focus(); } catch (e) { /* ignore */ } }, 120);
    }
    function openAnnotationPreview(annId) {
        const ann = findAnnotation(annId);
        if (!ann) { toast('这条划线已不在了'); return; }
        const hasNote = annotationHasNote(ann);
        const firstSpan = annotationSpans(ann)[0];
        const loc = firstSpan ? findBlockByBid(firstSpan.bid) : null;
        annotationEditingId = '';
        annotationDraft = null;
        annotationPreviewId = ann.id;
        const title = hasNote ? '备注预览' : '划线预览';
        $('annotationSheetTitle').textContent = title;
        $('annotationSheet').setAttribute('aria-label', title);
        $('annotationExcerpt').textContent = ann.excerpt || '';
        $('annotationKindBadge').textContent = hasNote ? '备注' : '划线';
        $('annotationKindBadge').classList.toggle('is-note', hasNote);
        $('annotationMeta').textContent = [loc && loc.chapterTitle, annotationDateText(ann.createdAt)].filter(Boolean).join(' · ');
        $('annotationNoteView').textContent = hasNote ? String(ann.note).trim() : '还没有备注，可以点「添加备注」写一条。';
        $('annotationNoteView').classList.toggle('is-empty', !hasNote);
        $('annotationEditor').hidden = true;
        $('annotationPreview').hidden = false;
        $('annotationDeleteBtn').hidden = false;
        $('annotationDeleteBtn').textContent = '删除划线';
        $('annotationCancelBtn').hidden = true;
        $('annotationSaveBtn').hidden = true;
        $('annotationEditBtn').hidden = false;
        $('annotationEditBtn').textContent = hasNote ? '编辑备注' : '添加备注';
        try { $('annotationNoteInput').blur(); } catch (e) { /* ignore */ }
        $('annotationMask').hidden = false;
        $('annotationSheet').hidden = false;
    }
    function openAnnotationEditor(annId) {
        const ann = findAnnotation(annId);
        if (!ann) { toast('这条划线已不在了'); return; }
        const hasNote = annotationHasNote(ann);
        annotationEditingId = ann.id;
        annotationDraft = null;
        annotationPreviewId = ann.id;
        const title = hasNote ? '编辑备注' : '添加备注';
        $('annotationSheetTitle').textContent = title;
        $('annotationSheet').setAttribute('aria-label', title);
        $('annotationExcerpt').textContent = ann.excerpt;
        $('annotationNoteInput').value = ann.note || '';
        $('annotationEditor').hidden = false;
        $('annotationPreview').hidden = true;
        $('annotationDeleteBtn').hidden = false;
        $('annotationDeleteBtn').textContent = '删除划线';
        $('annotationCancelBtn').hidden = false;
        $('annotationSaveBtn').hidden = false;
        $('annotationEditBtn').hidden = true;
        $('annotationMask').hidden = false;
        $('annotationSheet').hidden = false;
        setTimeout(() => { try { $('annotationNoteInput').focus(); } catch (e) { /* ignore */ } }, 120);
    }
    function closeAnnotationSheet() {
        $('annotationMask').hidden = true;
        $('annotationSheet').hidden = true;
        annotationEditingId = '';
        annotationDraft = null;
        annotationPreviewId = '';
    }
    function cancelAnnotationEdit() {
        if (annotationEditingId && annotationPreviewId) {
            openAnnotationPreview(annotationPreviewId);
            return;
        }
        closeAnnotationSheet();
    }
    async function saveAnnotationSheet() {
        if (!state.book || state.animating) return;
        const note = $('annotationNoteInput').value.replace(/\r\n?/g, '\n').trim();
        const annotations = [...(state.book.annotations || [])];
        let message = '';
        let savedId = '';
        if (annotationEditingId) {
            const idx = annotations.findIndex(a => a && a.id === annotationEditingId);
            if (idx < 0) { closeAnnotationSheet(); return; }
            savedId = annotations[idx].id;
            annotations[idx] = { ...annotations[idx], note, kind: note ? 'note' : 'underline' };
            message = note ? '备注已保存' : '已清空备注，保留划线';
        } else if (annotationDraft) {
            savedId = newAnnotationId();
            const draftSpans = annotationSpans(annotationDraft).map(({ bid, part, start, end, excerpt }) => ({ bid, part, start, end, excerpt }));
            const first = draftSpans[0];
            if (!first) return;
            annotations.push({
                id: savedId, bid: first.bid, part: first.part,
                start: first.start, end: first.end, excerpt: annotationDraft.excerpt,
                kind: note ? 'note' : 'underline', note, createdAt: Date.now(),
                ...(draftSpans.length > 1 ? { spans: draftSpans } : {}),
            });
            message = note ? '备注已添加' : '已划线';
        } else return;
        const newBook = { ...state.book, annotations };
        const ok = await commitBookChange(newBook, { successMessage: message });
        if (ok) openAnnotationPreview(savedId);
    }
    async function deleteCurrentAnnotation() {
        const annId = annotationEditingId || annotationPreviewId;
        if (!state.book || !annId || state.animating) return;
        const newBook = { ...state.book, annotations: (state.book.annotations || []).filter(a => !a || a.id !== annId) };
        const ok = await commitBookChange(newBook, { successMessage: annotationHasNote(findAnnotation(annId)) ? '已删除划线和备注' : '已删除划线' });
        if (ok) closeAnnotationSheet();
    }
    async function underlineSelection() {
        if (!state.book || !pendingSelection || state.animating) return;
        const anchor = { ...pendingSelection };
        const existing = matchingAnnotationForSelection(anchor);
        dismissSelection();
        if (existing) { openAnnotationPreview(existing.id); return; }
        const spans = annotationSpans(anchor).map(({ bid, part, start, end, excerpt }) => ({ bid, part, start, end, excerpt }));
        const first = spans[0];
        if (!first) return;
        const ann = { id: newAnnotationId(), bid: first.bid, part: first.part, start: first.start, end: first.end, excerpt: anchor.excerpt, kind: 'underline', note: '', createdAt: Date.now(), ...(spans.length > 1 ? { spans } : {}) };
        await commitBookChange({ ...state.book, annotations: [...(state.book.annotations || []), ann] }, { successMessage: '已划线' });
    }
    async function copySelectionText() {
        if (!pendingSelection) return;
        const text = pendingSelection.excerpt;
        let copied = false;
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(text);
                copied = true;
            }
        } catch (err) { /* 退回到复制选区这条路 */ }
        if (!copied) {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.setAttribute('readonly', '');
                ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                ta.setSelectionRange(0, ta.value.length);
                copied = document.execCommand('copy');
                ta.remove();
            } catch (err) { copied = false; }
        }
        if (copied) {
            toast('已复制');
            dismissSelection();
        } else {
            toast('复制失败，请重试', 2200);
        }
    }
    function noteSelection() {
        if (!pendingSelection) return;
        const anchor = { ...pendingSelection };
        const existing = matchingAnnotationForSelection(anchor);
        dismissSelection();
        if (existing) openAnnotationEditor(existing.id);
        else openAnnotationCompose(anchor);
    }
    function editSelectionBlock() {
        if (!pendingSelection) return;
        const bid = pendingSelection.bid;
        const loc = findBlockByBid(bid);
        dismissSelection();
        if (!loc) { toast('这段正文已不在当前版本中'); return; }
        openEditSheet(bid);
    }
    function blockTypeLabel(type) {
        return type === 'u' ? '用户消息' : type === 'q' ? '引用' : type === 'h' ? '小标题' : type === 'code' ? '代码块' : '正文';
    }
    function openEditSheet(bid) {
        const loc = findBlockByBid(bid);
        if (!loc || !state.book) { toast('没有找到这段正文'); return; }
        resetEditDeleteConfirm();
        editTargetBid = bid;
        editTargetPart = 0;
        const edited = Boolean(state.book.blockEdits && state.book.blockEdits[bid]);
        const eb = getEffectiveBlock(loc.block);
        $('editTargetLabel').textContent = `第 ${loc.chapter + 1} 章 · ${blockTypeLabel(loc.block.t)}${edited ? ' · 已修改（可恢复原文）' : ''}`;
        $('editTextInput').value = eb.x;
        $('editRestoreBtn').disabled = !edited;
        $('editMask').hidden = false;
        $('editSheet').hidden = false;
        setTimeout(() => { try { const input = $('editTextInput'); input.focus(); input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* ignore */ } }, 120);
    }
    function closeEditSheet() {
        resetEditDeleteConfirm();
        $('editMask').hidden = true;
        $('editSheet').hidden = true;
        editTargetBid = '';
        editTargetPart = 0;
    }
    function resetEditDeleteConfirm() {
        editDeleteArmed = false;
        if (editDeleteTimer) { clearTimeout(editDeleteTimer); editDeleteTimer = 0; }
        const btn = $('editDeleteBtn');
        if (btn) {
            btn.textContent = '删除本段';
            btn.classList.remove('is-armed');
            btn.setAttribute('aria-label', '删除本段');
        }
    }
    /** 第一次点「删除本段」先变成确认态，3.5 秒内再点一次才真正删除，避免误触。 */
    function requestDeleteEditBlock() {
        if (!state.book || !editTargetBid || state.animating) return;
        if (!editDeleteArmed) {
            editDeleteArmed = true;
            const btn = $('editDeleteBtn');
            if (btn) {
                btn.textContent = '再点一次确认删除';
                btn.classList.add('is-armed');
                btn.setAttribute('aria-label', '再点一次确认删除本段');
            }
            if (editDeleteTimer) clearTimeout(editDeleteTimer);
            editDeleteTimer = setTimeout(() => { if (editDeleteArmed) resetEditDeleteConfirm(); }, 3500);
            return;
        }
        resetEditDeleteConfirm();
        void deleteEditBlock();
    }
    /**
     * v1.2.3 删除整段正文：把 bid 记入 book.deletedBlockBids（软删除，原块仍在 chapters.blocks 以便备份/恢复与重导保留）；
     * 同时清掉该段的正文修改和划线/备注，避免书签/划线笔记再出现已删文字。其它段落、当前章位置不变。
     */
    async function deleteEditBlock() {
        if (!state.book || !editTargetBid || state.animating) return false;
        const bid = editTargetBid;
        const loc = findBlockByBid(bid);
        if (!loc) { closeEditSheet(); toast('这段正文已不在当前版本中'); return false; }
        const oldBook = state.book;
        const newBook = { ...oldBook, deletedBlockBids: Array.from(new Set([...(Array.isArray(oldBook.deletedBlockBids) ? oldBook.deletedBlockBids : []), bid])) };
        if (Array.isArray(oldBook.annotations) && oldBook.annotations.some(a => a && annotationCoversBid(a, bid))) {
            const left = oldBook.annotations.filter(a => !a || !annotationCoversBid(a, bid));
            if (left.length) newBook.annotations = left; else delete newBook.annotations;
        }
        if (oldBook.blockEdits && Object.prototype.hasOwnProperty.call(oldBook.blockEdits, bid)) {
            const edits = { ...oldBook.blockEdits };
            delete edits[bid];
            if (Object.keys(edits).length) newBook.blockEdits = edits; else delete newBook.blockEdits;
        }
        const ok = await commitBookChange(newBook, { successMessage: '已删除本段正文' });
        if (ok) {
            // v1.2.4：搜索浮条的命中快照可能还指向刚删的 bid，删完立即剔除失效项（全删光会收起浮条）
            pruneSearchNavAfterDelete();
            closeEditSheet();
        }
        return Boolean(ok);
    }
    async function saveEditSheet() {
        if (!state.book || !editTargetBid || state.animating) return;
        const loc = findBlockByBid(editTargetBid);
        if (!loc) { closeEditSheet(); toast('这段正文已不在当前版本中'); return; }
        const text = $('editTextInput').value.replace(/\r\n?/g, '\n').trim();
        if (!text) { toast('正文不能为空'); return; }
        const oldBook = state.book;
        if (text === getEffectiveBlock(loc.block).x) { closeEditSheet(); return; }
        const edits = { ...(oldBook.blockEdits || {}) };
        if (text === loc.block.x) delete edits[editTargetBid];
        else edits[editTargetBid] = { x: text };
        const newBook = { ...oldBook };
        if (Object.keys(edits).length) newBook.blockEdits = edits; else delete newBook.blockEdits;
        const message = text === loc.block.x ? '已恢复原文' : '已保存修改';
        const ok = await commitBookChange(newBook, { successMessage: message });
        if (ok) closeEditSheet();
    }
    async function restoreEditOriginal() {
        if (!state.book || !editTargetBid || state.animating) return;
        const oldBook = state.book;
        if (!oldBook.blockEdits || !oldBook.blockEdits[editTargetBid]) { closeEditSheet(); return; }
        const edits = { ...oldBook.blockEdits };
        delete edits[editTargetBid];
        const newBook = { ...oldBook };
        if (Object.keys(edits).length) newBook.blockEdits = edits; else delete newBook.blockEdits;
        const ok = await commitBookChange(newBook, { successMessage: '已恢复原文' });
        if (ok) closeEditSheet();
    }
    function visibleEditableBlocks() {
        if (!state.book) return [];
        const paged = state.settings.mode !== 'scroll';
        const vp = paged ? $('pageViewport') : $('readerScroll');
        const root = paged ? $('pageFlow') : $('chapterArticle');
        if (!vp || !root) return [];
        const vr = vp.getBoundingClientRect();
        const seen = new Set();
        const out = [];
        for (const el of root.querySelectorAll('[data-edit-key]')) {
            const key = el.dataset.editKey || '';
            const bid = el.dataset.bid || key.slice(0, Math.max(0, key.lastIndexOf('#')));
            if (!bid || seen.has(bid)) continue;
            const r = el.getBoundingClientRect();
            if (!(r.width > 0 && r.height > 0)) continue;
            const visible = paged
                ? (r.right > vr.left + 2 && r.left < vr.right - 2 && r.bottom > vr.top + 2 && r.top < vr.bottom - 2)
                : (r.bottom > vr.top + 2 && r.top < vr.bottom - 2);
            if (!visible) continue;
            seen.add(bid);
            const loc = findBlockByBid(bid);
            if (!loc) continue;
            out.push(loc);
        }
        return out;
    }
    function openEditPageSheet() {
        if (!state.book || state.animating) return;
        closeReaderMenu();
        const list = $('editPageList');
        const items = visibleEditableBlocks();
        list.replaceChildren();
        if (!items.length) {
            const empty = document.createElement('p');
            empty.className = 'edit-page-empty';
            empty.textContent = '这一页没有可编辑的正文。';
            list.appendChild(empty);
        }
        for (const loc of items) {
            const eb = getEffectiveBlock(loc.block);
            const edited = Boolean(state.book.blockEdits && state.book.blockEdits[loc.block.bid]);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'edit-page-item' + (edited ? ' is-edited' : '');
            btn.dataset.bid = loc.block.bid;
            const meta = document.createElement('span');
            meta.className = 'edit-page-item-meta';
            meta.textContent = `${blockTypeLabel(loc.block.t)}${edited ? ' · 已修改' : ''}`;
            const text = document.createElement('span');
            text.className = 'edit-page-item-text';
            const plain = eb.x.replace(/\s+/g, ' ').trim();
            text.textContent = plain.length > 78 ? plain.slice(0, 78) + '…' : plain;
            btn.append(meta, text);
            list.appendChild(btn);
        }
        $('editPageMask').hidden = false;
        $('editPageSheet').hidden = false;
    }
    function closeEditPageSheet() {
        $('editPageMask').hidden = true;
        $('editPageSheet').hidden = true;
    }
