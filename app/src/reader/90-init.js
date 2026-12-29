    function hideSplash() {
        if (splashDismissed) return;
        splashDismissed = true;
        const splash = $('splashScreen');
        if (!splash) return;
        splash.classList.add('is-hiding');
        setTimeout(() => splash.remove(), 500);
    }
    async function seedIfNeeded() {
        try {
            if (kvGet(LS_SEEDED) === '1') return;
            const count = state.shelf.length;
            if (count === 0 && window.__SRBOOK_SEED_BOOK__) {
                try {
                    const book = normalizeBook(window.__SRBOOK_SEED_BOOK__, '把聊天读成书');
                    await importBook(book);
                } catch (e) { console.warn('seed failed', e); }
            }
            await kvSet(LS_SEEDED, '1', '初始化标记');
        } catch (e) { /* ignore */ }
    }
    /**
     * v1.2.10：示例书《把聊天读成书》本身也是说明手册，指南更新后需要替换旧内容。
     * 仅更新由应用 seed 出来、未被用户改过的旧版示例书（标题、划线/备注、正文修改、删除/隐藏等任一改动都保留旧书不动）；
     * 读过的进度、书签按同一 book id 继续保留；分到书架分组的话也保留分组。
     */
    async function refreshSeedGuideIfNeeded() {
        try {
            const guide = window.__SRBOOK_SEED_BOOK__;
            const targetVersion = Number(guide && guide.source && guide.source.guideVersion) || 0;
            if (targetVersion < 2) return false;
            const fresh = normalizeBook(guide, '把聊天读成书');
            const old = await bookGet(fresh.id);
            if (!old || !old.source || old.source.kind !== 'sample') return false;
            const oldVersion = Number(old.source.guideVersion) || 1;
            if (oldVersion >= targetVersion) return false;
            if ((Array.isArray(old.annotations) && old.annotations.length)
                || (old.blockEdits && Object.keys(old.blockEdits).length)
                || (Array.isArray(old.deletedBlockBids) && old.deletedBlockBids.length)
                || (Array.isArray(old.hiddenUserMids) && old.hiddenUserMids.length)
                || old.titleCustom === true) return false;
            if (old.groupId) fresh.groupId = old.groupId;
            await saveBook(fresh, { keepAddedAt: true });
            return true;
        } catch (e) { console.warn('更新示例书失败', e); return false; }
    }

    async function init() {
        bindSettings();
        bindBackup();
        bindImportFlow();
        bindShelf();
        bindReader();
        bindToc();
        bindVersions();
        bindReaderTools();
        startCornerStatus();
        setNativeSelectionMenuSuppressed(false);
        try {
            state.db = await openDB();
        } catch (e) {
            console.error(e);
            toast('本地存储不可用，无法保存书架', 4000);
            hideSplash();
            return;
        }
        // v1.2：先读 IndexedDB kv（并自动搬运旧 localStorage 的 srbook:reader:* 键），再加载设置/规则/分组
        try {
            await kvLoadAndMigrate();
        } catch (e) {
            console.error('读取本地键值数据失败', e);
            toast('读取本地数据失败，将使用默认设置', 3600);
            if (!(state.kv instanceof Map)) state.kv = new Map();
        }
        loadSettings();
        loadProfileSettings();
        loadShelfSort();
        loadGroups();
        loadCustomRenderRules();
        loadRenderRuleCollapsed();
        loadChapterTitleRegex();
        updateProfileUI();
        applySettings();
        await loadCustomAssets();
        await loadProfileAvatar();
        await refreshShelf();
        await seedIfNeeded();
        await refreshSeedGuideIfNeeded();
        await refreshShelf();
        try {
            const restoredMsg = sessionStorage.getItem('srbook:restoreToast');
            if (restoredMsg) { sessionStorage.removeItem('srbook:restoreToast'); toast(restoredMsg, 3400); }
        } catch (e) { /* ignore */ }
        setTimeout(hideSplash, 450);
    }

    // Android 返回键：返回 '1' 表示页面自己处理了
    window.__readerBack = function () {
        if (!$('tocItemMenu').hidden) { closeTocItemMenu(); return '1'; }
        if (!$('importSheet').hidden) { closeImportSheet(); return '1'; }
        if (!$('importReportSheet').hidden) { hideImportReport(); return '1'; }
        if (!$('backupSheet').hidden) { closeBackupSheet(); return '1'; }
        if (!$('filterSheet').hidden) { closeFilterSheet(); return '1'; }
        if (!$('profileSheet').hidden) { closeProfileSheet(); return '1'; }
        if (!$('renderRuleEditSheet').hidden) { closeRenderRuleEditor(); return '1'; }
        if (!$('renderRulesSheet').hidden) { closeRenderRulesSheet(); return '1'; }
        if (!$('chapterTitleRuleSheet').hidden) { closeChapterTitleRuleSheet(); return '1'; }
        if (!$('sortSheet').hidden) { closeSortSheet(); return '1'; }
        if (!$('groupSheet').hidden) { closeGroupSheet(); return '1'; }
        if (!$('shelfMenu').hidden) { closeShelfMenu(); return '1'; }
        if (!$('shelfSearchPanel').hidden) { closeShelfSearch(); return '1'; }
        if (!$('renameSheet').hidden) { closeRenameSheet(); return '1'; }
        if (!$('annotationSheet').hidden) { closeAnnotationSheet(); return '1'; }
        if (!$('editSheet').hidden) { closeEditSheet(); return '1'; }
        if (!$('editPageSheet').hidden) { closeEditPageSheet(); return '1'; }
        if (!$('searchSheet').hidden) { closeSearch(); return '1'; }
        if (state.searchNav) { hideSearchNav(); return '1'; }
        if (!$('chapterRenameSheet').hidden) { closeChapterRenameSheet(); return '1'; }
        if (!$('chapterDeleteSheet').hidden) { closeChapterDeleteSheet(); return '1'; }
        if (!$('meStyleSheet').hidden) { closeMeStyleSheet(); return '1'; }
        if (!$('readerMenu').hidden) { closeReaderMenu(); return '1'; }
        if (!$('versionsSheet').hidden) { closeVersions(); return '1'; }
        if (!$('markStyleSheet').hidden) { closeMarkStyleSheet(); return '1'; }
        if (!$('settingsSheet').hidden) { closeSettings(); return '1'; }
        if (!$('tocDrawer').hidden) {
            if (state.mergeMode) { setMergeMode(false); return '1'; }
            closeToc();
            return '1';
        }
        if (!$('readerView').hidden) {
            if (state.chromeVisible) { setChromeVisible(false); return '1'; }
            closeReader();
            return '1';
        }
        if (state.manageMode) { state.manageMode = false; state.manageSelected.clear(); closeShelfMenus(); renderShelf(); return '1'; }
        return '0';
    };

    // 测试钩子（不影响正常使用）
    window.__srbookReader = {
        state, normalizeBook, importBook, refreshShelf, openBook, closeReader,
        goChapter, turnPage, layoutPaged, renderChapter, buildChapterFragment, buildChapterFlow, getAdjacentTarget, switchMessageVersion, openVersions, closeVersions, renderVersionsSheet, getChapterTitle,
        fillSlideNeighbors, clearSlideNeighbors, scheduleSlideNeighbors, slideNeighborReady,
        getSlideState: () => ({ origin: slideOrigin, window: slideWindow ? { chapter: slideWindow.chapter, width: slideWindow.width, next: slideWindow.next ? { pages: slideWindow.next.pages, chapter: slideWindow.next.chapter } : null, prev: slideWindow.prev ? { pages: slideWindow.prev.pages, chapter: slideWindow.prev.chapter } : null } : null }),
        setUserMessageHidden, openToc, closeToc,
        setMergeMode, mergeSelectedChapters, currentReadingRatio,
        setChromeVisible, toggleChrome, updateCornerInfo, refreshBattery, updateProgressUI,
        getTapZone, handleReaderTap, performTapAction, performSwipeAction,
        setTocTab,
        toggleBookmarkAtCurrent, updateBookmarkUI,
        openReaderMenu, closeReaderMenu, underlineSelection, noteSelection, editSelectionBlock,
        openAnnotationPreview, openAnnotationEditor, saveAnnotationSheet, deleteCurrentAnnotation, closeAnnotationSheet, cancelAnnotationEdit,
        openEditSheet, saveEditSheet, restoreEditOriginal, requestDeleteEditBlock, deleteEditBlock, openEditPageSheet, closeEditPageSheet,
        openSearch, closeSearch, searchBook, jumpToSearchResult, jumpToAnnotation, stepSearchNav, hideSearchNav, renderSearchResults,
        getResolvedAnnotations, visibleEditableBlocks, refreshSelectionToolbar,
        openRenameSheet, saveRenameSheet, closeRenameSheet, installBookCover, clearBookCover, syncShelfCovers,
        openChapterRenameSheet, saveChapterRenameSheet, closeChapterRenameSheet,
        openChapterDeleteSheet, confirmDeleteChapter, closeChapterDeleteSheet,
        openGroupSheet, openGroupSheetFor, closeGroupSheet, assignSelectedToGroup, saveGroupNameAction, deleteGroup,
        openRenderRulesSheet, closeRenderRulesSheet, importRenderRulesFile, clearCustomRenderRules, getCustomRenderRules,
        openRenderRuleEditor, closeRenderRuleEditor, saveRenderRuleEditor, deleteRenderRule,
        openFilterSheet, closeFilterSheet, saveFilterSheet, getStatusFilterPatterns,
        loadStatusFilterRules, renderFilterRulesList, openChapterTitleRuleSheet, closeChapterTitleRuleSheet, saveChapterTitleRuleSheet, getChapterTitle, parseChapterTitleRegex,
        loadCustomRenderRules, loadChapterTitleRegex,
        runRenderRuleTest,
        openMarkStyleSheet, closeMarkStyleSheet, saveMarkStyleSheet, resetMarkStyleSheet,
        openMeStyleSheet, closeMeStyleSheet, saveMeStyleSheet, resetMeStyleSheet,
        installCustomFont, installCustomBackground, removeCustomFont, removeCustomBackground, syncGestureControls,
        buildBackupObject, summarizeBackupObject, backupSummaryText, restoreBackupPayload, exportAllBackup, openBackupSheet, closeBackupSheet,
        getStorageUsage, importFilesWithProgress, importResultSummaryText, importSingleBookExport, exportSingleBook, buildBookTxtSnapshot, exportSingleBookText,
        buildNotesMarkdown, exportCurrentBookNotes, saveTextFile, isNativeSaveAvailable,
        preserveReadingDataOnReimport, keptReadingSummary, applyVersionSelectionToChapters, handleVolumeKey, syncNativeReadingFlags,
        saveBook, bookGet, metaGet, assetPut, assetGet, assetDelete,
        kvGet, kvSet, kvRemove, kvFlush, kvGetPersisted, kvEntriesSnapshot, kvSizeChars, migrateLegacyLocalStorage, kvLoadAndMigrate,
        saveSettings, loadSettings, saveProfileSettings, loadProfileSettings, loadGroups, loadShelfSort, loadProgress, loadBookmarks, loadRenderRuleCollapsed,
        saveGroups, saveBookmarks, saveProgressNow,
        hideImportOverlay, hideImportReport, setImportOverlay, hideSearchSheet, getSearchMatches: () => searchMatches.slice(),
        isBlockDeleted, pruneSearchNavAfterDelete,
        getEnabledCustomRenderRules, renderRuleStamp, applyRenderRulesToBook,
        refreshSeedGuideIfNeeded,
    };

    setTimeout(hideSplash, 2200);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})();
