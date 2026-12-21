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
