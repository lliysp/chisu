    function normalizeCardData(raw) {
        if (!raw || typeof raw !== 'object' || !['weibo', 'moments', 'chat', 'groupchat', 'forum'].includes(raw.type)) return null;
        try {
            const text = JSON.stringify(raw);
            if (text.length > 300000) return null;
            const card = JSON.parse(text);
            card.type = raw.type;
            return card;
        } catch (e) { return null; }
    }
    /** v1.2.6：动态渲染规则所用的已清洗原文快照（只保存从原始 JSONL 新导入/重导的书；旧书没有此字段）。 */
    function normalizeMessageSources(raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const out = {};
        let count = 0, total = 0;
        for (const [mid, entry] of Object.entries(raw)) {
            if (count >= 20000) break;
            if (!/^[A-Za-z0-9_-]{1,64}$/.test(mid)) continue;
            if (!entry || typeof entry !== 'object' || !Array.isArray(entry.texts)) continue;
            const texts = [];
            for (const t of entry.texts.slice(0, 100)) {
                if (typeof t !== 'string') continue;
                const text = t.slice(0, 2000000);
                if (total + text.length > 30000000) break;
                total += text.length;
                texts.push(text);
            }
            if (!texts.length) continue;
            out[mid] = { user: entry.user === true, name: entry.user === true ? String(entry.name || '我').slice(0, 80) : '', texts };
            count++;
        }
        return count ? out : null;
    }
    /** 一条批注覆盖的正文片段；旧版单段批注没有 spans，回退到顶层字段。 */
    function annotationSpans(ann) {
        if (!ann || typeof ann !== 'object') return [];
        if (Array.isArray(ann.spans) && ann.spans.length) return ann.spans;
        if (typeof ann.bid !== 'string' || !ann.bid) return [];
        const start = Number.isInteger(ann.start) ? Math.max(0, ann.start) : 0;
        const excerpt = typeof ann.excerpt === 'string' ? ann.excerpt : '';
        return [{ bid: ann.bid, part: Number.isInteger(ann.part) ? Math.max(0, ann.part) : 0, start, end: Number.isInteger(ann.end) ? ann.end : start + excerpt.length, excerpt }];
    }
    function annotationCoversBid(ann, bid) {
        return annotationSpans(ann).some(s => s && s.bid === bid);
    }
    function annotationSignature(ann) {
        return annotationSpans(ann).map(s => `${s.bid}#${s.part | 0}:${Number(s.start) | 0}:${Number(s.end) | 0}:${String(s.excerpt || '')}`).join('\n');
    }
    function normalizeBook(raw, fallbackName) {
        if (!raw || typeof raw !== 'object') throw new Error('不是有效的书文件');
        if (raw.format !== 'srbook-novel') throw new Error('无法识别的文件格式');
        const chapters = [];
        const rawChapters = Array.isArray(raw.chapters) ? raw.chapters : [];
        const normalizeBlocks = rawBlocks => {
            const blocks = [];
            for (const b of (Array.isArray(rawBlocks) ? rawBlocks : [])) {
                if (typeof b === 'string') {
                    if (b.trim()) blocks.push({ t: 'p', x: b });
                    continue;
                }
                if (!b || typeof b !== 'object') continue;
                const t = BLOCK_TYPES.includes(b.t) ? b.t : 'p';
                if (t === 'hr') {
                    const block = { t: 'hr' };
                    if (typeof b.mid === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(b.mid)) block.mid = b.mid;
                    if (typeof b.bid === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(b.bid)) block.bid = b.bid;
                    if (b.user === true) block.user = true;
                    blocks.push(block);
                    continue;
                }
                const x = String(b.x ?? '') || (t === 'html' && typeof b.html === 'string' && b.html.trim() ? '（自定义样式）' : '');
                if (!x.trim()) continue;
                const block = { t, x };
                if (t === 'card') { const card = normalizeCardData(b.card); if (!card) continue; block.card = card; }
                if (t === 'html') { if (typeof b.html !== 'string' || !b.html.trim()) continue; block.html = b.html.slice(0, 300000); }
                if (t === 'u' && b.name) block.name = String(b.name).slice(0, 80);
                if (b.user === true) block.user = true;
                if (typeof b.mid === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(b.mid)) block.mid = b.mid;
                if (typeof b.bid === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(b.bid)) block.bid = b.bid;
                if (Array.isArray(b.inline)) {
                    const inline = [];
                    for (const tok of b.inline.slice(0, 5000)) {
                        if (!tok || typeof tok !== 'object' || typeof tok.x !== 'string' || !tok.x) continue;
                        const item = { x: tok.x };
                        if (tok.b === true) item.b = true;
                        if (tok.i === true) item.i = true;
                        if (tok.s === true) item.s = true;
                        if (tok.code === true) item.code = true;
                        if (typeof tok.href === 'string' && /^(https?:\/\/|mailto:)/i.test(tok.href)) item.href = tok.href.slice(0, 2000);
                        inline.push(item);
                    }
                    if (inline.length) block.inline = inline;
                }
                blocks.push(block);
            }
            return blocks;
        };
        rawChapters.forEach((ch, ci) => {
            if (!ch || typeof ch !== 'object') return;
            const blocks = normalizeBlocks(ch.blocks);
            if (blocks.length) chapters.push({ title: String(ch.title || `第 ${ci + 1} 章`).slice(0, 160), blocks });
        });
        if (!chapters.length) throw new Error('这本书没有可读正文');
        const versions = {};
        if (raw.versions && typeof raw.versions === 'object' && !Array.isArray(raw.versions)) {
            let count = 0;
            for (const [mid, entry] of Object.entries(raw.versions)) {
                if (count >= 5000) break;
                if (!/^m\d+$/.test(mid) || !entry || !Array.isArray(entry.versions)) continue;
                const lists = [];
                for (const v of entry.versions.slice(0, 100)) {
                    const blocks = normalizeBlocks(v && v.blocks);
                    lists.push({ blocks: blocks.length ? blocks : [{ t: 'p', x: '（这一版没有正文）', mid }] });
                }
                if (lists.length > 1) {
                    const sel = Number.isInteger(entry.selected) ? Math.max(0, Math.min(lists.length - 1, entry.selected)) : 0;
                    versions[mid] = { selected: sel, user: entry.user === true, versions: lists };
                    count++;
                }
            }
        }
        const title = (String(raw.title || fallbackName || '未命名').trim() || '未命名').slice(0, 120);
        const author = (String(raw.author || '').trim() || '佚名').slice(0, 80);
        const titleCustom = raw.titleCustom === true;
        const groupId = typeof raw.groupId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.groupId) ? raw.groupId : '';
        const hiddenUserMids = Array.isArray(raw.hiddenUserMids)
            ? raw.hiddenUserMids.filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)).slice(0, 5000)
            : [];
        const deletedBlockBids = Array.isArray(raw.deletedBlockBids)
            ? Array.from(new Set(raw.deletedBlockBids.filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(x)))).slice(0, 20000)
            : [];
        const deletedChapterKeys = Array.isArray(raw.deletedChapterKeys)
            ? Array.from(new Set(raw.deletedChapterKeys.filter(x => typeof x === 'string' && x.length > 0 && x.length <= 5000))).slice(0, 2000)
            : [];
        const blockEdits = {};
        if (raw.blockEdits && typeof raw.blockEdits === 'object' && !Array.isArray(raw.blockEdits)) {
            let count = 0;
            for (const [bid, edit] of Object.entries(raw.blockEdits)) {
                if (count >= 10000) break;
                if (!/^[A-Za-z0-9_-]{1,96}$/.test(bid) || !edit || typeof edit.x !== 'string') continue;
                blockEdits[bid] = { x: edit.x };
                count++;
            }
        }
        const annotations = [];
        if (Array.isArray(raw.annotations)) {
            for (const a of raw.annotations.slice(0, 10000)) {
                if (!a || typeof a !== 'object' || typeof a.id !== 'string') continue;
                // 跨段选词：spans 保存每个段落里的一段；旧单段批注没有 spans，用顶层字段当唯一一段。
                const rawSpans = Array.isArray(a.spans) && a.spans.length ? a.spans : [a];
                const spans = [];
                for (const s of rawSpans.slice(0, 500)) {
                    if (!s || typeof s !== 'object' || typeof s.bid !== 'string') continue;
                    if (!/^[A-Za-z0-9_-]{1,96}$/.test(s.bid)) continue;
                    const spanExcerpt = typeof s.excerpt === 'string' ? s.excerpt : '';
                    if (!spanExcerpt) continue;
                    const spanStart = Number.isInteger(s.start) ? Math.max(0, s.start) : 0;
                    spans.push({
                        bid: s.bid,
                        part: Number.isInteger(s.part) ? Math.max(0, s.part) : 0,
                        start: spanStart,
                        end: spanStart + spanExcerpt.length,
                        excerpt: spanExcerpt.slice(0, 4000),
                    });
                }
                if (!spans.length) continue;
                const first = spans[0];
                let excerpt = typeof a.excerpt === 'string' ? a.excerpt : '';
                if (!excerpt) excerpt = spans.map(s => s.excerpt).join('\n');
                annotations.push({
                    id: a.id.slice(0, 80),
                    bid: first.bid,
                    part: first.part,
                    start: first.start,
                    end: first.end,
                    excerpt: excerpt.slice(0, 4000),
                    kind: a.kind === 'note' ? 'note' : 'underline',
                    note: typeof a.note === 'string' ? a.note.slice(0, 4000) : '',
                    createdAt: Number(a.createdAt) || 0,
                    ...(spans.length > 1 ? { spans } : {}),
                });
            }
        }
        const messageSources = normalizeMessageSources(raw.messageSources);
        const renderRuleStamp = typeof raw.renderRuleStamp === 'string' && /^[A-Za-z0-9_-]{0,64}$/.test(raw.renderRuleStamp) ? raw.renderRuleStamp : '';
        const srcId = title + '\u0001' + author;
        return {
            format: 'srbook-novel',
            version: 1,
            id: 'b' + hashStr(srcId).toString(36),
            title,
            author,
            createdAt: raw.createdAt || null,
            source: raw.source || null,
            chapters,
            ...(Object.keys(versions).length ? { versions } : {}),
            ...(hiddenUserMids.length ? { hiddenUserMids } : {}),
            ...(deletedBlockBids.length ? { deletedBlockBids } : {}),
            ...(Object.keys(blockEdits).length ? { blockEdits } : {}),
            ...(annotations.length ? { annotations } : {}),
            ...(groupId ? { groupId } : {}),
            ...(titleCustom ? { titleCustom: true } : {}),
            ...(messageSources ? { messageSources } : {}),
            ...(renderRuleStamp ? { renderRuleStamp } : {}),
            ...(deletedChapterKeys.length ? { deletedChapterKeys } : {}),
        };
    }
    function migrateLegacyMessageIds(book) {
        if (!book || !Array.isArray(book.chapters)) return false;
        let changed = false;
        const versions = book.versions && typeof book.versions === 'object' ? book.versions : {};
        for (const [mid, entry] of Object.entries(versions)) {
            if (!entry || !Array.isArray(entry.versions)) continue;
            entry.versions.forEach((v, vi) => {
                for (const [bi, b] of ((v && v.blocks) || []).entries()) {
                    if (!b || typeof b !== 'object' || b.t === 'hr') continue;
                    if (typeof b.bid === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(b.bid)) continue;
                    b.bid = `${mid}v${vi}b${bi}`;
                    changed = true;
                }
            });
        }
        book.chapters.forEach((ch, ci) => {
            let groupNo = 0;
            let currentMid = null;
            let lastWasUser = false;
            const midCounts = {};
            const midOccurrences = {};
            // 旧版把 hr 的 mid 丢掉了：夹在同一条消息两段之间的 hr 归回这条消息，隐藏整条时才不会漏出分割线。
            for (let i = 1; i < (ch.blocks || []).length - 1; i++) {
                const b = ch.blocks[i], prev = ch.blocks[i - 1], next = ch.blocks[i + 1];
                if (!b || b.t !== 'hr' || b.mid) continue;
                if (prev && next && prev.mid && prev.mid === next.mid) {
                    b.mid = prev.mid;
                    if (prev.user === true) b.user = true;
                    changed = true;
                }
            }
            for (const b of ch.blocks || []) {
                if (!b || b.t !== 'u') { lastWasUser = false; currentMid = null; continue; }
                if (b.mid) { currentMid = b.mid; lastWasUser = true; continue; }
                if (!lastWasUser || !currentMid) {
                    groupNo++;
                    currentMid = `u${ci}_${groupNo}`;
                }
                b.mid = currentMid;
                lastWasUser = true;
                changed = true;
            }
            for (const b of ch.blocks || []) {
                if (!b || b.t === 'hr') continue;
                if (typeof b.bid === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(b.bid)) {
                    if (b.mid) { const occ = midOccurrences[b.mid] || 0; midOccurrences[b.mid] = occ + 1; }
                    continue;
                }
                const mid = typeof b.mid === 'string' ? b.mid : '';
                let occ = 0;
                if (mid) { occ = midOccurrences[mid] || 0; midOccurrences[mid] = occ + 1; }
                let bid = '';
                if (mid && versions[mid] && Array.isArray(versions[mid].versions)) {
                    const sel = Number.isInteger(versions[mid].selected) ? versions[mid].selected : 0;
                    const list = ((versions[mid].versions[sel] && versions[mid].versions[sel].blocks) || []).filter(x => x && x.t !== 'hr');
                    const src = list[occ];
                    if (src && typeof src.bid === 'string') bid = src.bid;
                    else bid = `${mid}v${sel}b${occ}`;
                } else if (mid) {
                    bid = `${mid}v0b${occ}`;
                } else {
                    bid = `l${ci}b${Math.max(0, (midCounts.__legacy || 0))}`;
                    midCounts.__legacy = (midCounts.__legacy || 0) + 1;
                }
                if (bid) { b.bid = bid; changed = true; }
            }
        });
        return changed;
    }
    /** 把同一消息切到指定版本（与 switchMessageVersion 的章节重建逻辑一致，但只改传入的书对象）。 */
    function applyVersionSelectionToChapters(book, mid, selected) {
        const entry = book.versions && book.versions[mid];
        if (!entry || !Array.isArray(entry.versions) || !entry.versions[selected]) return false;
        entry.selected = selected;
        const blocksForVersion = (entry.versions[selected] && entry.versions[selected].blocks) || [];
        let found = false;
        for (const ch of book.chapters) {
            if (!ch.blocks.some(b => b && b.mid === mid)) continue;
            found = true;
            const blocks = [];
            let inserted = false;
            for (const b of ch.blocks) {
                if (b && b.mid === mid) {
                    if (!inserted) { for (const nb of blocksForVersion) blocks.push({ ...nb }); inserted = true; }
                } else blocks.push(b);
            }
            ch.blocks = blocks;
        }
        return found;
    }
    /**
     * 同一本书重新导入时，新正文覆盖旧正文，但把只存在手机上的阅读期数据搬到新书上：
     * 划线/备注/正文编辑（仅当原 bid 仍存在）、逐条隐藏的用户消息、在阅读器里切换过的版本、
     * 书架分组、手动改过的书名。返回保留数量供导入完成提示。
     */
    function preserveReadingDataOnReimport(oldBook, newBook, oldMeta) {
        const kept = { annotations: 0, blockEdits: 0, hiddenUserMids: 0, versions: 0, group: false, title: false, blockDeletes: 0 };
        if (!oldBook || typeof oldBook !== 'object' || !newBook) return kept;
        // 手动删掉的章，在重新导入同一本时也不能复活（按该章来源消息的 mid 指纹匹配）。
        const deletedChapterKeys = new Set((Array.isArray(oldBook.deletedChapterKeys) ? oldBook.deletedChapterKeys : []).filter(k => typeof k === 'string'));
        if (deletedChapterKeys.size && Array.isArray(newBook.chapters)) {
            const removedChapters = newBook.chapters.filter(ch => deletedChapterKeys.has(chapterSignature(ch)));
            if (removedChapters.length && removedChapters.length < newBook.chapters.length) {
                const removedMids = new Set();
                const removedBids = new Set();
                for (const ch of removedChapters) {
                    for (const b of (ch.blocks || [])) {
                        if (!b) continue;
                        if (b.mid) removedMids.add(b.mid);
                        if (b.bid) removedBids.add(b.bid);
                    }
                }
                for (const mid of removedMids) {
                    const entry = newBook.versions && newBook.versions[mid];
                    for (const version of (entry && entry.versions) || []) for (const b of (version && version.blocks) || []) if (b && b.bid) removedBids.add(b.bid);
                }
                newBook.chapters = newBook.chapters.filter(ch => !removedChapters.includes(ch));
                renumberAutoTitles(newBook.chapters);
                if (newBook.messageSources && typeof newBook.messageSources === 'object') {
                    for (const mid of removedMids) delete newBook.messageSources[mid];
                    if (!Object.keys(newBook.messageSources).length) delete newBook.messageSources;
                }
                if (newBook.versions && typeof newBook.versions === 'object') {
                    for (const mid of removedMids) delete newBook.versions[mid];
                    if (!Object.keys(newBook.versions).length) delete newBook.versions;
                }
                if (Array.isArray(newBook.annotations)) {
                    newBook.annotations = newBook.annotations.filter(a => a && !annotationSpans(a).some(s => removedBids.has(s.bid)));
                    if (!newBook.annotations.length) delete newBook.annotations;
                }
                if (newBook.blockEdits && typeof newBook.blockEdits === 'object') {
                    for (const bid of removedBids) delete newBook.blockEdits[bid];
                    if (!Object.keys(newBook.blockEdits).length) delete newBook.blockEdits;
                }
                if (Array.isArray(newBook.deletedBlockBids)) {
                    newBook.deletedBlockBids = newBook.deletedBlockBids.filter(bid => !removedBids.has(bid));
                    if (!newBook.deletedBlockBids.length) delete newBook.deletedBlockBids;
                }
                if (Array.isArray(newBook.hiddenUserMids)) {
                    newBook.hiddenUserMids = newBook.hiddenUserMids.filter(mid => !removedMids.has(mid));
                    if (!newBook.hiddenUserMids.length) delete newBook.hiddenUserMids;
                }
            }
            newBook.deletedChapterKeys = Array.from(deletedChapterKeys);
        }
        const newMids = new Set();
        for (const ch of newBook.chapters || []) for (const b of ch.blocks || []) if (b && b.mid) newMids.add(b.mid);
        for (const mid of Object.keys(newBook.versions || {})) newMids.add(mid);

        if (oldBook.versions && newBook.versions) {
            for (const [mid, oldEntry] of Object.entries(oldBook.versions)) {
                const newEntry = newBook.versions[mid];
                if (!newEntry || !oldEntry || !Number.isInteger(oldEntry.selected)) continue;
                const sel = oldEntry.selected;
                if (sel < 0 || sel >= newEntry.versions.length) continue;
                if (newEntry.selected !== sel && applyVersionSelectionToChapters(newBook, mid, sel)) kept.versions++;
            }
        }

        const newBids = new Set();
        for (const ch of newBook.chapters || []) for (const b of ch.blocks || []) if (b && b.bid) newBids.add(b.bid);
        for (const entry of Object.values(newBook.versions || {})) {
            for (const v of (entry && entry.versions) || []) for (const b of (v && v.blocks) || []) if (b && b.bid) newBids.add(b.bid);
        }

        const anns = Array.isArray(newBook.annotations) ? newBook.annotations.slice() : [];
        const annIds = new Set(anns.map(a => a && a.id));
        for (const a of (Array.isArray(oldBook.annotations) ? oldBook.annotations : [])) {
            if (!a || annIds.has(a.id)) continue;
            const spans = annotationSpans(a);
            if (!spans.length || !spans.every(s => s && s.bid && newBids.has(s.bid))) continue;
            anns.push(a);
            annIds.add(a.id);
            kept.annotations++;
        }
        if (anns.length) newBook.annotations = anns;

        const edits = { ...(newBook.blockEdits && typeof newBook.blockEdits === 'object' ? newBook.blockEdits : {}) };
        for (const [bid, edit] of Object.entries(oldBook.blockEdits || {})) {
            if (!edit || typeof edit.x !== 'string' || edits[bid] || !newBids.has(bid)) continue;
            edits[bid] = { x: edit.x };
            kept.blockEdits++;
        }
        if (Object.keys(edits).length) newBook.blockEdits = edits;

        const hidden = new Set(Array.isArray(newBook.hiddenUserMids) ? newBook.hiddenUserMids : []);
        for (const mid of (Array.isArray(oldBook.hiddenUserMids) ? oldBook.hiddenUserMids : [])) {
            if (!mid || hidden.has(mid) || !newMids.has(mid)) continue;
            hidden.add(mid);
            kept.hiddenUserMids++;
        }
        if (hidden.size) newBook.hiddenUserMids = Array.from(hidden);

        // v1.2.3：删除过的正文块只在新书仍存在同一 bid 时继续隐藏（失效的自然消失）
        const deleted = new Set(Array.isArray(newBook.deletedBlockBids) ? newBook.deletedBlockBids : []);
        for (const bid of (Array.isArray(oldBook.deletedBlockBids) ? oldBook.deletedBlockBids : [])) {
            if (!bid || deleted.has(bid) || !newBids.has(bid)) continue;
            deleted.add(bid);
            kept.blockDeletes++;
        }
        if (deleted.size) newBook.deletedBlockBids = Array.from(deleted);

        const oldGroup = (typeof oldBook.groupId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(oldBook.groupId))
            ? oldBook.groupId
            : (oldMeta && typeof oldMeta.groupId === 'string' ? oldMeta.groupId : '');
        if (oldGroup) { newBook.groupId = oldGroup; kept.group = true; }

        if (oldBook.titleCustom === true && oldBook.title) {
            newBook.title = oldBook.title;
            newBook.titleCustom = true;
            kept.title = true;
        }
        return kept;
    }
    function keptReadingSummary(kept) {
        if (!kept) return '';
        const bits = [];
        if (kept.annotations) bits.push(`${kept.annotations} 条划线/备注`);
        if (kept.blockEdits) bits.push(`${kept.blockEdits} 处正文修改`);
        if (kept.hiddenUserMids) bits.push(`${kept.hiddenUserMids} 条隐藏消息`);
        if (kept.versions) bits.push(`${kept.versions} 处版本选择`);
        if (kept.blockDeletes) bits.push(`${kept.blockDeletes} 段正文已删除`);
        if (kept.group) bits.push('分组');
        if (kept.title) bits.push('自定义书名');
        return bits.join('、');
    }
    async function importBook(book) {
        const existing = await metaGet(book.id);
        let kept = null;
        if (existing) {
            const oldBook = await bookGet(book.id);
            const oldSource = oldBook && oldBook.source && oldBook.source.chatId || '';
            const newSource = book.source && book.source.chatId || '';
            // 同名同作者的不同分支（例如同一开场白导出的两条聊天）不能互相覆盖。
            if (oldSource && newSource && oldSource !== newSource) {
                const baseKey = `${book.title || ''}\u0001${book.author || ''}\u0001${newSource}`;
                let id = 'b' + hashStr(baseKey).toString(36);
                let n = 1;
                while (await metaGet(id)) { id = 'b' + hashStr(baseKey + '\u0001' + n).toString(36); n++; }
                const unique = { ...book, id };
                try { applyRenderRulesToBook(unique); } catch (e) { console.warn('自定义渲染规则应用失败', e); }
                await saveBook(unique, { keepAddedAt: false });
                return { isUpdate: false };
            }
            kept = preserveReadingDataOnReimport(oldBook, book, existing);
        }
        // v1.2.6：importBook 收到的若是带原文快照的新书，按当前启用规则即时渲染；关规则后重开会从 messageSources 重建回原文
        try { applyRenderRulesToBook(book); } catch (e) { console.warn('自定义渲染规则应用失败', e); }
        // 用同一个 id 覆盖同一本书时保留 addedAt（见 saveBook）
        await saveBook(book, { keepAddedAt: true });
        return { isUpdate: Boolean(existing), kept };
    }
    /* ── v1.2.6 自定义渲染规则的动态渲染（不再在导入时写死替换结果） ── */
    function getEnabledCustomRenderRules() {
        return (Array.isArray(state.customRenderRules) ? state.customRenderRules : []).filter(r => r && r.disabled !== true && typeof r.findRegex === 'string' && r.findRegex.trim());
    }
    /** 当前启用规则集合的稳定签名：无启用规则为 ''；停用/恢复同一组规则会得到同一签名（渲染块 bid 随之稳定）。 */
    function renderRuleStamp(rules) {
        const enabled = (Array.isArray(rules) ? rules : []).filter(r => r && r.disabled !== true && typeof r.findRegex === 'string' && r.findRegex.trim());
        if (!enabled.length) return '';
        return hashStr(JSON.stringify(enabled.map(r => [r.findRegex, String(r.replaceString ?? '')]))).toString(36);
    }
    /**
     * 把书的 messageSources（清洗后的原文快照）按当前启用的自定义渲染规则重建成块：
     * - 启用规则改写过内容的块用 `mid vN r<规则签名> b<序号>` 的 bid，原书 base 块的 bid 不受影响；
     * - 关掉规则时重建回原 base 块（bid 仍为 `mid vN b<序号>`），原先的划线/修改/删除若挂在 base bid 上会重新生效；
     * - 规则没改写的消息仍用 base bid；源文本和规则都没变（签名相同）时直接跳过。
     * 只处理带 messageSources 的书（v1.2.6 起新导入/重导的）；旧书没有原文快照，保持原样。
     * 返回 true 表示有内容被重建、调用方应保存书。
     */
    function applyRenderRulesToBook(book) {
        if (!book || !book.messageSources || typeof book.messageSources !== 'object') return false;
        const api = window.SrBookChatImport;
        if (!api || typeof api.renderMessageBlocks !== 'function') return false;
        const rules = getEnabledCustomRenderRules();
        const stamp = renderRuleStamp(rules);
        if (String(book.renderRuleStamp || '') === stamp) return false;
        const rebuilt = new Map();
        for (const [mid, src] of Object.entries(book.messageSources)) {
            if (!src || typeof src !== 'object' || !Array.isArray(src.texts) || !src.texts.length) continue;
            const perVersion = src.texts.map((text, vi) => {
                const res = api.renderMessageBlocks(String(text ?? ''), { user: src.user === true, name: src.name || '我', rules });
                let blocks = Array.isArray(res.blocks) ? res.blocks : [];
                const placeholder = !blocks.length;
                if (placeholder) blocks = [{ t: 'p', x: '（这一版没有正文）' }];
                const scope = res.changed && stamp ? `r${stamp}` : '';
                blocks.forEach((b, bi) => {
                    b.mid = mid;
                    if (src.user === true && !placeholder) b.user = true;
                    b.bid = `${mid}v${vi}${scope}b${bi}`;
                });
                return blocks;
            });
            rebuilt.set(mid, perVersion);
        }
        if (!rebuilt.size) return false;
        let touched = false;
        if (book.versions && typeof book.versions === 'object') {
            for (const [mid, entry] of Object.entries(book.versions)) {
                const perVersion = rebuilt.get(mid);
                if (!perVersion || !entry || !Array.isArray(entry.versions)) continue;
                for (let vi = 0; vi < entry.versions.length && vi < perVersion.length; vi++) {
                    if (!entry.versions[vi] || typeof entry.versions[vi] !== 'object') entry.versions[vi] = {};
                    entry.versions[vi].blocks = perVersion[vi].map(b => ({ ...b }));
                }
                touched = true;
            }
        }
        for (const ch of book.chapters || []) {
            if (!ch || !Array.isArray(ch.blocks)) continue;
            const out = [];
            const seen = new Set();
            for (const b of ch.blocks) {
                const mid = b && typeof b.mid === 'string' ? b.mid : '';
                if (mid && rebuilt.has(mid)) {
                    if (seen.has(mid)) continue;
                    seen.add(mid);
                    const entry = book.versions && book.versions[mid];
                    const vi = entry && Number.isInteger(entry.selected) ? entry.selected : 0;
                    const per = rebuilt.get(mid);
                    const blocks = per[vi] || per[0] || [];
                    for (const nb of blocks) out.push({ ...nb });
                    touched = true;
                } else out.push(b);
            }
            ch.blocks = out;
        }
        book.renderRuleStamp = stamp;
        return touched;
    }
