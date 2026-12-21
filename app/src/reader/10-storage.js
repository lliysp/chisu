    /* ───────────────────────── IndexedDB ───────────────────────── */
    function openDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VER);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('shelf')) db.createObjectStore('shelf', { keyPath: 'id' });
                if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
                if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
                // v3：原先散在 localStorage 的应用数据（设置/资料/分组/排序/规则/进度/书签/seeded）全部搬进 kv 仓库
                if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('无法打开本地书架'));
        });
    }
    function reqP(req) {
        return new Promise((resolve, reject) => {
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }
    function txDone(tx) {
        return new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
        });
    }
    async function shelfAll() {
        return reqP(state.db.transaction('shelf', 'readonly').objectStore('shelf').getAll());
    }
    async function bookGet(id) {
        return reqP(state.db.transaction('books', 'readonly').objectStore('books').get(id));
    }
    async function metaGet(id) {
        return reqP(state.db.transaction('shelf', 'readonly').objectStore('shelf').get(id));
    }
    async function assetGet(id) {
        return reqP(state.db.transaction('assets', 'readonly').objectStore('assets').get(id));
    }
    async function assetPut(record) {
        const tx = state.db.transaction('assets', 'readwrite');
        tx.objectStore('assets').put(record);
        await txDone(tx);
    }
    async function assetDelete(id) {
        const tx = state.db.transaction('assets', 'readwrite');
        tx.objectStore('assets').delete(id);
        await txDone(tx);
    }

    /* ───────────────────────── kv：应用键值数据（IndexedDB v3，取代 localStorage） ───────────────────────── */
    const KV_STORE = 'kv';
    const LEGACY_LS_PREFIX = 'srbook:reader:';
    let kvChain = Promise.resolve(true);
    /** 同步读内存里的最新值（写操作先更新内存、再排队写 IndexedDB）。 */
    function kvGet(key, fallback = null) {
        const v = state.kv instanceof Map ? state.kv.get(key) : undefined;
        return v === undefined ? fallback : v;
    }
    function kvEntriesSnapshot() {
        const out = {};
        if (state.kv instanceof Map) for (const [k, v] of state.kv) out[k] = v;
        return out;
    }
    function kvSizeChars() {
        let n = 0;
        if (state.kv instanceof Map) for (const [k, v] of state.kv) n += (String(k).length + String(v).length) * 2;
        return n;
    }
    function kvPutNow(key, value, label) {
        return new Promise(resolve => {
            let finished = false;
            const finish = ok => {
                if (finished) return;
                finished = true;
                if (!ok) notifyStorageFailure(label);
                resolve(ok);
            };
            if (!state.db) { finish(false); return; }
            // 仅回归测试注入用：state.kvFailPattern 命中某个键时模拟 IndexedDB 写入失败
            if (state.kvFailPattern && String(key).includes(state.kvFailPattern)) { finish(false); return; }
            try {
                const tx = state.db.transaction(KV_STORE, 'readwrite');
                tx.objectStore(KV_STORE).put({ key, value });
                tx.oncomplete = () => finish(true);
                tx.onerror = () => finish(false);
                tx.onabort = () => finish(false);
            } catch (err) { finish(false); }
        });
    }
    /** 立即更新内存并排队写入 IndexedDB；返回 Promise<boolean>（true=已落盘）。调用方可 await，也可忽略（页面事件回调多忽略）。 */
    function kvSet(key, value, label = '本地数据') {
        const text = String(value);
        if (!(state.kv instanceof Map)) state.kv = new Map();
        state.kv.set(key, text);
        kvChain = kvChain.then(() => kvPutNow(key, text, label), () => kvPutNow(key, text, label));
        return kvChain;
    }
    function kvRemove(key, label = '本地数据') {
        if (state.kv instanceof Map) state.kv.delete(key);
        const run = () => new Promise(resolve => {
            let finished = false;
            const finish = ok => { if (finished) return; finished = true; if (!ok) notifyStorageFailure(label); resolve(ok); };
            if (!state.db) { finish(false); return; }
            if (state.kvFailPattern && String(key).includes(state.kvFailPattern)) { finish(false); return; }
            try {
                const tx = state.db.transaction(KV_STORE, 'readwrite');
                tx.objectStore(KV_STORE).delete(key);
                tx.oncomplete = () => finish(true);
                tx.onerror = () => finish(false);
                tx.onabort = () => finish(false);
            } catch (err) { finish(false); }
        });
        kvChain = kvChain.then(run, run);
        return kvChain;
    }
    /** 等所有排队的 kv 写入/删除落盘。 */
    function kvFlush() { return kvChain; }
    /** 绕过内存缓存直接读 IndexedDB kv（测试/诊断用）。 */
    async function kvGetPersisted(key) {
        await kvFlush();
        if (!state.db) return null;
        const rec = await reqP(state.db.transaction(KV_STORE, 'readonly').objectStore(KV_STORE).get(key));
        return rec && typeof rec.value === 'string' ? rec.value : null;
    }
    /**
     * 把旧版留在 localStorage 里的 srbook:reader:* 键一次性搬进 IndexedDB kv：
     * kv 里已有的键以 kv 为准（只清掉旧 localStorage 副本）；没有的才复制；
     * 整个 IndexedDB 事务成功后才删除对应 localStorage 键，失败则旧键原样保留以供下次重试。
     */
    async function migrateLegacyLocalStorage() {
        const keys = [];
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.indexOf(LEGACY_LS_PREFIX) === 0) keys.push(k);
            }
        } catch (e) { return { migrated: 0, removed: 0, skipped: 0, error: String(e && e.message || e) }; }
        if (!keys.length) return { migrated: 0, removed: 0, skipped: 0, error: '' };
        let migrated = 0, skipped = 0;
        const pending = [];
        let tx = null;
        try {
            tx = state.db.transaction(KV_STORE, 'readwrite');
            const store = tx.objectStore(KV_STORE);
            for (const k of keys) {
                if (state.kv.has(k)) { skipped++; continue; }
                let v = null;
                try { v = localStorage.getItem(k); } catch (e) { v = null; }
                if (typeof v !== 'string') continue;
                store.put({ key: k, value: v });
                pending.push([k, v]);
                migrated++;
            }
            await txDone(tx);
        } catch (e) {
            console.warn('迁移旧 localStorage 到 IndexedDB 失败，旧数据保留待重试', e);
            notifyStorageFailure('迁移旧本地数据');
            return { migrated: 0, removed: 0, skipped, error: String(e && e.message || e) };
        }
        for (const [k, v] of pending) state.kv.set(k, v);
        let removed = 0;
        for (const k of keys) {
            try { localStorage.removeItem(k); removed++; } catch (e) { /* 旧键删不掉也不影响 kv 已落盘 */ }
        }
        return { migrated, removed, skipped, error: '' };
    }
    /** 启动时把 IndexedDB kv 读进内存，并执行旧 localStorage 迁移。 */
    async function kvLoadAndMigrate() {
        const records = await reqP(state.db.transaction(KV_STORE, 'readonly').objectStore(KV_STORE).getAll());
        state.kv = new Map();
        for (const rec of records || []) {
            if (rec && typeof rec.key === 'string' && typeof rec.value === 'string') state.kv.set(rec.key, rec.value);
        }
        const migrated = await migrateLegacyLocalStorage();
        state.kvReady = true;
        if (migrated.migrated || migrated.skipped) console.info('旧 localStorage → IndexedDB kv：', migrated);
        return migrated;
    }

    async function saveBook(book, { keepAddedAt = true, addedAt = 0 } = {}) {
        const existing = keepAddedAt ? await metaGet(book.id) : null;
        const chars = bookChaptersChars(book.chapters, book);
        const meta = {
            id: book.id,
            title: book.title,
            author: book.author || '',
            chapterCount: book.chapters.length,
            chars,
            createdAt: book.createdAt || null,
            addedAt: Number(addedAt) > 0 ? Number(addedAt) : (existing?.addedAt || Date.now()),
            sourceChatId: (book.source && book.source.chatId) || '',
            groupId: book.groupId || '',
        };
        const tx = state.db.transaction(['shelf', 'books'], 'readwrite');
        tx.objectStore('shelf').put(meta);
        tx.objectStore('books').put(book);
        await txDone(tx);
    }
    async function removeBook(id) {
        const tx = state.db.transaction(['shelf', 'books'], 'readwrite');
        tx.objectStore('shelf').delete(id);
        tx.objectStore('books').delete(id);
        await txDone(tx);
        await kvRemove(LS_PROGRESS + id, '阅读进度');
        await kvRemove(LS_BOOKMARKS + id, '书签');
        try { await assetDelete('cover:' + id); } catch (e) { console.warn('封面删除失败', e); }
        if (state.bookCovers[id]) URL.revokeObjectURL(state.bookCovers[id]);
        delete state.bookCovers[id];
    }
