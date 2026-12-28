    // ── 检查更新 ────────────────────────────────────────────────
    const UPDATE_API_LATEST = 'https://api.github.com/repos/lliysp/chisu/releases/latest';
    const UPDATE_PAGE_LATEST = 'https://github.com/lliysp/chisu/releases/latest';
    let updateCheckBusy = false;

    function updateVersionParts(value) {
        const match = /^v?(\d+(?:\.\d+){0,3})/i.exec(String(value || '').trim());
        return match ? match[1].split('.').map(Number) : null;
    }

    function compareUpdateVersions(a, b) {
        const left = updateVersionParts(a);
        const right = updateVersionParts(b);
        if (!left || !right) return 0;
        for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
            const diff = (left[i] || 0) - (right[i] || 0);
            if (diff) return diff;
        }
        return 0;
    }

    function openUpdateRelease(url) {
        const target = /^https:\/\/github\.com\/lliysp\/chisu\/releases(?:\/|$)/.test(String(url || ''))
            ? String(url)
            : UPDATE_PAGE_LATEST;
        if (window.SrBookNative && typeof window.SrBookNative.openUrl === 'function') {
            window.SrBookNative.openUrl(target);
        } else {
            window.open(target, '_blank', 'noopener');
        }
    }

    function setUpdating(busy) {
        updateCheckBusy = busy;
        for (const id of ['profileUpdateBtn', 'shelfMenuUpdateBtn']) {
            const btn = $(id);
            if (!btn) continue;
            btn.disabled = busy;
            btn.setAttribute('aria-busy', busy ? 'true' : 'false');
        }
    }

    async function checkForUpdates() {
        if (updateCheckBusy) return;
        const current = String(APP_VERSION || '').trim().replace(/^v/i, '');
        if (!updateVersionParts(current)) {
            toast('当前版本未知，暂时不能检查更新', 2600);
            return;
        }
        setUpdating(true);
        toast('正在检查更新…', 1500);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
            const response = await fetch(UPDATE_API_LATEST, {
                headers: { Accept: 'application/vnd.github+json' },
                cache: 'no-store',
                signal: controller.signal,
            });
            if (!response.ok) throw new Error('GitHub API ' + response.status);
            const release = await response.json();
            const tag = String(release.tag_name || release.name || '').trim();
            if (!updateVersionParts(tag)) throw new Error('无法识别最新版本号');
            if (compareUpdateVersions(tag, current) > 0) {
                toast(`发现新版本 ${tag}，正在打开发布页…`, 2800);
                openUpdateRelease(release.html_url || UPDATE_PAGE_LATEST);
            } else {
                toast(`已是最新版本 v${current}`, 2200);
            }
        } catch (err) {
            console.warn('检查更新失败', err);
            toast(err && err.name === 'AbortError' ? '检查更新超时，请稍后再试' : '检查更新失败，请检查网络后再试', 3200);
        } finally {
            clearTimeout(timer);
            setUpdating(false);
        }
    }

    function initUpdateCheck() {
        const version = String(APP_VERSION || '').trim().replace(/^v/i, '');
        const meta = $('profileUpdateVersion');
        if (meta && version) meta.textContent = 'v' + version;
        $('profileUpdateBtn')?.addEventListener('click', () => { void checkForUpdates(); });
        $('shelfMenuUpdateBtn')?.addEventListener('click', () => {
            closeShelfMenu();
            void checkForUpdates();
        });
    }

    initUpdateCheck();
