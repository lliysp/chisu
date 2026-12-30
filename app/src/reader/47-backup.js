    /* ───────────────────────── 备份 / 恢复 / 导出（v1.1） ───────────────────────── */
    function bytesToBase64(bytes) {
        const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        let binary = '';
        const step = 0x8000;
        for (let i = 0; i < u8.length; i += step) {
            binary += String.fromCharCode.apply(null, u8.subarray(i, i + step));
        }
        return btoa(binary);
    }
    function arrayBufferToBase64(buffer) {
        return bytesToBase64(new Uint8Array(buffer));
    }
    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => { const s = String(fr.result || ''); const i = s.indexOf(','); resolve(i >= 0 ? s.slice(i + 1) : ''); };
            fr.onerror = () => reject(fr.error || new Error('读取素材失败'));
            fr.readAsDataURL(blob);
        });
    }
    function base64ToBlob(base64, type = '') {
        const binary = atob(String(base64 || ''));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return new Blob([bytes], { type: type || 'application/octet-stream' });
    }
    function formatBytes(n) {
        const v = Number(n) || 0;
        if (v < 1024) return Math.round(v) + ' B';
        if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
        if (v < 1024 * 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB';
        return (v / 1024 / 1024 / 1024).toFixed(2) + ' GB';
    }
    function formatLocalDateTime(ms) {
        const d = new Date(Number(ms) || Date.now());
        const p = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    function safeFileName(name) {
        return String(name || '尺素').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || '尺素';
    }
    function nextFrame() {
        return new Promise(resolve => {
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
            else setTimeout(resolve, 0);
        });
    }

    async function buildBackupObject(includeAssets = true) {
        const books = await reqP(state.db.transaction('books', 'readonly').objectStore('books').getAll());
        const shelf = await shelfAll();
        const progress = {};
        const bookmarks = {};
        for (const meta of shelf) {
            try {
                const p = kvGet(LS_PROGRESS + meta.id);
                if (p) progress[meta.id] = JSON.parse(p);
            } catch (e) { /* 单条进度损坏就不带它 */ }
            try {
                const b = kvGet(LS_BOOKMARKS + meta.id);
                if (b) { const arr = JSON.parse(b); if (Array.isArray(arr)) bookmarks[meta.id] = arr; }
            } catch (e) { /* ignore */ }
        }
        const data = {
            books,
            shelf,
            progress,
            bookmarks,
            settings: state.settings,
            profileName: state.profile.name || '',
            groups: state.groups || [],
            shelfSort: state.shelfSort || 'recent',
            statusFilters: normalizeStatusFilterRules(loadStatusFilterRules()),
            customRenderRules: state.customRenderRules || [],
            renderRuleGroups: state.renderRuleGroups || [],
            renderRuleCollapsed: state.collapsedRenderRuleGroups || [],
            chapterTitleRegex: state.chapterTitleRegex || DEFAULT_CHAPTER_TITLE_REGEX,
            seeded: kvGet(LS_SEEDED) || '',
            assets: [],
        };
        if (includeAssets) {
            const ids = ['customFont', 'customBackground', 'profileAvatar', ...shelf.map(m => 'cover:' + m.id)];
            for (const id of ids) {
                let rec = null;
                try { rec = await assetGet(id); } catch (e) { rec = null; }
                if (!rec) continue;
                try {
                    if (id === 'customFont' && rec.bytes) {
                        data.assets.push({ id, name: rec.name || '自定义字体', type: 'font', size: rec.size || 0, updatedAt: rec.updatedAt || 0, encoding: 'base64', data: arrayBufferToBase64(rec.bytes) });
                    } else if (rec.blob instanceof Blob) {
                        data.assets.push({ id, name: rec.name || '自定义素材', type: rec.type || rec.blob.type || 'application/octet-stream', size: rec.size || rec.blob.size || 0, updatedAt: rec.updatedAt || 0, encoding: 'base64', data: await blobToBase64(rec.blob) });
                    }
                } catch (e) { console.warn('备份素材失败', id, e); }
            }
        }
        return { format: 'srbook-backup', version: 1, app: '尺素', createdAt: new Date().toISOString(), includesAssets: Boolean(includeAssets), data };
    }
    function summarizeBackupObject(obj) {
        if (!obj || typeof obj !== 'object' || obj.format !== 'srbook-backup') throw new Error('这不是尺素的备份文件');
        if (Number(obj.version) > 1) throw new Error('备份来自更新版本的尺素，请先升级应用再恢复');
        const data = obj.data;
        if (!data || !Array.isArray(data.books)) throw new Error('备份文件缺少书籍数据');
        const annotations = data.books.reduce((n, b) => n + (b && Array.isArray(b.annotations) ? b.annotations.length : 0), 0);
        const bookmarks = Object.values(data.bookmarks || {}).reduce((n, arr) => n + (Array.isArray(arr) ? arr.length : 0), 0);
        return {
            books: data.books.length,
            annotations,
            bookmarks,
            rules: Array.isArray(data.customRenderRules) ? data.customRenderRules.length : 0,
            filters: Array.isArray(data.statusFilters) ? data.statusFilters.length : 0,
            groups: Array.isArray(data.groups) ? data.groups.length : 0,
            assets: Array.isArray(data.assets) ? data.assets.length : 0,
            includesAssets: obj.includesAssets === true,
            createdAt: obj.createdAt || '',
            hasSettings: Boolean(data.settings && typeof data.settings === 'object'),
        };
    }
    function backupSummaryText(sum) {
        const when = sum.createdAt ? formatLocalDateTime(Date.parse(sum.createdAt) || Date.now()) : '未知时间';
        return [
            `备份时间：${when} · 包含素材：${sum.includesAssets ? '是' : '否'}`,
            `书籍 ${sum.books} 本 · 划线/备注 ${sum.annotations} 条 · 书签 ${sum.bookmarks} 个`,
            `渲染规则 ${sum.rules} 条 · 过滤规则 ${sum.filters} 条 · 分组 ${sum.groups} 个 · 设置：${sum.hasSettings ? '有' : '无'} · 素材 ${sum.assets} 个`,
        ].join('\n');
    }
    function safeStoredJsonParse(raw) {
        try { return JSON.parse(raw || 'null'); } catch (e) { return null; }
    }
    async function restoreBackupPayload(obj, { reload = true } = {}) {
        const summary = summarizeBackupObject(obj);
        const data = obj.data;
        const shelfMeta = new Map((Array.isArray(data.shelf) ? data.shelf : []).filter(m => m && typeof m.id === 'string').map(m => [m.id, m]));
        let restoredBooks = 0;
        let skippedBooks = 0;
        for (const rawBook of data.books) {
            if (!rawBook || typeof rawBook.id !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(rawBook.id)) { skippedBooks++; continue; }
            try {
                const norm = normalizeBook(rawBook, rawBook.title || '未命名');
                norm.id = rawBook.id;
                if (rawBook.titleCustom === true) norm.titleCustom = true;
                const meta = shelfMeta.get(rawBook.id) || {};
                await saveBook(norm, { keepAddedAt: false, addedAt: Number(meta.addedAt) || 0 });
                restoredBooks++;
            } catch (err) {
                console.warn('恢复书籍失败', rawBook.id, err);
                skippedBooks++;
            }
        }
        const knownIds = new Set(data.books.map(b => b && b.id));
        for (const [id, p] of Object.entries(data.progress || {})) {
            if (!knownIds.has(id) || !p || typeof p !== 'object') continue;
            await kvSet(LS_PROGRESS + id, JSON.stringify(p), '恢复阅读进度');
        }
        for (const [id, arr] of Object.entries(data.bookmarks || {})) {
            if (!knownIds.has(id) || !Array.isArray(arr)) continue;
            await kvSet(LS_BOOKMARKS + id, JSON.stringify(arr), '恢复书签');
        }
        if (data.settings && typeof data.settings === 'object') await kvSet(LS_SETTINGS, JSON.stringify(data.settings), '恢复设置');
        if (typeof data.profileName === 'string') await kvSet(LS_PROFILE, JSON.stringify({ name: data.profileName.slice(0, 24) }), '恢复设置中心');
        if (Array.isArray(data.groups)) await kvSet(LS_GROUPS, JSON.stringify(data.groups), '恢复分组');
        if (typeof data.shelfSort === 'string') await kvSet(LS_SHELF_SORT, data.shelfSort, '恢复书架排序');
        if (Array.isArray(data.statusFilters)) await kvSet(LS_STATUS_FILTERS, JSON.stringify(normalizeStatusFilterRules(data.statusFilters)), '恢复过滤规则');
        if (Array.isArray(data.customRenderRules)) await kvSet(LS_CUSTOM_RENDER_RULES, JSON.stringify(data.customRenderRules), '恢复渲染规则');
        if (Array.isArray(data.renderRuleGroups)) await kvSet(LS_RENDER_RULE_GROUPS, JSON.stringify(data.renderRuleGroups), '恢复规则分组');
        if (Array.isArray(data.renderRuleCollapsed)) await kvSet(LS_RENDER_RULE_COLLAPSED, JSON.stringify(data.renderRuleCollapsed), '恢复规则折叠状态');
        if (typeof data.chapterTitleRegex === 'string' && data.chapterTitleRegex.trim()) await kvSet(LS_CHAPTER_TITLE_REGEX, data.chapterTitleRegex, '恢复章节名正则');
        if (typeof data.seeded === 'string' && data.seeded) await kvSet(LS_SEEDED, data.seeded, '恢复初始化标记');
        await kvFlush();
        let restoredAssets = 0;
        for (const a of (Array.isArray(data.assets) ? data.assets : [])) {
            if (!a || typeof a.id !== 'string' || typeof a.data !== 'string') continue;
            if (!/^(customFont|customBackground|profileAvatar|cover:[A-Za-z0-9_-]{1,96})$/.test(a.id)) continue;
            try {
                const blob = base64ToBlob(a.data, a.type || 'application/octet-stream');
                if (a.id === 'customFont') {
                    const bytes = await blob.arrayBuffer();
                    await assetPut({ id: 'customFont', name: String(a.name || '自定义字体').slice(0, 120), size: bytes.byteLength, bytes, updatedAt: Number(a.updatedAt) || Date.now() });
                } else {
                    await assetPut({ id: a.id, name: String(a.name || '自定义素材').slice(0, 120), type: a.type || blob.type || 'application/octet-stream', size: blob.size, blob, updatedAt: Number(a.updatedAt) || Date.now() });
                }
                restoredAssets++;
            } catch (err) { console.warn('恢复素材失败', a.id, err); }
        }
        if (reload) {
            try { sessionStorage.setItem('srbook:restoreToast', `已从备份恢复 ${restoredBooks} 本书${restoredAssets ? `、${restoredAssets} 个素材` : ''}`); } catch (e) { /* ignore */ }
            location.reload();
        } else {
            loadSettings();
            loadProfileSettings();
            loadShelfSort();
            loadGroups();
            loadCustomRenderRules();
            loadRenderRuleCollapsed();
            loadChapterTitleRegex();
            updateProfileUI();
            await loadCustomAssets();
            await loadProfileAvatar();
            await refreshShelf();
            applySettings();
        }
        return { ...summary, restoredBooks, restoredAssets, skippedBooks };
    }

    async function getStorageUsage() {
        let usage = 0, quota = 0;
        try {
            if (navigator.storage && typeof navigator.storage.estimate === 'function') {
                const est = await navigator.storage.estimate();
                usage = Number(est.usage) || 0;
                quota = Number(est.quota) || 0;
            }
        } catch (e) { /* 部分内核不提供容量估算 */ }
        let bookCount = 0, chars = 0, assetsCount = 0, assetBytes = 0;
        try {
            const books = await reqP(state.db.transaction('books', 'readonly').objectStore('books').getAll());
            bookCount = books.length;
            for (const b of books) chars += bookChaptersChars(b.chapters || [], b);
            const assets = await reqP(state.db.transaction('assets', 'readonly').objectStore('assets').getAll());
            assetsCount = assets.length;
            for (const a of assets) assetBytes += Number(a && (a.size || (a.bytes && a.bytes.byteLength) || (a.blob && a.blob.size))) || 0;
        } catch (e) { /* ignore */ }
        const kvBytes = kvSizeChars(), kvKeys = state.kv instanceof Map ? state.kv.size : 0;
        let localBytes = 0, localKeys = 0;
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                const v = localStorage.getItem(k) || '';
                localBytes += (String(k).length + v.length) * 2;
                localKeys++;
            }
        } catch (e) { /* ignore */ }
        if (!usage) usage = kvBytes + localBytes + assetBytes + chars * 2;
        return { usage, quota, bookCount, chars, assetsCount, assetBytes, kvBytes, kvKeys, localBytes, localKeys };
    }
    function storageUsageText(u) {
        const cap = u.quota ? ` / 可用约 ${formatBytes(u.quota)}` : '';
        return [
            `已用约 ${formatBytes(u.usage)}${cap}`,
            `书籍 ${u.bookCount} 本（约 ${formatCount(u.chars)} 字） · 自定义素材 ${u.assetsCount} 个（${formatBytes(u.assetBytes)}）`,
            `本地设置/进度/规则等（IndexedDB）${formatBytes(u.kvBytes)}（${u.kvKeys} 项）` + (u.localKeys ? ` · 旧 localStorage 残留 ${formatBytes(u.localBytes)}（${u.localKeys} 项）` : ''),
        ].join('\n');
    }
    async function refreshBackupSheet() {
        if (!$('storageUsageText')) return;
        $('backupUsageMain').textContent = '正在统计本地占用…';
        $('backupUsageDetail').textContent = '';
        $('storageUsageText').textContent = '正在统计本地占用…';
        try {
            const u = await getStorageUsage();
            if (!$('storageUsageText')) return;
            $('storageUsageText').textContent = storageUsageText(u);
            $('backupUsageMain').textContent = `已用约 ${formatBytes(u.usage)}`;
            $('backupUsageDetail').textContent = `${u.bookCount} 本书 · 约 ${formatCount(u.chars)}字 · ${u.assetsCount} 个素材（${formatBytes(u.assetBytes)}）`;
            $('backupSummary').textContent = `准备导出：${u.bookCount} 本书 · 约 ${formatCount(u.chars)}字 · ${u.assetsCount} 个素材（${formatBytes(u.assetBytes)}）`;
        } catch (e) {
            $('storageUsageText').textContent = '无法统计本地占用';
            $('backupUsageMain').textContent = '无法统计本地占用';
            $('backupUsageDetail').textContent = '';
        }
    }
    function openBackupSheet() {
        closeProfileSheet();
        pendingBackupRestore = null;
        $('backupRestorePreview').hidden = true;
        $('backupRestoreSummary').textContent = '';
        $('backupRestoreFile').value = '';
        $('backupRestoreConfirm').disabled = false;
        $('backupRestoreConfirm').textContent = '确认恢复';
        $('backupMask').hidden = false;
        $('backupSheet').hidden = false;
        void refreshBackupSheet();
    }
    function closeBackupSheet() {
        $('backupMask').hidden = true;
        $('backupSheet').hidden = true;
        pendingBackupRestore = null;
        $('backupRestorePreview').hidden = true;
    }

    /* ── 写文件：APK 里走原生 ACTION_CREATE_DOCUMENT 分块写入；浏览器里退回 <a download> ── */
    function isNativeSaveAvailable() {
        return Boolean(window.SrBookNative && typeof window.SrBookNative.saveFileStart === 'function');
    }
    function saveTextViaDownload(fileName, mime, text) {
        return new Promise((resolve, reject) => {
            try {
                const blob = new Blob([text], { type: mime || 'application/octet-stream' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = fileName;
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { /* ignore */ } }, 1500);
                resolve();
            } catch (err) { reject(err); }
        });
    }
    function saveTextViaNative(fileName, mime, text) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const cleanup = () => { try { delete window.__srbookNativeSave; delete window.__srbookNativeSaveEnd; } catch (e) { /* ignore */ } };
            const fail = message => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error(message || '已取消保存'));
            };
            window.__srbookNativeSave = {
                onPicked(ok, message) {
                    if (!ok) { fail(message || '已取消保存'); return; }
                    void writeChunks();
                },
            };
            window.__srbookNativeSaveEnd = (ok, message) => {
                if (settled) return;
                settled = true;
                cleanup();
                if (ok) resolve(); else reject(new Error(message || '写入失败'));
            };
            async function writeChunks() {
                try {
                    const encoder = new TextEncoder();
                    const chunkChars = 160 * 1024;
                    let pos = 0;
                    let sent = 0;
                    while (pos < text.length) {
                        let end = Math.min(text.length, pos + chunkChars);
                        // 不把 UTF-16 代理对拆到两块里
                        if (end < text.length) {
                            const code = text.charCodeAt(end - 1);
                            if (code >= 0xD800 && code <= 0xDBFF) end--;
                        }
                        const bytes = encoder.encode(text.slice(pos, end));
                        window.SrBookNative.saveFileChunk(bytesToBase64(bytes));
                        pos = end;
                        sent++;
                        if (sent % 4 === 0) await new Promise(r => setTimeout(r, 0));
                    }
                    window.SrBookNative.saveFileEnd();
                } catch (err) {
                    try { window.SrBookNative.saveFileAbort?.(); } catch (e) { /* ignore */ }
                    fail((err && err.message) || '写入失败');
                }
            }
            try { window.SrBookNative.saveFileStart(fileName, mime || 'application/octet-stream'); }
            catch (err) { fail((err && err.message) || '无法打开保存界面'); }
        });
    }
    function saveTextFile(fileName, mime, text) {
        return isNativeSaveAvailable() ? saveTextViaNative(fileName, mime, text) : saveTextViaDownload(fileName, mime, text);
    }

    async function exportAllBackup() {
        if (!state.db) { toast('本地存储不可用，无法导出备份', 2800); return; }
        const btn = $('backupExportBtn');
        if (btn.disabled) return;
        const oldText = btn.textContent;
        btn.disabled = true;
        try {
            btn.textContent = '正在打包…';
            $('backupSummary').textContent = '正在收集书籍、设置与素材…';
            await nextFrame();
            const includeAssets = Boolean($('backupIncludeAssets') && $('backupIncludeAssets').checked);
            const obj = await buildBackupObject(includeAssets);
            const text = JSON.stringify(obj);
            const d = new Date();
            const p = n => String(n).padStart(2, '0');
            const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
            btn.textContent = '正在写入文件…';
            $('backupSummary').textContent = `备份大小约 ${formatBytes(text.length * 2)}，正在交给系统保存…`;
            await nextFrame();
            await saveTextFile(`尺素备份-${stamp}.json`, 'application/json', text);
            $('backupSummary').textContent = `已导出 ${obj.data.books.length} 本书${includeAssets ? `、${obj.data.assets.length} 个素材` : ''}（约 ${formatBytes(text.length * 2)}）。把文件放到安全的地方即可。`;
            toast('备份已导出', 2600);
        } catch (err) {
            console.warn('备份导出失败', err);
            const msg = String((err && err.message) || '请重试');
            if (msg.includes('取消')) { $('backupSummary').textContent = '已取消导出'; toast('已取消导出', 1800); }
            else { $('backupSummary').textContent = '导出失败：' + msg; toast('备份导出失败：' + msg, 3400); }
        } finally {
            btn.disabled = false;
            btn.textContent = oldText;
        }
    }
    async function handleBackupFileChosen(e) {
        const file = (e.target.files || [])[0] || null;
        e.target.value = '';
        if (!file) return;
        try {
            if (file.size > 400 * 1024 * 1024) throw new Error('备份文件太大了（上限 400 MB）');
            const text = await readFileText(file);
            let obj;
            try { obj = JSON.parse(text); } catch (err) { throw new Error('备份文件不是有效的 JSON'); }
            const sum = summarizeBackupObject(obj);
            pendingBackupRestore = obj;
            $('backupRestoreSummary').textContent = backupSummaryText(sum);
            $('backupRestorePreview').hidden = false;
            $('backupRestoreConfirm').disabled = false;
            $('backupRestoreConfirm').textContent = '确认恢复';
            toast('已读取备份，请确认恢复', 2200);
        } catch (err) {
            pendingBackupRestore = null;
            $('backupRestorePreview').hidden = true;
            toast((err && err.message) || '无法读取这个备份文件', 3200);
        }
    }
    async function confirmBackupRestore() {
        if (!pendingBackupRestore || backupRestoreBusy) return;
        backupRestoreBusy = true;
        const btn = $('backupRestoreConfirm');
        btn.disabled = true;
        btn.textContent = '正在恢复…';
        try {
            await restoreBackupPayload(pendingBackupRestore, { reload: true });
        } catch (err) {
            console.warn('恢复备份失败', err);
            toast('恢复备份失败：' + ((err && err.message) || '请检查文件'), 3600);
            btn.disabled = false;
            btn.textContent = '确认恢复';
            backupRestoreBusy = false;
        }
    }

    /* ── 单书 .srbook（含进度、书签、封面）与划线笔记 Markdown ── */
    async function exportSingleBook(bookId) {
        const book = await bookGet(bookId);
        if (!book) { toast('没有找到这本书', 2000); return false; }
        try {
            let progress = null;
            try { progress = JSON.parse(kvGet(LS_PROGRESS + bookId) || 'null'); } catch (e) { progress = null; }
            let bookmarks = [];
            try { const bm = JSON.parse(kvGet(LS_BOOKMARKS + bookId) || '[]'); if (Array.isArray(bm)) bookmarks = bm; } catch (e) { bookmarks = []; }
            let cover = null;
            try {
                const rec = await assetGet('cover:' + bookId);
                if (rec && rec.blob instanceof Blob) cover = { name: rec.name || '封面', type: rec.type || rec.blob.type || 'image/*', updatedAt: rec.updatedAt || 0, data: await blobToBase64(rec.blob) };
            } catch (e) { cover = null; }
            const payload = { format: 'srbook-export', version: 1, exportedAt: new Date().toISOString(), book, progress, bookmarks, cover };
            await saveTextFile(`${safeFileName(book.title || '尺素')}.srbook`, 'application/json', JSON.stringify(payload));
            toast('已导出这本书，可用「导入」重新导入', 2600);
            return true;
        } catch (err) {
            const msg = String((err && err.message) || '请重试');
            if (!msg.includes('取消')) toast('导出这本书失败：' + msg, 3200);
            return false;
        }
    }
    /**
     * v1.3.4：单本 TXT 快照。按当前显示状态摊平为纯文本：
     * 只用当前选中的版本（book.chapters 已是当前版本）、当前生效的渲染结果和正文修改；
     * 跳过已软删除块、被隐藏的用户消息（以及全局关闭显示时的用户消息）；不输出版本列表、
     * 隐藏状态、划线/备注、书签、进度、设置；不修改书。
     */
    function buildBookTxtSnapshot(book) {
        if (!book || !Array.isArray(book.chapters)) return '';
        const settings = state.settings || {};
        const hiddenMids = new Set(Array.isArray(book.hiddenUserMids) ? book.hiddenUserMids : []);
        const chapterTexts = [];
        for (let ci = 0; ci < book.chapters.length; ci++) {
            const ch = book.chapters[ci];
            if (!ch) continue;
            const chapterTitle = getChapterTitle(ch, ci);
            const rawChapterTitle = String(ch.title || '').trim();
            const firstHeading = chapterHeadingTitle(ch);
            const autoChapterTitle = !rawChapterTitle || rawChapterTitle === '未命名' || rawChapterTitle === '序章' || /^第\s*\d+\s*章$/.test(rawChapterTitle) || (firstHeading && rawChapterTitle === firstHeading);
            let suppressedAutoHeading = false;
            const out = [chapterTitle];
            const userMids = new Set();
            for (const b of ch.blocks || []) {
                if (!b || isBlockDeleted(b, book)) continue;
                if (b.user === true || b.t === 'u' || (book.versions && book.versions[b.mid] && book.versions[b.mid].user === true)) userMids.add(b.mid);
            }
            for (const b of ch.blocks || []) {
                if (!b || isBlockDeleted(b, book)) continue;
                const isUserBlock = Boolean(b.mid && userMids.has(b.mid));
                if (isUserBlock && settings.showUserMessages === false) continue;
                if (isUserBlock && b.mid && hiddenMids.has(b.mid)) continue;
                if (b.t === 'hr') {
                    if (settings.showDividers === true) out.push('---');
                    continue;
                }
                let text = b.x == null ? '' : String(b.x);
                const edit = b.bid && book.blockEdits && book.blockEdits[b.bid];
                if (edit && typeof edit.x === 'string') text = edit.x;
                text = text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
                if (!text.trim()) continue;
                if (b.t === 'h') {
                    if (!suppressedAutoHeading && autoChapterTitle && text.replace(/\s+/g, ' ').trim().slice(0, 80) === chapterTitle) {
                        suppressedAutoHeading = true;
                        continue;
                    }
                }
                out.push(text);
            }
            chapterTexts.push(out.join('\n\n'));
        }
        const head = [`《${String(book.title || '未命名').trim() || '未命名'}》`];
        const author = String(book.author || '').trim();
        if (author && author !== '佚名') head.push('作者：' + author);
        return [head.join('\n'), ...chapterTexts].join('\n\n\n').replace(/\n{4,}/g, '\n\n\n').trimEnd() + '\n';
    }
    async function exportSingleBookText(bookId) {
        let source = state.book && state.book.id === bookId ? state.book : null;
        if (!source) {
            try { source = await bookGet(bookId); } catch (e) { source = null; }
        }
        if (!source) { toast('没有找到这本书', 2000); return false; }
        let book = source;
        try {
            book = JSON.parse(JSON.stringify(source));
            applyRenderRulesToBook(book);
        } catch (e) { book = source; }
        const text = buildBookTxtSnapshot(book);
        if (!text.trim()) { toast('这本书没有可导出的正文', 2200); return false; }
        try {
            await saveTextFile(`${safeFileName(book.title || '尺素')}.txt`, 'text/plain', text);
            toast('已导出纯文本（.txt）', 2400);
            return true;
        } catch (err) {
            const msg = String((err && err.message) || '请重试');
            if (!msg.includes('取消')) toast('导出 TXT 失败：' + msg, 3200);
            return false;
        }
    }
    async function importSingleBookExport(obj) {
        const raw = obj && obj.book;
        if (!raw || typeof raw !== 'object') throw new Error('单书文件缺少书籍内容');
        const existed = Boolean(await metaGet(raw.id));
        const book = normalizeBook(raw, raw.title || '未命名');
        if (typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(raw.id)) book.id = raw.id;
        if (raw.titleCustom === true) book.titleCustom = true;
        await saveBook(book, { keepAddedAt: true });
        if (obj.progress && typeof obj.progress === 'object') await kvSet(LS_PROGRESS + book.id, JSON.stringify(obj.progress), '阅读进度');
        if (Array.isArray(obj.bookmarks)) await kvSet(LS_BOOKMARKS + book.id, JSON.stringify(obj.bookmarks), '书签');
        if (obj.cover && typeof obj.cover.data === 'string') {
            try {
                const blob = base64ToBlob(obj.cover.data, obj.cover.type || 'image/*');
                await assetPut({ id: 'cover:' + book.id, name: String(obj.cover.name || '封面').slice(0, 120), type: obj.cover.type || blob.type, size: blob.size, blob, updatedAt: Number(obj.cover.updatedAt) || Date.now() });
            } catch (e) { console.warn('单书封面恢复失败', e); }
        }
        return { isUpdate: existed, id: book.id };
    }
    function buildNotesMarkdown(book, bookmarks) {
        if (!book || !Array.isArray(book.chapters)) return '';
        const anns = Array.isArray(book.annotations) ? book.annotations.slice() : [];
        const marks = Array.isArray(bookmarks) ? bookmarks.slice() : [];
        if (!anns.length && !marks.length) return '';
        const lines = [];
        lines.push(`# 《${book.title || '未命名'}》划线笔记`);
        lines.push('');
        lines.push(`- 作者：${book.author || '佚名'}`);
        lines.push(`- 导出时间：${formatLocalDateTime(Date.now())}`);
        lines.push(`- 划线/备注 ${anns.length} 条 · 书签 ${marks.length} 个`);
        lines.push('');
        const byChapter = new Map();
        book.chapters.forEach((ch, ci) => {
            const bids = new Set();
            for (const b of ch.blocks || []) if (b && b.bid && !isBlockDeleted(b, book)) bids.add(b.bid);
            const hits = anns.filter(a => a && annotationSpans(a).some(s => bids.has(s.bid)));
            if (hits.length) byChapter.set(ci, hits);
        });
        for (const [ci, hits] of byChapter) {
            hits.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
            lines.push(`## ${getChapterTitle(book.chapters[ci], ci)}`);
            lines.push('');
            for (const a of hits) {
                const excerpt = String(a.excerpt || '').trim();
                if (!excerpt) continue;
                for (const q of excerpt.split(/\n+/)) lines.push(`> ${q}`);
                lines.push('');
                const note = String(a.note || '').trim();
                if (note) { for (const q of note.split(/\n+/)) lines.push(`备注：${q}`); lines.push(''); }
                const when = a.createdAt ? formatLocalDateTime(a.createdAt) : '';
                lines.push(`— ${a.kind === 'note' ? '备注' : '划线'}${when ? ' · ' + when : ''}`);
                lines.push('');
            }
        }
        if (marks.length) {
            lines.push('## 书签');
            lines.push('');
            const sorted = marks.slice().sort((a, b) => (Number(a.chapter) || 0) - (Number(b.chapter) || 0) || (Number(a.ratio) || 0) - (Number(b.ratio) || 0));
            for (const bm of sorted) {
                const ch = book.chapters[bm.chapter];
                if (!ch) continue;
                const preview = String(bm.preview || '').replace(/\s+/g, ' ').trim();
                lines.push(`- **${getChapterTitle(ch, bm.chapter)}** · 章内 ${Math.round(clamp(Number(bm.ratio) || 0, 0, 1) * 100)}%${preview ? '：' + preview : ''}`);
            }
            lines.push('');
        }
        return lines.join('\n').trimEnd() + '\n';
    }
    async function exportCurrentBookNotes() {
        if (!state.book) return false;
        const md = buildNotesMarkdown(state.book, state.bookmarks);
        if (!md) { toast('还没有可导出的划线或书签', 2200); return false; }
        try {
            await saveTextFile(`${safeFileName(state.book.title || '尺素')}-划线笔记.md`, 'text/markdown', md);
            toast('划线笔记已导出', 2300);
            return true;
        } catch (err) {
            const msg = String((err && err.message) || '请重试');
            if (!msg.includes('取消')) toast('导出笔记失败：' + msg, 3200);
            return false;
        }
    }

    function bindBackup() {
        $('profileBackupBtn').addEventListener('click', openBackupSheet);
        $('backupClose').addEventListener('click', closeBackupSheet);
        $('backupDoneBtn').addEventListener('click', closeBackupSheet);
        $('backupMask').addEventListener('click', closeBackupSheet);
        $('backupExportBtn').addEventListener('click', () => { void exportAllBackup(); });
        $('backupRestoreBtn').addEventListener('click', () => { $('backupRestoreFile').value = ''; $('backupRestoreFile').click(); });
        $('backupRestoreFile').addEventListener('change', e => { void handleBackupFileChosen(e); });
        $('backupRestoreConfirm').addEventListener('click', () => { void confirmBackupRestore(); });
        $('backupRestoreCancel').addEventListener('click', () => {
            pendingBackupRestore = null;
            $('backupRestorePreview').hidden = true;
        });
    }
