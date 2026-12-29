    /* ───────────────────────── 导入进度 / 失败汇总（v1.1） ───────────────────────── */
    function setImportOverlay(text, fraction) {
        const ov = $('importOverlay');
        if (!ov) return;
        ov.hidden = false;
        $('importProgressText').textContent = text;
        $('importProgressFill').style.width = Math.round(clamp(Number(fraction) || 0, 0, 1) * 100) + '%';
    }
    function hideImportOverlay() {
        const ov = $('importOverlay');
        if (ov) ov.hidden = true;
    }
    function showImportReport(summaryText, failures) {
        $('importReportSummary').textContent = summaryText;
        const list = $('importReportList');
        list.replaceChildren();
        for (const line of failures) {
            const li = document.createElement('li');
            li.textContent = line;
            list.appendChild(li);
        }
        $('importReportMask').hidden = false;
        $('importReportSheet').hidden = false;
    }
    function hideImportReport() {
        $('importReportMask').hidden = true;
        $('importReportSheet').hidden = true;
    }
    function bindImportFlow() {
        $('importReportClose').addEventListener('click', hideImportReport);
        $('importReportDoneBtn').addEventListener('click', hideImportReport);
        $('importReportMask').addEventListener('click', hideImportReport);
        $('importClose').addEventListener('click', closeImportSheet);
        $('importCancelBtn').addEventListener('click', closeImportSheet);
        $('importMask').addEventListener('click', closeImportSheet);
        $('importPickBtn').addEventListener('click', () => {
            $('fileInput').value = '';
            $('fileInput').click();
        });
        $('fileInput').addEventListener('change', e => { void handleImportFilePick(e); });
        $('importConfirmBtn').addEventListener('click', () => { void confirmImportPreview(); });
    }
    async function importFilesWithProgress(files) {
        const total = files.length;
        let added = 0, updated = 0;
        const failed = [];
        const kept = { annotations: 0, blockEdits: 0, hiddenUserMids: 0, versions: 0, group: 0, title: 0, blockDeletes: 0 };
        const addKept = k => { if (!k) return; for (const key of Object.keys(kept)) kept[key] += Number(k[key]) || 0; };
        for (let i = 0; i < total; i++) {
            const file = files[i];
            const name = file.name || `文件 ${i + 1}`;
            const baseFrac = i / total;
            try {
                setImportOverlay(`正在读取 ${i + 1}/${total}：${name}`, baseFrac + 0.03 / total);
                await nextFrame();
                const text = await readFileText(file);
                setImportOverlay(`正在解析 ${i + 1}/${total}：${name}`, baseFrac + 0.35 / total);
                await nextFrame();
                // 单书导出包（.srbook）：保留原 id/进度/书签/封面
                let singleExport = null;
                try {
                    const whole = JSON.parse(text);
                    if (whole && typeof whole === 'object' && whole.format === 'srbook-export') singleExport = whole;
                } catch (e) { /* 不是单个 JSON，继续按酒馆聊天记录解析 */ }
                if (singleExport) {
                    const resOne = await importSingleBookExport(singleExport);
                    if (resOne.isUpdate) updated++; else added++;
                    continue;
                }
                if (!window.SrBookChatImport?.parseImportText) throw new Error('导入模块没有加载');
                const raw = window.SrBookChatImport.parseImportText(text, name, { statusPatterns: getStatusFilterPatterns() });
                const book = normalizeBook(raw, name.replace(/\.(jsonl|srbook|json)$/i, ''));
                setImportOverlay(`正在保存 ${i + 1}/${total}：${name}`, baseFrac + 0.75 / total);
                await nextFrame();
                const res = await importBook(book);
                if (res.isUpdate) { updated++; addKept(res.kept); } else added++;
            } catch (err) {
                console.warn('导入失败', name, err);
                failed.push(`${name}：${(err && err.message) || '不是有效的聊天文件'}`);
            }
        }
        return { added, updated, kept, failed, total };
    }
    function importResultSummaryText(result) {
        const bits = [];
        if (result.added) bits.push(`新增 ${result.added} 本`);
        if (result.updated) bits.push(`更新 ${result.updated} 本`);
        const keptText = keptReadingSummary(result.kept);
        if (keptText) bits.push(`已保留 ${keptText}`);
        if (!result.failed.length) return '导入成功：' + bits.join('，');
        return bits.length ? `成功：${bits.join('，')}；失败 ${result.failed.length} 个文件` : `有 ${result.failed.length} 个文件未能导入`;
    }

    /* ── 导入页：先选文件、看预览，再确认导入 ── */
    let importPreviewToken = 0;
    let pendingImportEntries = [];

    function openImportSheet() {
        closeShelfMenu();
        importPreviewToken += 1;
        pendingImportEntries = [];
        $('importPreview').hidden = true;
        $('importPreviewList').replaceChildren();
        $('importPreviewCount').textContent = '';
        $('importPickTitle').textContent = '选择聊天文件';
        $('importConfirmBtn').hidden = true;
        $('importConfirmBtn').disabled = true;
        $('importConfirmBtn').textContent = '导入';
        $('fileInput').value = '';
        $('importMask').hidden = false;
        $('importSheet').hidden = false;
    }
    function closeImportSheet() {
        $('importMask').hidden = true;
        $('importSheet').hidden = true;
        importPreviewToken += 1;
        pendingImportEntries = [];
    }
    function importFilePreview(text, name) {
        let whole = null;
        try { whole = JSON.parse(text); } catch (e) { /* JSONL */ }
        if (whole && typeof whole === 'object' && whole.format === 'srbook-export') {
            const book = whole.book;
            if (!book || typeof book !== 'object') throw new Error('单书备份里缺少书籍内容');
            const chapters = Array.isArray(book.chapters) ? book.chapters : [];
            return {
                kind: 'srbook',
                label: '单书备份',
                title: String(book.title || '未命名').trim() || '未命名',
                chapters: chapters.length,
                chars: bookChaptersChars(chapters, book),
                hasProgress: Boolean(whole.progress),
            };
        }
        const directBook = Boolean(whole && typeof whole === 'object' && !Array.isArray(whole) && whole.format === 'srbook-novel');
        if (!window.SrBookChatImport?.parseImportText) throw new Error('导入模块没有加载');
        const raw = window.SrBookChatImport.parseImportText(text, name, { statusPatterns: getStatusFilterPatterns() });
        const book = normalizeBook(raw, name.replace(/\.(jsonl|srbook|json)$/i, ''));
        return {
            kind: directBook ? 'book' : 'chat',
            label: directBook ? '书文件' : '聊天记录',
            title: String(book.title || '未命名').trim() || '未命名',
            chapters: book.chapters.length,
            chars: bookChaptersChars(book.chapters, book),
        };
    }
    function renderImportPreview(token) {
        if (token !== importPreviewToken) return;
        const list = $('importPreviewList');
        list.replaceChildren();
        const entries = pendingImportEntries;
        const ok = entries.filter(entry => entry.status === 'ok');
        const busy = entries.some(entry => entry.status === 'pending');
        $('importPreview').hidden = entries.length === 0;
        $('importPreviewCount').textContent = entries.length
            ? `${ok.length} 个可导入${entries.length - ok.length ? ` · ${entries.length - ok.length} 个无法读取` : ''}`
            : '';
        $('importPickTitle').textContent = entries.length ? '重新选择文件' : '选择聊天文件';
        const confirm = $('importConfirmBtn');
        confirm.hidden = entries.length === 0;
        confirm.disabled = busy || ok.length === 0;
        confirm.textContent = ok.length ? `导入 ${ok.length} 个文件` : '导入';
        for (const entry of entries) {
            const li = document.createElement('li');
            li.className = `import-preview-item is-${entry.status}`;
            const icon = document.createElement('span');
            icon.className = 'import-preview-icon';
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = entry.status === 'error' ? '!' : entry.status === 'pending' ? '…' : (entry.info.kind === 'srbook' || entry.info.kind === 'book') ? '书' : '聊';
            const copy = document.createElement('span');
            copy.className = 'import-preview-copy';
            const title = document.createElement('span');
            title.className = 'import-preview-title';
            const meta = document.createElement('span');
            meta.className = 'import-preview-meta';
            const fileName = document.createElement('span');
            fileName.className = 'import-preview-name';
            fileName.textContent = `${entry.file.name || '未命名文件'} · ${formatBytes(entry.file.size || 0)}`;
            if (entry.status === 'ok') {
                title.textContent = entry.info.title;
                const info = entry.info;
                meta.textContent = `${info.label} · ${info.chapters} 章 · 约 ${formatCount(info.chars)}字${info.hasProgress ? ' · 含阅读进度' : ''}`;
            } else if (entry.status === 'error') {
                title.textContent = entry.file.name || '未命名文件';
                meta.textContent = `无法导入：${entry.error}`;
            } else {
                title.textContent = '正在读取…';
                meta.textContent = '稍等，正在识别文件';
            }
            copy.append(title, meta, fileName);
            const badge = document.createElement('span');
            badge.className = 'import-preview-badge';
            badge.textContent = entry.status === 'ok' ? '可导入' : entry.status === 'error' ? '无法导入' : '';
            li.append(icon, copy, badge);
            list.appendChild(li);
        }
    }
    async function previewImportFiles(files) {
        const token = ++importPreviewToken;
        pendingImportEntries = files.map(file => ({ file, status: 'pending' }));
        $('importPreview').hidden = false;
        renderImportPreview(token);
        for (let i = 0; i < files.length; i += 1) {
            if (token !== importPreviewToken) return;
            try {
                const text = await readFileText(files[i]);
                if (token !== importPreviewToken) return;
                pendingImportEntries[i] = { file: files[i], status: 'ok', info: importFilePreview(text, files[i].name || `文件 ${i + 1}`) };
            } catch (err) {
                if (token !== importPreviewToken) return;
                pendingImportEntries[i] = { file: files[i], status: 'error', error: (err && err.message) || '不是有效的聊天文件' };
            }
            renderImportPreview(token);
            await nextFrame();
        }
    }
    async function handleImportFilePick(e) {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (!files.length) return;
        $('importMask').hidden = false;
        $('importSheet').hidden = false;
        await previewImportFiles(files);
    }
    async function confirmImportPreview() {
        if ($('importConfirmBtn').disabled) return;
        const files = pendingImportEntries.filter(entry => entry.status === 'ok').map(entry => entry.file);
        if (!files.length) return;
        const btn = $('importConfirmBtn');
        btn.disabled = true;
        let result = null;
        try {
            setImportOverlay('准备导入…', 0);
            await nextFrame();
            result = await importFilesWithProgress(files);
        } catch (err) {
            console.warn('导入流程失败', err);
            toast('导入过程出错：' + ((err && err.message) || '请重试'), 3200);
        } finally {
            hideImportOverlay();
        }
        if (!result) {
            if (!$('importSheet').hidden) btn.disabled = false;
            return;
        }
        await refreshShelf();
        closeImportSheet();
        const summaryText = importResultSummaryText(result);
        if (result.failed.length) {
            showImportReport(summaryText, result.failed);
            toast(`有 ${result.failed.length} 个文件没导入，详情已列出`, 3600);
        } else if (result.added || result.updated) {
            toast(summaryText, 3200);
        }
    }
