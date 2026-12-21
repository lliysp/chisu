    /* ───────────────────────── 小工具 ───────────────────────── */
    function hashStr(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0);
    }
    // v1.2.4：按 book 对象缓存 deletedBlockBids 的 Set，避免每个块都 includes 线性查找；
    // 缓存同时校验数组引用与长度，书对象/数组被替换（normalize、重导、删除）后自动重建。
    const deletedBidSetCache = new WeakMap();
    function getDeletedBidSet(book) {
        const list = book.deletedBlockBids;
        let cached = deletedBidSetCache.get(book);
        if (!cached || cached.list !== list || cached.len !== list.length) {
            cached = { list, len: list.length, set: new Set(list) };
            deletedBidSetCache.set(book, cached);
        }
        return cached.set;
    }
    /** v1.2.3：被删除（软删除，保留原位以便备份/恢复与重导保留）的正文块在统计、渲染、搜索里都视为不存在。 */
    function isBlockDeleted(block, book = state.book) {
        const bid = typeof block === 'string' ? block : (block && block.bid);
        if (!bid || !book || !Array.isArray(book.deletedBlockBids)) return false;
        return getDeletedBidSet(book).has(bid);
    }
    function bookChaptersChars(chapters, book = state.book) {
        let n = 0;
        for (const ch of chapters) for (const b of ch.blocks) if (b && b.t !== 'hr' && !isBlockDeleted(b, book)) n += (b.x || '').length;
        return n;
    }
    function formatCount(n) {
        if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + ' 亿';
        if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万';
        return String(n);
    }
    function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    /**
     * 本地存储写入失败（IndexedDB 事务失败/配额满等）统一提示；kvSet/kvRemove 内部调用。
     * 6 秒内只弹一次 toast；内存里的最新状态仍可用于导出备份。
     */
    function notifyStorageFailure(label) {
        const now = Date.now();
        console.warn('本地存储写入失败：' + label);
        state.storageFailureAt = now;
        if (now - storageWarnAt < 6000) return;
        storageWarnAt = now;
        toast(`写入失败：「${label}」没有保存。可能是本地存储空间不足，请到「个人设置 → 备份与恢复」查看占用`, 4600);
    }
    let toastTimer = 0;
    function toast(message, ms = 2300) {
        // 刚发生写入失败时，不让同一操作随后的「已保存」类提示覆盖掉失败提示
        if (Date.now() - (state.storageFailureAt || 0) < 4000 && !String(message).includes('写入失败')) return;
        const el = $('toast');
        el.textContent = message;
        el.hidden = false;
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = '';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.hidden = true; }, ms);
    }
    function readFileText(file) {
        if (typeof file.text === 'function') return file.text();
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result || ''));
            fr.onerror = () => reject(fr.error || new Error('读取失败'));
            fr.readAsText(file, 'utf-8');
        });
    }
