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
    function hideAnnotationToolbar() {
        const bar = $('annotToolbar');
        if (bar) bar.hidden = true;
        const preview = $('annotSelPreview');
        if (preview) preview.textContent = '';
        pendingSelection = null;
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
    function clampSelectionToElement(el, liveRange) {
        if (!el || !el.isConnected) return null;
        const total = (el.textContent || '').length;
        if (!total) return null;
        const start = el.contains(liveRange.startContainer) ? markOffsetInElement(el, liveRange.startContainer, liveRange.startOffset) : 0;
        const end = el.contains(liveRange.endContainer) ? markOffsetInElement(el, liveRange.endContainer, liveRange.endOffset) : total;
        const a = clamp(start, 0, total);
        const b = clamp(end, 0, total);
        if (b <= a) return null;
        return rangeForOffsets(el, a, b);
    }
    function refreshSelectionToolbar() {
        selectionTimer = 0;
        const bar = $('annotToolbar');
        if (!bar || !state.book || $('readerView').hidden) return;
        const active = document.activeElement;
        if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) { hideAnnotationToolbar(); selectionLock = null; return; }
        const sel = window.getSelection && window.getSelection();
        if (!sel || !sel.rangeCount || sel.isCollapsed) { hideAnnotationToolbar(); selectionLock = null; return; }
        const range = sel.getRangeAt(0);
        if (selectionLock && selectionLock.el && selectionLock.el.isConnected && range.intersectsNode(selectionLock.el)) {
            const lockedEl = selectionLock.el;
            const fullyInside = lockedEl.contains(range.startContainer) && lockedEl.contains(range.endContainer);
            if (!fullyInside) {
                const clamped = clampSelectionToElement(lockedEl, range);
                if (clamped) {
                    sel.removeAllRanges();
                    sel.addRange(clamped);
                    return;
                }
            }
        } else if (selectionLock && selectionLock.el && !range.intersectsNode(selectionLock.el)) {
            selectionLock = null;
        }
        const startEl = selectionKeyElement(range.startContainer);
        const endEl = selectionKeyElement(range.endContainer);
        if (!startEl || startEl !== endEl || !startEl.closest('#chapterArticle, #pageFlow')) { hideAnnotationToolbar(); return; }
        const full = startEl.textContent || '';
        let start = markOffsetInElement(startEl, range.startContainer, range.startOffset);
        let end = markOffsetInElement(startEl, range.endContainer, range.endOffset);
        start = clamp(start, 0, full.length);
        end = clamp(end, 0, full.length);
        if (end <= start) { hideAnnotationToolbar(); return; }
        const raw = full.slice(start, end);
        const lead = raw.length - raw.trimStart().length;
        const trail = raw.length - raw.trimEnd().length;
        start += lead;
        end -= trail;
        const excerpt = full.slice(start, end);
        if (!excerpt || end <= start) { hideAnnotationToolbar(); return; }
        const key = startEl.dataset.annKey || '';
        const hash = key.lastIndexOf('#');
        const bid = hash > 0 ? key.slice(0, hash) : key;
        const part = hash > 0 ? (Number(key.slice(hash + 1)) || 0) : 0;
        if (!bid) { hideAnnotationToolbar(); return; }
        pendingSelection = { bid, part, start, end, excerpt, key };
        if (!selectionLock || selectionLock.el !== startEl) selectionLock = { el: startEl, key };
        const preview = $('annotSelPreview');
        if (preview) preview.textContent = '已选：' + (excerpt.length > 34 ? excerpt.slice(0, 34) + '…' : excerpt);
        bar.hidden = false;
    }
    function scheduleSelectionRefresh() {
        if (selectionTimer) clearTimeout(selectionTimer);
        selectionTimer = setTimeout(refreshSelectionToolbar, 100);
    }
    function newAnnotationId() {
        return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
    function findAnnotation(id) {
        return ((state.book && state.book.annotations) || []).find(a => a && a.id === id) || null;
    }
    function matchingAnnotationForSelection(anchor) {
        if (!anchor) return null;
        return ((state.book && state.book.annotations) || []).find(a => a && a.bid === anchor.bid && (a.part | 0) === (anchor.part | 0) && a.excerpt === anchor.excerpt && a.start === anchor.start) || null;
    }
    function openAnnotationCompose(anchor) {
        if (!anchor || !state.book) return;
        annotationEditingId = '';
        annotationDraft = { ...anchor };
        $('annotationSheetTitle').textContent = '划线备注';
        $('annotationExcerpt').textContent = anchor.excerpt;
        $('annotationNoteInput').value = '';
        $('annotationDeleteBtn').hidden = true;
        $('annotationMask').hidden = false;
        $('annotationSheet').hidden = false;
        setTimeout(() => { try { $('annotationNoteInput').focus(); } catch (e) { /* ignore */ } }, 120);
    }
    function openAnnotationEditor(annId) {
        const ann = findAnnotation(annId);
        if (!ann) { toast('这条划线已不在了'); return; }
        annotationEditingId = ann.id;
        annotationDraft = null;
        $('annotationSheetTitle').textContent = ann.kind === 'note' && ann.note ? '编辑备注' : '划线备注';
        $('annotationExcerpt').textContent = ann.excerpt;
        $('annotationNoteInput').value = ann.note || '';
        $('annotationDeleteBtn').hidden = false;
        $('annotationMask').hidden = false;
        $('annotationSheet').hidden = false;
        setTimeout(() => { try { $('annotationNoteInput').focus(); } catch (e) { /* ignore */ } }, 120);
    }
    function closeAnnotationSheet() {
        $('annotationMask').hidden = true;
        $('annotationSheet').hidden = true;
        annotationEditingId = '';
        annotationDraft = null;
    }
    async function saveAnnotationSheet() {
        if (!state.book || state.animating) return;
        const note = $('annotationNoteInput').value.replace(/\r\n?/g, '\n').trim();
        const annotations = [...(state.book.annotations || [])];
        let message = '';
        if (annotationEditingId) {
            const idx = annotations.findIndex(a => a && a.id === annotationEditingId);
            if (idx < 0) { closeAnnotationSheet(); return; }
            annotations[idx] = { ...annotations[idx], note, kind: note ? 'note' : 'underline' };
            message = note ? '备注已保存' : '已清空备注，保留划线';
        } else if (annotationDraft) {
            annotations.push({
                id: newAnnotationId(), bid: annotationDraft.bid, part: annotationDraft.part,
                start: annotationDraft.start, end: annotationDraft.end, excerpt: annotationDraft.excerpt,
                kind: note ? 'note' : 'underline', note, createdAt: Date.now(),
            });
            message = note ? '已添加划线备注' : '已添加划线书签';
        } else return;
        const newBook = { ...state.book, annotations };
        const ok = await commitBookChange(newBook, { successMessage: message });
        if (ok) closeAnnotationSheet();
    }
    async function deleteCurrentAnnotation() {
        if (!state.book || !annotationEditingId || state.animating) return;
        const newBook = { ...state.book, annotations: (state.book.annotations || []).filter(a => !a || a.id !== annotationEditingId) };
        const ok = await commitBookChange(newBook, { successMessage: '已删除划线' });
        if (ok) closeAnnotationSheet();
    }
    async function underlineSelection() {
        if (!state.book || !pendingSelection || state.animating) return;
        const anchor = { ...pendingSelection };
        const existing = matchingAnnotationForSelection(anchor);
        dismissSelection();
        if (existing) { openAnnotationEditor(existing.id); return; }
        const ann = { id: newAnnotationId(), bid: anchor.bid, part: anchor.part, start: anchor.start, end: anchor.end, excerpt: anchor.excerpt, kind: 'underline', note: '', createdAt: Date.now() };
        await commitBookChange({ ...state.book, annotations: [...(state.book.annotations || []), ann] }, { successMessage: '已添加划线书签' });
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
        if (Array.isArray(oldBook.annotations) && oldBook.annotations.some(a => a && a.bid === bid)) {
            const left = oldBook.annotations.filter(a => !a || a.bid !== bid);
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
