    /* ───────────────────────── 阅读 ───────────────────────── */
    function splitParagraphs(text) {
        return String(text || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    }
    const DIALOGUE_RE = /“[^”]+”|‘[^’]+’|「[^」]+」|『[^』]+』|"[^"]+"/g;
    function appendDialogueText(parent, text) {
        const value = String(text ?? '');
        if (!value) return;
        let last = 0;
        DIALOGUE_RE.lastIndex = 0;
        let match;
        while ((match = DIALOGUE_RE.exec(value))) {
            if (match.index > last) parent.appendChild(document.createTextNode(value.slice(last, match.index)));
            const span = document.createElement('span');
            span.className = 'dialogue';
            span.textContent = match[0];
            parent.appendChild(span);
            last = DIALOGUE_RE.lastIndex;
        }
        if (last < value.length) parent.appendChild(document.createTextNode(value.slice(last)));
    }
    function appendRichToken(parent, token) {
        if (!token || typeof token.x !== 'string' || !token.x) return;
        const classes = [];
        if (token.b) classes.push('md-strong');
        if (token.i) classes.push('md-em');
        if (token.s) classes.push('md-del');
        if (token.code) classes.push('md-code');
        if (token.href) classes.push('md-link');
        if (!classes.length) { appendDialogueText(parent, token.x); return; }
        const node = document.createElement(token.code ? 'code' : 'span');
        node.className = classes.join(' ');
        if (token.href) { node.title = token.href; node.dataset.href = token.href; }
        appendDialogueText(node, token.x);
        parent.appendChild(node);
    }
    function getEffectiveBlock(block) {
        const edits = state.book && state.book.blockEdits;
        const edit = block && block.bid && edits && edits[block.bid];
        if (!edit || typeof edit.x !== 'string') return block;
        let inline;
        if (block.t !== 'code') {
            try {
                const parser = window.SrBookChatImport && window.SrBookChatImport.parseInlineMarkdown;
                if (typeof parser === 'function') inline = parser(edit.x);
            } catch (e) { /* 纯文本回退 */ }
        }
        return { ...block, x: edit.x, inline };
    }
    /** v1.2.8：一章渲染前建一次索引，避免每个段落都遍历整本批注数组；跨段批注按每个片段登记。 */
    function buildAnnotationIndex() {
        const index = new Map();
        const list = state.book && Array.isArray(state.book.annotations) ? state.book.annotations : null;
        if (!list || !list.length) return index;
        for (const ann of list) {
            const spans = annotationSpans(ann);
            for (let spanIndex = 0; spanIndex < spans.length; spanIndex++) {
                const span = spans[spanIndex];
                if (!span || typeof span.bid !== 'string' || !span.bid) continue;
                const key = `${span.bid}#${span.part | 0}`;
                let bucket = index.get(key);
                if (!bucket) { bucket = []; index.set(key, bucket); }
                bucket.push({ ann, span, spanIndex, spanCount: spans.length });
            }
        }
        return index;
    }
    function annotationsForPart(bid, partIndex, text, annotationIndex) {
        if (!bid || !state.book) return [];
        let entries = annotationIndex ? annotationIndex.get(`${bid}#${partIndex | 0}`) : null;
        if (!annotationIndex) {
            entries = [];
            for (const ann of (Array.isArray(state.book.annotations) ? state.book.annotations : [])) {
                const spans = annotationSpans(ann);
                for (let spanIndex = 0; spanIndex < spans.length; spanIndex++) {
                    const span = spans[spanIndex];
                    if (span && span.bid === bid && (span.part | 0) === (partIndex | 0)) entries.push({ ann, span, spanIndex, spanCount: spans.length });
                }
            }
        }
        if (!entries || !entries.length) return [];
        const out = [];
        for (const entry of entries) {
            const { ann, span, spanIndex, spanCount } = entry;
            if (!ann || !span) continue;
            const excerpt = String(span.excerpt || '');
            if (!excerpt) continue;
            let start = -1;
            if (Number.isInteger(span.start) && text.slice(span.start, span.start + excerpt.length) === excerpt) start = span.start;
            else start = text.indexOf(excerpt);
            if (start < 0) continue;
            const hasNote = ann.kind === 'note' && Boolean(String(ann.note || '').trim());
            out.push({ id: ann.id, start, end: start + excerpt.length, note: hasNote, noteEnd: hasNote && spanIndex === spanCount - 1 });
        }
        return out;
    }
    function appendBlockText(parent, text, inline, annotations) {
        const tokens = Array.isArray(inline) && inline.length ? inline.slice() : [{ x: String(text ?? '') }];
        const plain = tokens.map(t => (t && typeof t.x === 'string' ? t.x : '')).join('');
        const dialogue = [];
        DIALOGUE_RE.lastIndex = 0;
        let match;
        while ((match = DIALOGUE_RE.exec(plain))) dialogue.push({ start: match.index, end: match.index + match[0].length });
        const marks = (Array.isArray(annotations) ? annotations : []).filter(a => a.start >= 0 && a.end > a.start && a.start < plain.length)
            .map(a => ({ ...a, end: Math.min(a.end, plain.length) })).sort((a, b) => a.start - b.start || a.end - b.end);
        let offset = 0;
        for (const token of tokens) {
            if (!token || typeof token.x !== 'string' || !token.x) continue;
            const start = offset;
            const end = offset + token.x.length;
            offset = end;
            const classes = [];
            if (token.b) classes.push('md-strong');
            if (token.i) classes.push('md-em');
            if (token.s) classes.push('md-del');
            if (token.code) classes.push('md-code');
            if (token.href) classes.push('md-link');
            let target = parent;
            if (classes.length) {
                target = document.createElement(token.code ? 'code' : 'span');
                target.className = classes.join(' ');
                if (token.href) { target.title = token.href; target.dataset.href = token.href; }
                parent.appendChild(target);
            }
            const cuts = new Set([start, end]);
            for (const r of dialogue) if (r.end > start && r.start < end) { cuts.add(Math.max(start, r.start)); cuts.add(Math.min(end, r.end)); }
            for (const a of marks) if (a.end > start && a.start < end) { cuts.add(Math.max(start, a.start)); cuts.add(Math.min(end, a.end)); }
            const bounds = Array.from(cuts).sort((a, b) => a - b);
            for (let i = 0; i < bounds.length - 1; i++) {
                const a = bounds[i], b = bounds[i + 1];
                if (b <= a) continue;
                const piece = token.x.slice(a - start, b - start);
                let node = document.createTextNode(piece);
                if (dialogue.some(r => r.start <= a && r.end >= b)) {
                    const span = document.createElement('span');
                    span.className = 'dialogue';
                    span.appendChild(node);
                    node = span;
                }
                const active = marks.filter(mark => mark.start <= a && mark.end >= b);
                for (const mark of active) {
                    const span = document.createElement('span');
                    span.className = 'underline-mark' + (mark.note ? ' is-note' : '');
                    span.dataset.annId = mark.id;
                    if (mark.note && mark.noteEnd && mark.end === b) span.classList.add('has-note-end');
                    span.appendChild(node);
                    node = span;
                }
                target.appendChild(node);
            }
        }
    }
    function sliceReaderInline(tokens, start, length) {
        const out = [];
        if (!Array.isArray(tokens) || length <= 0) return out;
        const end = start + length;
        let at = 0;
        for (const token of tokens) {
            if (!token || typeof token.x !== 'string') continue;
            const tokenStart = at;
            const tokenEnd = at + token.x.length;
            at = tokenEnd;
            const a = Math.max(start, tokenStart);
            const b = Math.min(end, tokenEnd);
            if (b > a) out.push({ ...token, x: token.x.slice(a - tokenStart, b - tokenStart) });
        }
        return out;
    }
    function blockParagraphs(block) {
        const parts = splitParagraphs(block.x);
        if (!parts.length) parts.push(block.x);
        if (!Array.isArray(block.inline) || !block.inline.length) return parts.map((text, index) => ({ text, inline: null, index }));
        const out = [];
        let cursor = 0;
        for (const text of parts) {
            const idx = block.x.indexOf(text, cursor);
            const index = out.length;
            if (idx < 0) { out.push({ text, inline: null, index }); continue; }
            out.push({ text, inline: sliceReaderInline(block.inline, idx, text.length), index });
            cursor = idx + text.length;
        }
        return out;
    }
    function isUserMidHidden(mid) {
        return Boolean(mid && state.book && Array.isArray(state.book.hiddenUserMids) && state.book.hiddenUserMids.includes(mid));
    }
    function buildHiddenUserPlaceholder(mid) {
        const box = document.createElement('div');
        box.className = 'user-hidden-placeholder';
        box.dataset.mid = mid;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'user-show-btn user-hidden-bar';
        btn.dataset.mid = mid;
        btn.dataset.line = state.settings.hiddenUserLine || 'solid';
        btn.setAttribute('aria-label', '展开隐藏的用户消息');
        const leftLine = document.createElement('span');
        leftLine.className = 'hidden-bar-line';
        leftLine.setAttribute('aria-hidden', 'true');
        const mark = document.createElement('span');
        mark.className = 'hidden-bar-mark';
        mark.setAttribute('aria-hidden', 'true');
        const customMark = String(state.settings.hiddenUserMark || '').trim();
        if (customMark) { mark.classList.add('has-text'); mark.textContent = customMark.slice(0, 12); }
        const rightLine = document.createElement('span');
        rightLine.className = 'hidden-bar-line';
        rightLine.setAttribute('aria-hidden', 'true');
        btn.append(leftLine, mark, rightLine);
        box.appendChild(btn);
        return box;
    }
    function sanitizeCustomHtml(html) {
        const doc = new DOMParser().parseFromString('<div id="custom-html-root">' + String(html ?? '') + '</div>', 'text/html');
        const root = doc.getElementById('custom-html-root');
        if (!root) return '';
        const allowed = new Set(['DIV', 'SPAN', 'P', 'BR', 'HR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'SMALL', 'SUB', 'SUP', 'DETAILS', 'SUMMARY', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'PRE', 'CODE', 'CENTER']);
        const drop = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION', 'AUDIO', 'VIDEO', 'SOURCE', 'CANVAS', 'SVG']);
        const cleanAttrs = el => {
            for (const attr of [...el.attributes]) {
                const name = attr.name.toLowerCase();
                if (name.startsWith('on')) { el.removeAttribute(attr.name); continue; }
                if (name === 'style') {
                    const v = attr.value;
                    if (/url\s*\(|expression\s*\(|javascript:|@import|position\s*:\s*fixed|-moz-binding|behavior\s*:/i.test(v)) el.removeAttribute('style');
                    continue;
                }
                if (!['title', 'colspan', 'rowspan', 'open', 'align', 'valign', 'width', 'height'].includes(name)) el.removeAttribute(attr.name);
            }
        };
        const walk = el => {
            for (const node of [...el.children]) {
                if (drop.has(node.tagName)) { node.remove(); continue; }
                if (!allowed.has(node.tagName)) {
                    const parent = node.parentNode;
                    const kids = [...node.childNodes];
                    for (const k of kids) parent.insertBefore(k, node);
                    node.remove();
                    for (const k of kids) if (k.nodeType === 1) walk(k);
                    continue;
                }
                cleanAttrs(node);
                walk(node);
            }
        };
        walk(root);
        return root.innerHTML;
    }
    function buildCustomHtmlBlock(html) {
        const wrap = document.createElement('div');
        wrap.className = 'custom-html-block';
        wrap.innerHTML = sanitizeCustomHtml(html);
        return wrap;
    }
    function buildCardBlock(card) {
        if (!card) return document.createDocumentFragment();
        const wrap = document.createElement('section');
        wrap.className = 'rp-card rp-card-' + card.type;
        const add = (parent, tag, cls, text) => {
            const el = document.createElement(tag);
            if (cls) el.className = cls;
            if (text !== undefined && text !== null) el.textContent = String(text);
            parent.appendChild(el);
            return el;
        };
        const avatar = (parent, char, color, small) => {
            const el = add(parent, 'span', 'rp-avatar' + (small ? ' rp-avatar-small' : ''), char || '·');
            if (/^#[0-9a-f]{3,8}$/i.test(String(color || ''))) el.style.backgroundColor = color;
            return el;
        };
        const head = add(wrap, 'div', 'rp-card-head');
        if (card.type === 'moments') {
            add(head, 'span', 'rp-card-title', '朋友圈');
            add(head, 'span', 'rp-more', '···');
            const post = add(wrap, 'div', 'rp-post');
            const row = add(post, 'div', 'rp-person');
            avatar(row, card.avatarChar, card.avatarColor);
            const who = add(row, 'div', 'rp-who');
            add(who, 'div', 'rp-name', card.author);
            add(who, 'div', 'rp-time', card.time);
            add(post, 'div', 'rp-content', card.content);
            if (card.likes) add(post, 'div', 'rp-likes', '♡ ' + card.likes);
            if (Array.isArray(card.comments) && card.comments.length) {
                const list = add(wrap, 'div', 'rp-comments');
                for (const c of card.comments) {
                    const line = add(list, 'div', 'rp-comment');
                    add(line, 'span', 'rp-comment-name', (c.name || '') + '：');
                    add(line, 'span', 'rp-comment-body', c.content || '');
                }
            }
            return wrap;
        }
        if (card.type === 'weibo') {
            add(head, 'span', 'rp-card-title', '🔥 微博热搜榜');
            add(head, 'span', 'rp-meta', '刚刚更新');
            const hotList = add(wrap, 'ol', 'rp-hot-list');
            (card.hot || []).forEach((text, i) => {
                const li = add(hotList, 'li', 'rp-hot-item');
                add(li, 'span', 'rp-hot-rank', String(i + 1));
                add(li, 'span', 'rp-hot-text', text);
                if (i < 2) add(li, 'span', 'rp-hot-tag', i === 0 ? '爆' : '热');
            });
            const main = card.main || {};
            const post = add(wrap, 'div', 'rp-post rp-weibo-post');
            const row = add(post, 'div', 'rp-person');
            avatar(row, main.avatarChar, main.avatarColor);
            const who = add(row, 'div', 'rp-who');
            add(who, 'div', 'rp-name', main.name);
            add(who, 'div', 'rp-time', main.time);
            add(post, 'div', 'rp-content', main.content);
            const stats = add(post, 'div', 'rp-stats');
            add(stats, 'span', '', '转发 ' + (main.reposts || '0'));
            add(stats, 'span', '', '评论 ' + (main.comments || '0'));
            add(stats, 'span', '', '点赞 ' + (main.likes || '0'));
            if (Array.isArray(card.comments) && card.comments.length) {
                add(wrap, 'div', 'rp-section-label', '热门评论');
                const list = add(wrap, 'div', 'rp-comments');
                for (const c of card.comments) {
                    const item = add(list, 'div', 'rp-comment-row');
                    avatar(item, c.avatarChar, c.avatarColor, true);
                    const body = add(item, 'div', 'rp-comment-main');
                    const line = add(body, 'div', 'rp-comment');
                    add(line, 'span', 'rp-comment-name', '@' + (c.name || ''));
                    add(line, 'span', 'rp-comment-body', '：' + (c.content || ''));
                    add(body, 'div', 'rp-comment-meta', `${c.time || ''} · 赞 ${c.likes || '0'}`);
                }
            }
            return wrap;
        }
        if (card.type === 'chat') {
            add(head, 'span', 'rp-card-title', card.contact || '微信');
            const log = add(wrap, 'div', 'rp-chat-log');
            for (const m of (card.messages || [])) {
                const row = add(log, 'div', 'rp-msg ' + (m.from === 'me' ? 'rp-msg-me' : 'rp-msg-them'));
                if (m.from !== 'me') add(row, 'span', 'rp-avatar rp-avatar-small rp-fixed-avatar', '◉');
                add(row, 'div', 'rp-bubble', m.text);
                if (m.from === 'me') add(row, 'span', 'rp-avatar rp-avatar-small rp-fixed-avatar rp-avatar-me', '◎');
            }
            return wrap;
        }
        if (card.type === 'groupchat') {
            add(head, 'span', 'rp-card-title', card.groupName || '微信群聊');
            add(head, 'span', 'rp-meta', `(${card.memberCount || ''})`);
            const log = add(wrap, 'div', 'rp-chat-log rp-group-log');
            for (const m of (card.messages || [])) {
                const row = add(log, 'div', 'rp-msg ' + (m.from === 'me' ? 'rp-msg-me' : 'rp-msg-them'));
                if (m.from !== 'me') {
                    avatar(row, m.avatarChar, m.avatarColor, true);
                    const body = add(row, 'div', 'rp-group-body');
                    add(body, 'div', 'rp-group-name', m.name || '');
                    add(body, 'div', 'rp-bubble', m.content);
                } else {
                    add(row, 'div', 'rp-bubble', m.content);
                    avatar(row, m.avatarChar, m.avatarColor, true);
                }
            }
            return wrap;
        }
        if (card.type === 'forum') {
            add(head, 'span', 'rp-card-title', '论坛');
            add(head, 'span', 'rp-meta', '今日热帖');
            const post = add(wrap, 'div', 'rp-post');
            const row = add(post, 'div', 'rp-person');
            avatar(row, card.avatarChar, card.avatarColor);
            const who = add(row, 'div', 'rp-who');
            add(who, 'div', 'rp-name', card.author);
            add(who, 'div', 'rp-time', card.time);
            add(post, 'div', 'rp-forum-title', card.title);
            add(post, 'div', 'rp-content', card.body);
            const stats = add(post, 'div', 'rp-stats');
            add(stats, 'span', '', '👍 ' + (card.likes || '0'));
            add(stats, 'span', '', '👎 ' + (card.dislikes || '0'));
            add(stats, 'span', '', '💬 ' + (card.repliesCount || '0'));
            if (Array.isArray(card.replies) && card.replies.length) {
                add(wrap, 'div', 'rp-section-label', '最新回复');
                const list = add(wrap, 'div', 'rp-comments');
                for (const r of card.replies) {
                    const item = add(list, 'div', 'rp-comment-row');
                    avatar(item, r.avatarChar, r.avatarColor, true);
                    const body = add(item, 'div', 'rp-comment-main');
                    const line = add(body, 'div', 'rp-reply-head');
                    add(line, 'span', 'rp-comment-name', r.name || '');
                    add(line, 'span', 'rp-floor', '#' + (r.floor || ''));
                    add(body, 'div', 'rp-comment-body', r.content || '');
                }
            }
            return wrap;
        }
        return document.createDocumentFragment();
    }
    function buildInlineVersionMark(mid, entry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'inline-version-mark';
        btn.dataset.mid = mid;
        const len = entry && entry.versions ? entry.versions.length : 0;
        const current = entry && Number.isInteger(entry.selected) ? entry.selected : 0;
        btn.setAttribute('aria-label', `切换版本，当前第 ${current + 1} / ${len} 版`);
        btn.title = `当前第 ${current + 1} / ${len} 版，点一下切换`;
        const tpl = String(state.settings.versionMark || '⁂');
        btn.textContent = tpl.replace(/\{current\}/g, String(current + 1)).replace(/\{total\}/g, String(len)) || '⁂';
        return btn;
    }
    function buildChapterFragment(ch, idx) {
        const frag = document.createDocumentFragment();
        const annotationIndex = buildAnnotationIndex();
        const chapterTitle = getChapterTitle(ch, idx);
        const rawChapterTitle = String(ch && ch.title || '').trim();
        const firstHeading = chapterHeadingTitle(ch);
        const autoChapterTitle = !rawChapterTitle || rawChapterTitle === '未命名' || rawChapterTitle === '序章' || /^第\s*\d+\s*章$/.test(rawChapterTitle) || (firstHeading && rawChapterTitle === firstHeading);
        let suppressedAutoHeading = false;
        const h2 = document.createElement('h2');
        h2.className = 'chapter-title';
        h2.textContent = chapterTitle;
        h2.dataset.chapterNo = String(getChapterDisplayNo(ch, idx));
        frag.appendChild(h2);

        const seenUserMids = new Set();
        const hiddenPlaceholders = new Set();
        const userMids = new Set();
        for (const b of ch.blocks) {
            if (!b || !b.mid || isBlockDeleted(b)) continue;
            if (b.user === true || b.t === 'u' || (state.book?.versions?.[b.mid]?.user === true)) userMids.add(b.mid);
        }
        const versionMarksShown = new Set();
        for (const b of ch.blocks) {
            // v1.2.3：已删除的正文块（软删除，原数据保留）不参与渲染、隐藏条/版本标记与用户消息提示
            if (!b || isBlockDeleted(b)) continue;
            const isUserBlock = Boolean(b.mid && userMids.has(b.mid));
            if (isUserBlock && state.settings.showUserMessages === false) continue;
            if (b.mid && isUserMidHidden(b.mid)) {
                if (!hiddenPlaceholders.has(b.mid)) {
                    hiddenPlaceholders.add(b.mid);
                    frag.appendChild(buildHiddenUserPlaceholder(b.mid));
                }
                continue;
            }
            if (b.mid && !versionMarksShown.has(b.mid)) {
                const entry = state.book && state.book.versions && state.book.versions[b.mid];
                if (entry && Array.isArray(entry.versions) && entry.versions.length > 1) {
                    versionMarksShown.add(b.mid);
                    frag.appendChild(buildInlineVersionMark(b.mid, entry));
                }
            }
            if (b.t === 'hr') {
                // v1.2.1：正文分割线默认不渲染（书里的 hr 数据保留，设置「显示正文分割线」打开后恢复显示）
                if (state.settings.showDividers !== true) continue;
                frag.appendChild(document.createElement('hr'));
                continue;
            }
            if (b.t === 'card') {
                const cardEl = buildCardBlock(b.card);
                if (typeof b.bid === 'string') cardEl.dataset.bid = b.bid;
                frag.appendChild(cardEl);
                continue;
            }
            if (b.t === 'html') {
                const htmlEl = buildCustomHtmlBlock(b.html);
                if (typeof b.bid === 'string') htmlEl.dataset.bid = b.bid;
                frag.appendChild(htmlEl);
                continue;
            }
            const eb = getEffectiveBlock(b);
            const bid = typeof b.bid === 'string' ? b.bid : '';
            const tagBlock = el => { if (bid) { el.dataset.editKey = `${bid}#0`; el.dataset.bid = bid; } return el; };
            if (b.t === 'u') {
                const box = document.createElement('div');
                box.className = 'me-block' + (state.settings.showUserName === false ? ' no-name' : '');
                // v1.2.5：名字与「隐藏」同处右上角的一行（名字在左、「隐藏」在右），不再绝对定位盖在正文上
                const head = document.createElement('div');
                head.className = 'me-head';
                const name = document.createElement('div');
                name.className = 'me-name';
                name.textContent = eb.name || '我';
                if (state.settings.showUserName === false) name.hidden = true;
                head.appendChild(name);
                if (b.mid && !seenUserMids.has(b.mid)) {
                    seenUserMids.add(b.mid);
                    const hideBtn = document.createElement('button');
                    hideBtn.type = 'button';
                    hideBtn.className = 'user-hide-btn';
                    hideBtn.dataset.mid = b.mid;
                    hideBtn.setAttribute('aria-label', '隐藏这条用户消息');
                    hideBtn.textContent = '隐藏';
                    head.appendChild(hideBtn);
                }
                box.appendChild(head);
                for (const part of blockParagraphs(eb)) {
                    const p = document.createElement('p');
                    if (bid) {
                        const key = `${bid}#${part.index}`;
                        p.dataset.annKey = key;
                        p.dataset.editKey = key;
                        p.dataset.bid = bid;
                    }
                    appendBlockText(p, part.text, part.inline, annotationsForPart(bid, part.index, part.text, annotationIndex));
                    box.appendChild(p);
                }
                frag.appendChild(box);
            } else if (b.t === 'h') {
                if (!suppressedAutoHeading && autoChapterTitle && String(eb.x || '').replace(/\s+/g, ' ').trim().slice(0, 80) === chapterTitle) { suppressedAutoHeading = true; continue; }
                const h = document.createElement('h3');
                tagBlock(h);
                if (bid) h.dataset.annKey = `${bid}#0`;
                appendBlockText(h, eb.x, eb.inline, annotationsForPart(bid, 0, eb.x, annotationIndex));
                frag.appendChild(h);
            } else if (b.t === 'q') {
                const quote = document.createElement('blockquote');
                for (const part of blockParagraphs(eb)) {
                    const p = document.createElement('p');
                    if (bid) {
                        const key = `${bid}#${part.index}`;
                        p.dataset.annKey = key;
                        p.dataset.editKey = key;
                        p.dataset.bid = bid;
                    }
                    appendBlockText(p, part.text, part.inline, annotationsForPart(bid, part.index, part.text, annotationIndex));
                    quote.appendChild(p);
                }
                frag.appendChild(quote);
            } else if (b.t === 'code') {
                const pre = document.createElement('pre');
                pre.textContent = eb.x;
                tagBlock(pre);
                frag.appendChild(pre);
            } else {
                const p = document.createElement('p');
                tagBlock(p);
                if (bid) p.dataset.annKey = `${bid}#0`;
                appendBlockText(p, eb.x, eb.inline, annotationsForPart(bid, 0, eb.x, annotationIndex));
                frag.appendChild(p);
            }
        }
        return frag;
    }

    /* ── 分页 / 翻页共用的工具 ── */
