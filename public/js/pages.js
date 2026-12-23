/**
 * SelfNote Pages Modülü (Sayfalar & Çerçeveler)
 * - Kullanıcı birden fazla "Sayfa" oluşturabilir.
 * - Her sayfa bir SERBEST TUVVALDIR: çerçeveler (bloklar) Windows masaüstü
 *   ikonları gibi istenilen yere SÜRÜKLE-BIRAK ile yerleştirilir (pos_x / pos_y).
 *   • Not çerçevesi: otomatik kaydeden serbest metin alanı.
 *   • Görev Listesi çerçevesi: sıralı mini görev listesi (tik atınca tamamlanma saati kaydedilir!).
 * - "⤢ Otomatik Diz" butonu çerçeveleri grid düzenine toparlarken,
 *   kullanıcının sürüklediği konumlar kaydedilir ve sayfa yenilendiğinde korunur.
 * - Yazı biçimi: her mini görev için "Aa" paleti (boyut / kalın / italik),
 *   ayrıca sayfadaki TÜM görevlere tek tıkla biçim veren "Tüm Görevlerin Biçimi" aracı.
 */
const Pages = (() => {
  const ACTIVE_PAGE_KEY = 'selfnote_active_page';
  const TAG_MODE_KEY = 'selfnote_tag_mode';
  const TAG_COMPLETED_KEY = 'selfnote_tag_include_completed';
  const SIDEBAR_MODE_KEY = 'selfnote_sidebar_mode';
  const SHARED_FRAME_SIZES_KEY = 'selfnote_shared_frame_sizes_v1';

  // Varsayılan grid yerleşimi (dinamik: ekran genişliğine göre hesaplanır)
  const GRID = { cols: 3, frameW: 460, colW: 472, rowH: 360, gap: 12, margin: 10 };

  const savedSidebarMode = localStorage.getItem(SIDEBAR_MODE_KEY);
  const state = {
    pages: [],
    sharedCount: 0,
    activeId: null,
    activePage: null,
    blocks: [],
    categories: [],
    tags: [],
    selectedTags: [],
    tagMode: localStorage.getItem(TAG_MODE_KEY) === 'OR' ? 'OR' : 'AND',
    tagIncludeCompleted: localStorage.getItem(TAG_COMPLETED_KEY) === '1',
    sidebarMode: ['pinned', 'auto', 'closed'].includes(savedSidebarMode) ? savedSidebarMode : 'pinned',
    sidebarOverlayOpen: false,
    pageSearch: '',
    frameSearch: {}
  };

  let els = null;
  const saveTimers = {};

  // ==========================================
  // Helpers
  // ==========================================
  const pendingSaves = {};
  function debounce(key, fn, ms = 700) {
    clearTimeout(saveTimers[key]);
    pendingSaves[key] = fn;
    saveTimers[key] = setTimeout(() => { delete pendingSaves[key]; fn(); }, ms);
  }

  function setSaveHint(frame, text) {
    const hint = frame.querySelector('.save-hint');
    if (!hint) return;
    hint.textContent = text;
    hint.classList.toggle('visible', !!text);
    if (text) {
      clearTimeout(saveTimers[`hint_${frame.dataset.id}`]);
      saveTimers[`hint_${frame.dataset.id}`] = setTimeout(() => {
        hint.classList.remove('visible');
      }, 1600);
    }
  }

  // Açık olan tüm paletleri kapatır (except hariç)
  function closeAllPalettes(except = null) {
    els.blocksList.querySelectorAll('.color-palette, .mini-format-palette, .mini-tag-palette, .block-format-palette, .columns-palette').forEach(p => {
      if (p !== except) p.classList.add('hidden');
    });
    if (els.formatAllPalette && els.formatAllPalette !== except) els.formatAllPalette.classList.add('hidden');
  }

  function defaultPos(index) {
    const col = index % GRID.cols;
    const row = Math.floor(index / GRID.cols);
    return {
      x: GRID.margin + col * GRID.colW,
      y: GRID.margin + row * GRID.rowH
    };
  }

  // Ekran genişliğine göre optimum çerçeve boyutu / sütun sayısını hesapla
  function computeGrid() {
    const canvasW = els.blocksList.clientWidth || 1000;
    const usable = canvasW - GRID.margin * 2;

    let cols = 3;
    let frameW = 380;
    do {
      frameW = Math.floor((usable - GRID.gap * (cols - 1)) / cols);
      if (frameW >= 360 || cols === 1) break; // çerçeve daralmaya devam edemesin
      cols--;
    } while (cols > 1);

    GRID.cols = cols;
    GRID.frameW = Math.max(280, Math.min(frameW, 780));
    GRID.colW = GRID.frameW + GRID.gap;
  }

  // Tuvalin, görünen ekranı da doldurup içeriğe göre dikey + yatay büyümesini sağla
  function updateCanvasHeight() {
    const canvasTop = els.blocksList.getBoundingClientRect().top;
    const viewportMin = canvasTop > 0 ? window.innerHeight - canvasTop - 30 : 420;
    let maxBottom = viewportMin;
    let maxRight = 0;

    els.blocksList.querySelectorAll('.block-frame').forEach(f => {
      const bottom = f.offsetTop + f.offsetHeight + 40;
      const right = f.offsetLeft + f.offsetWidth + 48;
      if (bottom > maxBottom) maxBottom = bottom;
      if (right > maxRight) maxRight = right;
    });
    els.blocksList.style.minHeight = Math.max(360, maxBottom) + 'px';

    // Sağa taşan çerçeveler için yatay kaydırma alanını (scrollWidth) garantiye al
    let spacer = els.blocksList.querySelector('.canvas-bounds-spacer');
    if (maxRight > 0) {
      if (!spacer) {
        spacer = document.createElement('div');
        spacer.className = 'canvas-bounds-spacer';
        els.blocksList.appendChild(spacer);
      }
      spacer.style.left = `${maxRight}px`;
      spacer.style.top = `${maxBottom - 1}px`;
    } else if (spacer) {
      spacer.remove();
    }
  }

  // ==========================================
  // Init (uygulama doğrudan Sayfalar görünümüyle açılır)
  // ==========================================
  function init() {
    els = {
      pagesView: document.getElementById('pages-view'),
      sidebar: document.getElementById('pages-sidebar'),
      sidebarToggleBtn: document.getElementById('sidebar-toggle-btn'),
      sidebarCloseBtn: document.getElementById('sidebar-close-btn'),
      sidebarEdgeTrigger: document.getElementById('sidebar-edge-trigger'),
      sidebarBackdrop: document.getElementById('sidebar-backdrop'),
      sidebarPageControls: document.getElementById('sidebar-page-controls'),
      sidebarModeRadios: document.getElementById('sidebar-mode-radios'),
      headerActivePage: document.getElementById('header-active-page'),
      exportExcelBtn: document.getElementById('export-excel-btn'),
      pageSearchInput: document.getElementById('page-search-input'),
      pageSearchCount: document.getElementById('page-search-count'),
      pageSearchClear: document.getElementById('page-search-clear'),
      pageTabs: document.getElementById('page-tabs'),
      pageEditor: document.getElementById('page-editor'),
      pagesEmpty: document.getElementById('pages-empty-state'),
      pageTitleInput: document.getElementById('page-title-input'),
      autoArrangeBtn: document.getElementById('auto-arrange-btn'),
      headerArrangeBtn: document.getElementById('header-arrange-btn'),
      formatAllWrap: document.getElementById('format-all-wrap'),
      formatAllBtn: document.getElementById('format-all-btn'),
      formatAllPalette: document.getElementById('format-all-palette'),
      pageDeleteBtn: document.getElementById('page-delete-btn'),
      tagFilterBar: document.getElementById('tag-filter-bar'),
      tagBarList: document.getElementById('tag-bar-list'),
      tagModeToggle: document.getElementById('tag-mode-toggle'),
      tagIncludeCompletedBtn: document.getElementById('tag-include-completed-btn'),
      tagFilterSummary: document.getElementById('tag-filter-summary'),
      tagSplitBtn: document.getElementById('tag-split-btn'),
      tagFilterClear: document.getElementById('tag-filter-clear'),
      tagEditModal: document.getElementById('tag-edit-modal'),
      tagEditForm: document.getElementById('tag-edit-form'),
      editTagId: document.getElementById('edit-tag-id'),
      editTagName: document.getElementById('edit-tag-name'),
      editTagColors: document.getElementById('edit-tag-colors'),
      editTagImpact: document.getElementById('edit-tag-impact'),
      closeTagEditModal: document.getElementById('close-tag-edit-modal'),
      cancelTagEditModal: document.getElementById('cancel-tag-edit-modal'),
      deleteTagBtn: document.getElementById('delete-tag-btn'),
      taskNotesModal: document.getElementById('task-notes-modal'),
      closeTaskNotesModal: document.getElementById('close-task-notes-modal'),
      taskNotesTaskTitle: document.getElementById('task-notes-task-title'),
      taskNotesCountBadge: document.getElementById('task-notes-count-badge'),
      taskNotesForm: document.getElementById('task-notes-form'),
      taskNoteInput: document.getElementById('task-note-input'),
      taskNoteAddBtn: document.getElementById('task-note-add-btn'),
      taskNotesList: document.getElementById('task-notes-list'),
      blocksList: document.getElementById('blocks-list'),
      headerAddFrames: document.getElementById('header-add-frames'),
      addNoteFrameBtn: document.getElementById('add-note-frame-btn'),
      addListFrameBtn: document.getElementById('add-list-frame-btn'),
      blockShareModal: document.getElementById('block-share-modal'),
      closeBlockShareModal: document.getElementById('close-block-share-modal'),
      doneBlockShareModal: document.getElementById('done-block-share-modal'),
      blockShareFrameName: document.getElementById('block-share-frame-name'),
      blockShareFilter: document.getElementById('block-share-filter'),
      blockShareForm: document.getElementById('block-share-form'),
      blockShareCandidates: document.getElementById('block-share-candidates'),
      blockSharePermission: document.getElementById('block-share-permission'),
      blockShareSubmit: document.getElementById('block-share-submit'),
      blockShareList: document.getElementById('block-share-list'),
      blockHistoryModal: document.getElementById('block-history-modal'),
      closeBlockHistoryModal: document.getElementById('close-block-history-modal'),
      doneBlockHistoryModal: document.getElementById('done-block-history-modal'),
      refreshBlockHistoryBtn: document.getElementById('refresh-block-history-btn'),
      blockHistoryCount: document.getElementById('block-history-count'),
      blockHistoryFrameName: document.getElementById('block-history-frame-name'),
      blockHistoryActorFilter: document.getElementById('block-history-actor-filter'),
      blockHistoryList: document.getElementById('block-history-list')
    };

    setupSidebar();
    setupSearch();
    setupEditorEvents();
    setupTaskNotesModal();
    setupShareModal();
    setupHistoryModal();
    setupTagFilterBar();
    setupTagBarDragAndDrop();
    setupDragAndDrop();
    setupTaskDragAndDrop();
    setupResize();
    setupFormatAll();

    // Pencere boyutu değişince optimum grid'i yeniden hesapla
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.blocks.length === 0) return;
        computeGrid();
        const visibleBlocks = state.blocks.filter(isBlockVisible);
        els.blocksList.querySelectorAll('.block-frame').forEach(f => {
          const block = state.blocks.find(b => b.id == f.dataset.id);
          if (block && block.is_shared) {
            const localSize = getSharedLocalSize(block.id);
            if (!localSize || !localSize.width) {
              f.style.width = `${GRID.frameW}px`;
            }
            const visIdx = visibleBlocks.indexOf(block);
            if (visIdx >= 0) {
              const def = defaultPos(visIdx);
              f.style.left = `${def.x}px`;
              f.style.top = `${def.y}px`;
            }
            return;
          }
          // Kullanıcının kayıtlı genişliği varsa koru; yoksa dinamik grid genişliği uygula
          if (!block || !block.width) {
            f.style.width = `${GRID.frameW}px`;
          }
          // Kaydedilmiş konumu olmayan (hâlâ varsayılan gridde duran)ları yeni düzene taşı
          if (block && (block.pos_x === null || block.pos_x === undefined || block.pos_y === null || block.pos_y === undefined)) {
            const def = defaultPos(state.blocks.indexOf(block));
            f.style.left = `${def.x}px`;
            f.style.top = `${def.y}px`;
          }
        });
        updateCanvasHeight();
      }, 200);
    });

    window.addEventListener('auth:success', (e) => start(e && e.detail ? e.detail : {}));
    window.addEventListener('auth:logout', reset);
    window.addEventListener('auth:expired', reset);
    window.addEventListener('density:change', () => {
      if (!els || !els.blocksList) return;
      autoGrowTaskInputsBatch(els.blocksList.querySelectorAll('textarea.mini-task-input'));
      updateCanvasHeight();
    });

    // Yeni kategori / etiketler app.js tarafından yüklendiğinde tekrar istek atmadan senkronize et
    window.addEventListener('categories:updated', (e) => {
      if (e.detail && Array.isArray(e.detail.categories)) {
        state.categories = e.detail.categories;
      }
      populateFrameCategorySelects();
    });
    window.addEventListener('tags:updated', (e) => {
      if (e.detail && Array.isArray(e.detail.tags)) {
        state.tags = e.detail.tags;
        if (state.activeId && els && els.tagBarList) renderTagFilterBar();
      }
    });
    // Detaylı görev penceresinde görev oluşturulunca aktif sayfayı yeniden yükle
    window.addEventListener('pages:refresh', async () => {
      await loadUserTags();
      if (state.activeId) selectPage(state.activeId);
    });

    // Yedek içe aktarıldıktan sonra tüm sayfaları ve etiketleri baştan yükle
    window.addEventListener('pages:reload-all', async (e) => {
      state.selectedTags = [];
      state.pageSearch = '';
      state.frameSearch = {};
      if (els.pageSearchInput) els.pageSearchInput.value = '';
      await Promise.all([loadFrameCategories(), loadUserTags(), loadPages()]);
      const targetId = e.detail && e.detail.selectPageId;
      if (targetId && state.pages.some(p => String(p.id) === String(targetId))) {
        await selectPage(targetId);
      } else {
        restoreActivePage();
      }
    });
  }

  async function start(options = {}) {
    try {
      const savedId = localStorage.getItem(ACTIVE_PAGE_KEY);
      const isSavedShared = savedId === 'shared';
      const tasks = [
        loadPages(),
        isSavedShared
          ? API.getSharedBlocks().catch(() => null)
          : (savedId ? API.getPage(savedId).catch(() => null) : Promise.resolve(null))
      ];
      if (!options.sharedInit) {
        if (!state.categories.length) tasks.push(loadFrameCategories());
        if (!state.tags.length) tasks.push(loadUserTags());
      }

      const [, prefetched] = await Promise.all(tasks);

      if (isSavedShared && prefetched && prefetched.success) {
        applySharedBlocksPayload(prefetched.blocks || []);
        return;
      }

      if (state.pages.length === 0) {
        if (state.sharedCount > 0) {
          await selectSharedView();
        } else {
          showPagesEmpty();
        }
        return;
      }

      const targetPage = state.pages.find(p => p.id == savedId) || state.pages[0];
      if (prefetched && prefetched.page && String(prefetched.page.id) === String(targetPage.id)) {
        state.activeId = prefetched.page.id;
        state.activePage = prefetched.page;
        state.blocks = prefetched.blocks || [];
        localStorage.setItem(ACTIVE_PAGE_KEY, String(prefetched.page.id));
        renderTabs();
        renderPage();
      } else {
        await selectPage(targetPage.id);
      }
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  function reset() {
    state.pages = [];
    state.activeId = null;
    state.activePage = null;
    state.blocks = [];
    state.tags = [];
    state.selectedTags = [];
    state.pageSearch = '';
    state.frameSearch = {};
    if (els.pageSearchInput) els.pageSearchInput.value = '';
    if (els.pageSearchCount) els.pageSearchCount.classList.add('hidden');
    if (els.pageSearchClear) els.pageSearchClear.classList.add('hidden');
    els.pageTabs.innerHTML = '';
    els.blocksList.innerHTML = '';
    if (els.tagBarList) els.tagBarList.innerHTML = '';
    if (els.sidebarPageControls) els.sidebarPageControls.classList.add('hidden');
    if (els.headerActivePage) {
      els.headerActivePage.textContent = '';
      els.headerActivePage.classList.add('hidden');
    }
    if (els.headerAddFrames) els.headerAddFrames.classList.add('hidden');
    if (els.headerArrangeBtn) els.headerArrangeBtn.classList.add('hidden');
    if (els.exportExcelBtn) els.exportExcelBtn.classList.add('hidden');
    closeSidebarOverlay();
    els.pageEditor.classList.add('hidden');
    els.pagesEmpty.classList.add('hidden');
  }

  // ==========================================
  // Sol Menü (Collapsible Sidebar & Radio Modları)
  // ==========================================
  let sidebarHoverTimer = null;

  function isMobileViewport() {
    return window.innerWidth <= 768;
  }

  function refreshCanvasAfterSidebarChange() {
    setTimeout(() => {
      if (!els || !els.blocksList) return;
      computeGrid();
      updateCanvasHeight();
    }, 260);
  }

  function syncSidebarUI() {
    if (!els || !els.pagesView) return;
    const mode = state.sidebarMode;
    els.pagesView.dataset.sidebarMode = mode;
    els.pagesView.classList.toggle('sidebar-overlay-open', state.sidebarOverlayOpen);

    // Radyo butonlarını eşitle
    if (els.sidebarModeRadios) {
      els.sidebarModeRadios.querySelectorAll('input[name="sidebarMode"]').forEach(r => {
        r.checked = r.value === mode;
        const label = r.closest('.sidebar-radio-option');
        if (label) label.classList.toggle('checked', r.checked);
      });
    }

    // Backdrop yalnızca overlay açıkken (closed modunda veya mobilde) aktif olsun
    if (els.sidebarBackdrop) {
      const showBackdrop = state.sidebarOverlayOpen && (mode === 'closed' || isMobileViewport());
      els.sidebarBackdrop.classList.toggle('hidden', !showBackdrop);
    }

    // Header ☰ butonunun aktif görünümü
    if (els.sidebarToggleBtn) {
      const visuallyOpen = (mode === 'pinned' && !isMobileViewport()) || state.sidebarOverlayOpen;
      els.sidebarToggleBtn.classList.toggle('active', visuallyOpen);
      els.sidebarToggleBtn.title = visuallyOpen ? L('Sol menüyü kapat', "Close left menu") : L('Sol menüyü aç', "Open left menu");
    }
  }

  function openSidebarOverlay() {
    clearTimeout(sidebarHoverTimer);
    if (state.sidebarMode === 'pinned' && !isMobileViewport()) return;
    state.sidebarOverlayOpen = true;
    syncSidebarUI();
  }

  function closeSidebarOverlay() {
    clearTimeout(sidebarHoverTimer);
    if (!state.sidebarOverlayOpen) return;
    state.sidebarOverlayOpen = false;
    syncSidebarUI();
  }

  function setSidebarMode(mode, options = {}) {
    if (!['pinned', 'auto', 'closed'].includes(mode)) return;
    const prevMode = state.sidebarMode;
    state.sidebarMode = mode;
    localStorage.setItem(SIDEBAR_MODE_KEY, mode);

    if (mode === 'pinned') {
      state.sidebarOverlayOpen = false;
    } else if (mode === 'closed') {
      state.sidebarOverlayOpen = false;
      if (options.fromUser && prevMode !== 'closed') {
        UI.showToast(L('Sol menü kapatıldı — ☰ butonuyla dilediğin zaman açabilirsin.', "Left menu closed. Open it any time with ☰."), 'info');
      }
    } else if (mode === 'auto') {
      // Kullanıcı radyo butonunu tıklarken menü hemen yüzüne kapanmasın; fare çıkınca kapansın
      state.sidebarOverlayOpen = !!options.keepOpenUntilLeave;
    }

    syncSidebarUI();
    refreshCanvasAfterSidebarChange();
  }

  function setupSidebar() {
    syncSidebarUI();

    if (els.sidebarToggleBtn) {
      els.sidebarToggleBtn.addEventListener('click', () => {
        if (state.sidebarMode === 'pinned' && !isMobileViewport()) {
          setSidebarMode('closed', { fromUser: true });
        } else if (state.sidebarOverlayOpen) {
          closeSidebarOverlay();
        } else {
          openSidebarOverlay();
        }
      });
    }

    if (els.sidebarCloseBtn) {
      els.sidebarCloseBtn.addEventListener('click', () => {
        if (state.sidebarMode === 'pinned' && !isMobileViewport()) {
          setSidebarMode('closed', { fromUser: true });
        } else {
          closeSidebarOverlay();
        }
      });
    }

    if (els.sidebarBackdrop) {
      els.sidebarBackdrop.addEventListener('click', () => closeSidebarOverlay());
    }

    // Radyo butonları: Her Zaman Açık / İstediğimde Aç / Kapalı Kalsın
    if (els.sidebarModeRadios) {
      els.sidebarModeRadios.addEventListener('change', (e) => {
        const input = e.target.closest('input[name="sidebarMode"]');
        if (!input) return;
        setSidebarMode(input.value, { fromUser: true, keepOpenUntilLeave: input.value === 'auto' });
      });
    }

    // Otomatik (İstediğimde Aç) modunda sol kenara gelince/tıklayınca aç, çıkınca kapat
    if (els.sidebarEdgeTrigger) {
      els.sidebarEdgeTrigger.addEventListener('mouseenter', () => {
        if (state.sidebarMode === 'auto') openSidebarOverlay();
      });
      els.sidebarEdgeTrigger.addEventListener('click', () => {
        openSidebarOverlay();
      });
    }

    if (els.sidebar) {
      els.sidebar.addEventListener('mouseenter', () => {
        clearTimeout(sidebarHoverTimer);
      });
      els.sidebar.addEventListener('mouseleave', () => {
        if (state.sidebarMode !== 'auto' || !state.sidebarOverlayOpen) return;
        // Sayfa başlığı yazarken kapatma
        if (document.activeElement === els.pageTitleInput) return;
        clearTimeout(sidebarHoverTimer);
        sidebarHoverTimer = setTimeout(() => {
          if (state.sidebarMode === 'auto' && document.activeElement !== els.pageTitleInput) {
            closeSidebarOverlay();
          }
        }, 280);
      });
    }

    // Esc tuşu overlay menüyü kapatır
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.sidebarOverlayOpen) {
        closeSidebarOverlay();
      }
    });

    // Pencere mobil/masaüstü eşiğini geçerse sidebar UI'yi senkronize et
    window.addEventListener('resize', () => {
      syncSidebarUI();
    });
  }

  // ==========================================
  // Sayfa Yükleme & Sekmeler
  // ==========================================
  // Çerçevelerdeki "kategori seç" kutuları için kategori listesi
  async function loadFrameCategories() {
    try {
      const res = await API.getCategories();
      state.categories = res.categories || [];
    } catch (err) {
      state.categories = [{ name: 'Genel' }];
    }
  }

  // Kategori <option> listesi üretir (boşsa Genel ile devam)
  function catOptionsHTML() {
    const cats = state.categories.length ? state.categories : [{ name: 'Genel' }];
    return cats.map(cat => `<option value="${escAttr(cat.name)}">${escAttr(cat.name)}</option>`).join('');
  }

  function escAttr(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Oluşturulmuş çerçevelerdeki kategori seçicilerini tazele (seçim korunur)
  function populateFrameCategorySelects() {
    if (!els || !els.blocksList) return;
    els.blocksList.querySelectorAll('.block-frame[data-type="list"] .add-cat-select').forEach(sel => {
      const current = sel.value || 'Genel';
      sel.innerHTML = catOptionsHTML();
      if ([...sel.options].some(o => o.value === current)) sel.value = current;
    });
  }

  async function loadPages() {
    const res = await API.getPages();
    state.pages = res.pages || [];
    state.sharedCount = Number(res.shared_count || 0);
    renderTabs();
  }

  function restoreActivePage() {
    if (state.pages.length === 0) {
      if (state.sharedCount > 0) {
        selectSharedView();
      } else {
        showPagesEmpty();
      }
      return;
    }

    const saved = localStorage.getItem(ACTIVE_PAGE_KEY);
    if (saved === 'shared') {
      selectSharedView();
      return;
    }
    const found = state.pages.find(p => p.id == saved);
    selectPage(found ? found.id : state.pages[0].id);
  }

  function renderTabs() {
    els.pageTabs.innerHTML = '';

    state.pages.forEach(page => {
      const tab = document.createElement('button');
      tab.className = `page-tab ${page.id == state.activeId ? 'active' : ''}`;
      tab.dataset.pageId = page.id;
      tab.textContent = page.title || L('Adsız Sayfa', "Untitled Page");
      els.pageTabs.appendChild(tab);
    });

    const sharedTab = document.createElement('button');
    sharedTab.className = `page-tab page-tab-shared ${isSharedView() ? 'active' : ''}`;
    sharedTab.dataset.action = 'shared-view';
    sharedTab.title = L('Diğer kullanıcıların sizinle paylaştığı salt okunur çerçeveler', 'Read-only frames shared with you by other users');
    sharedTab.innerHTML = `
      <span>🤝 ${escAttr(L('Paylaşılanlar', 'Shared With Me'))}</span>
      ${state.sharedCount > 0 ? `<span class="shared-tab-count">${state.sharedCount}</span>` : ''}
    `;
    els.pageTabs.appendChild(sharedTab);

    const addTab = document.createElement('button');
    addTab.className = 'page-tab page-tab-add';
    addTab.dataset.action = 'new-page';
    addTab.title = L('Yeni Sayfa Oluştur', "Create new page");
    addTab.textContent = L('＋ Yeni Sayfa', "＋ New Page");
    els.pageTabs.appendChild(addTab);
  }

  function showPagesEmpty() {
    els.pageEditor.classList.add('hidden');
    els.pagesEmpty.classList.remove('hidden');
    if (els.sidebarPageControls) els.sidebarPageControls.classList.add('hidden');
    if (els.headerActivePage) {
      els.headerActivePage.textContent = '';
      els.headerActivePage.classList.add('hidden');
    }
    if (els.headerAddFrames) els.headerAddFrames.classList.add('hidden');
    if (els.headerArrangeBtn) els.headerArrangeBtn.classList.add('hidden');
    if (els.exportExcelBtn) els.exportExcelBtn.classList.add('hidden');
  }

  // ==========================================
  // Arama: Genel Sayfa Araması & Çerçeve İçi Arama
  // ==========================================
  function trLower(str) {
    return String(str || '').toLocaleLowerCase(LOC()).replace(/\u0307/g, '');
  }

  function getFrameSearch(blockId) {
    const key = String(blockId);
    if (!state.frameSearch[key]) {
      state.frameSearch[key] = { open: false, query: '', matchIndex: -1 };
    }
    return state.frameSearch[key];
  }

  function taskMatchesText(task, query) {
    const q = trLower(query).trim();
    if (!q) return true;
    const tokens = q.split(/\s+/).filter(Boolean);
    const tagText = (task.tags || []).map(tg => `#${tg.name} ${tg.name}`).join(' ');
    const notesText = (task.notes || []).map(n => n.content || '').join(' ');
    const haystack = trLower(`${task.title || ''} ${task.description || ''} ${tagText} ${notesText}`);
    return tokens.every(tok => haystack.includes(tok));
  }

  function foldWithIndexMap(str) {
    const src = String(str || '');
    const loc = LOC();
    let folded = '';
    const startMap = [];
    const endMap = [];
    for (let i = 0; i < src.length; i++) {
      // 'İ' (U+0130) non-TR locale'de 'i\u0307' (2 karakter) olur ve setSelectionRange indekslerini kaydırır
      let low = src[i].toLocaleLowerCase(loc).replace(/\u0307/g, '');
      if (!low) low = src[i];
      for (let k = 0; k < low.length; k++) {
        folded += low[k];
        startMap.push(i);
        endMap.push(i + 1);
      }
    }
    return { folded, startMap, endMap };
  }

  function findNoteMatches(text, query) {
    const q = foldWithIndexMap(String(query || '').trim()).folded;
    if (!q) return [];
    const { folded, startMap, endMap } = foldWithIndexMap(text);
    const hits = [];
    let pos = 0;
    while (pos <= folded.length - q.length) {
      const idx = folded.indexOf(q, pos);
      if (idx === -1) break;
      hits.push({
        start: startMap[idx],
        end: endMap[idx + q.length - 1]
      });
      pos = idx + Math.max(1, q.length);
    }
    return hits;
  }

  function setupSearch() {
    if (els.pageSearchInput) {
      els.pageSearchInput.addEventListener('input', () => {
        state.pageSearch = els.pageSearchInput.value;
        Object.keys(state.frameSearch).forEach(k => {
          state.frameSearch[k].matchIndex = -1;
        });
        applySearchAndFilterToView();
      });

      els.pageSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (state.pageSearch) {
            state.pageSearch = '';
            els.pageSearchInput.value = '';
            applySearchAndFilterToView();
          }
          els.pageSearchInput.blur();
        }
      });
    }

    if (els.pageSearchClear) {
      els.pageSearchClear.addEventListener('click', () => {
        state.pageSearch = '';
        if (els.pageSearchInput) {
          els.pageSearchInput.value = '';
          els.pageSearchInput.focus();
        }
        applySearchAndFilterToView();
      });
    }

    // Ctrl+K / Cmd+K kısayolu: genel sayfa aramasına odaklan
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!els.pageSearchInput || els.pagesView.closest('.app-screen.hidden')) return;
        e.preventDefault();
        els.pageSearchInput.focus();
        els.pageSearchInput.select();
      }
    });
  }

  function buildHighlightedNoteHtml(text, query, activeIdx) {
    const src = String(text || '');
    if (!query) return UI.escapeHtml(src);
    const hits = findNoteMatches(src, query);
    if (!hits.length) return UI.escapeHtml(src);
    let out = '';
    let cursor = 0;
    hits.forEach((h, i) => {
      if (h.start > cursor) out += UI.escapeHtml(src.slice(cursor, h.start));
      const cls = i === activeIdx ? 'note-search-hl current' : 'note-search-hl';
      out += `<mark class="${cls}">${UI.escapeHtml(src.slice(h.start, h.end))}</mark>`;
      cursor = h.end;
    });
    if (cursor < src.length) out += UI.escapeHtml(src.slice(cursor));
    return out;
  }

  function updateNoteFrameSearchUI(frame, block) {
    if (!frame || !block || block.type !== 'note') return;
    const fs = getFrameSearch(block.id);
    const localQuery = (fs.query || '').trim();
    const globalQuery = (state.pageSearch || '').trim();
    const effectiveQuery = localQuery || globalQuery;

    const countEl = frame.querySelector('.block-search-count');
    const noteBadge = frame.querySelector('.note-search-badge');
    const titleMatch = effectiveQuery ? trLower(block.title || '').includes(trLower(effectiveQuery)) : false;
    const contentHits = effectiveQuery ? findNoteMatches(block.content || '', effectiveQuery) : [];
    const totalHits = contentHits.length + (titleMatch && contentHits.length === 0 ? 1 : 0);

    if (fs.matchIndex >= contentHits.length) fs.matchIndex = contentHits.length > 0 ? 0 : -1;

    const readonlyNote = frame.querySelector('.block-note-readonly');
    if (readonlyNote) {
      readonlyNote.innerHTML = buildHighlightedNoteHtml(block.content || '', effectiveQuery, fs.matchIndex);
    }

    if (countEl) {
      if (!effectiveQuery) {
        countEl.textContent = '';
        countEl.classList.remove('zero');
      } else if (contentHits.length > 0) {
        countEl.textContent = fs.matchIndex >= 0
          ? `${fs.matchIndex + 1} / ${contentHits.length}`
          : L(`${contentHits.length} eşleşme`, `${contentHits.length} match(es)`);
        countEl.classList.remove('zero');
      } else if (titleMatch) {
        countEl.textContent = L('Başlıkta', "In title");
        countEl.classList.remove('zero');
      } else {
        countEl.textContent = L('0 sonuç', "0 results");
        countEl.classList.add('zero');
      }
    }

    // Genel arama aktifken çerçevenin kendi arama barı kapalıysa başlıkta özet + atlama rozeti göster
    if (noteBadge) {
      const showBadge = !!globalQuery && !fs.open && totalHits > 0;
      noteBadge.classList.toggle('hidden', !showBadge);
      if (showBadge) {
        noteBadge.textContent = contentHits.length > 0 ? `🔍 ${contentHits.length}` : L('🔍 Başlık', '🔍 Title');
      }
    }

    frame.classList.toggle('search-hit-frame', !!globalQuery && totalHits > 0);
    frame.classList.toggle('search-no-match', !!globalQuery && totalHits === 0);
    return totalHits;
  }

  function jumpNoteSearchMatch(frame, block, step = 1) {
    if (!frame || !block || block.type !== 'note') return;
    const fs = getFrameSearch(block.id);
    const query = (fs.query || '').trim() || (state.pageSearch || '').trim();
    if (!query) return;

    const readonlyNote = frame.querySelector('.block-note-readonly');
    if (readonlyNote) {
      const hits = findNoteMatches(block.content || '', query);
      if (hits.length === 0) {
        updateNoteFrameSearchUI(frame, block);
        return;
      }
      if (fs.matchIndex < 0) {
        fs.matchIndex = step >= 0 ? 0 : hits.length - 1;
      } else {
        fs.matchIndex = (fs.matchIndex + step + hits.length) % hits.length;
      }
      updateNoteFrameSearchUI(frame, block);
      const currentMark = readonlyNote.querySelector('mark.note-search-hl.current');
      if (currentMark && typeof currentMark.scrollIntoView === 'function') {
        currentMark.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      return;
    }

    const textarea = frame.querySelector('.block-note-input');
    if (!textarea) return;
    const hits = findNoteMatches(textarea.value || '', query);
    if (hits.length === 0) {
      updateNoteFrameSearchUI(frame, block);
      return;
    }

    if (fs.matchIndex < 0) {
      fs.matchIndex = step >= 0 ? 0 : hits.length - 1;
    } else {
      fs.matchIndex = (fs.matchIndex + step + hits.length) % hits.length;
    }

    const hit = hits[fs.matchIndex];
    updateNoteFrameSearchUI(frame, block);

    // Textarea içinde eşleşen metni seç ve sarılmış (wrapped) satırlar dahil görünür alana kaydır
    textarea.focus();
    textarea.setSelectionRange(hit.start, hit.end);

    const cs = getComputedStyle(textarea);
    const mirror = document.createElement('div');
    mirror.style.position = 'fixed';
    mirror.style.visibility = 'hidden';
    mirror.style.pointerEvents = 'none';
    mirror.style.top = '-9999px';
    mirror.style.left = '-9999px';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.wordBreak = cs.wordBreak;
    mirror.style.overflowWrap = cs.overflowWrap;
    mirror.style.boxSizing = cs.boxSizing;
    mirror.style.width = `${textarea.clientWidth}px`;
    mirror.style.padding = cs.padding;
    mirror.style.fontFamily = cs.fontFamily;
    mirror.style.fontSize = cs.fontSize;
    mirror.style.fontWeight = cs.fontWeight;
    mirror.style.fontStyle = cs.fontStyle;
    mirror.style.lineHeight = cs.lineHeight;
    mirror.style.letterSpacing = cs.letterSpacing;
    mirror.textContent = textarea.value.slice(0, hit.start);
    document.body.appendChild(mirror);
    const caretBottom = mirror.scrollHeight;
    mirror.remove();

    const lineH = parseFloat(cs.lineHeight) || 22;
    const caretTop = Math.max(0, caretBottom - lineH);
    textarea.scrollTop = Math.max(0, caretTop - textarea.clientHeight / 3);
  }

  function updateGlobalSearchCounter() {
    if (!els.pageSearchCount || !els.pageSearchClear) return;
    const q = (state.pageSearch || '').trim();
    els.pageSearchClear.classList.toggle('hidden', !q);

    if (!q) {
      els.pageSearchCount.classList.add('hidden');
      els.pageSearchCount.classList.remove('zero');
      return;
    }

    let totalMatches = 0;
    for (const block of state.blocks) {
      if (!isBlockVisible(block)) continue;
      if (block.type === 'list') {
        const tasks = block.tasks || [];
        const matched = tasks.filter(t => taskMatchesTagFilter(t) && taskMatchesText(t, q));
        totalMatches += matched.length;
      } else if (block.type === 'note') {
        const hits = findNoteMatches(block.content || '', q).length;
        const titleHit = trLower(block.title || '').includes(trLower(q)) ? 1 : 0;
        totalMatches += hits > 0 ? hits : titleHit;
      }
    }

    els.pageSearchCount.textContent = L(`${totalMatches} sonuç`, P(totalMatches, 'result'));
    els.pageSearchCount.classList.toggle('zero', totalMatches === 0);
    els.pageSearchCount.classList.remove('hidden');
  }

  function isBlockVisible(block) {
    return !(block && block.type === 'note' && block.is_completed && !state.tagIncludeCompleted);
  }

  function applySearchAndFilterToView() {
    renderTagFilterBar();
    updateGlobalSearchCounter();

    const visibleBlocks = state.blocks.filter(isBlockVisible);
    const mountedIds = [...els.blocksList.querySelectorAll('.block-frame')].map(f => String(f.dataset.id));
    const expectedIds = visibleBlocks.map(b => String(b.id));
    const visibilityChanged = mountedIds.length !== expectedIds.length || mountedIds.some((id, idx) => id !== expectedIds[idx]);
    if (visibilityChanged) {
      renderBlocks();
      return;
    }

    const globalQ = (state.pageSearch || '').trim();
    visibleBlocks.forEach(block => {
      const frame = els.blocksList.querySelector(`.block-frame[data-id="${block.id}"]`);
      if (!frame) return;
      if (block.type === 'list') {
        renderBlockTasksForFrame(frame, block);
      } else if (block.type === 'note') {
        updateNoteFrameSearchUI(frame, block);
      }
    });

    if (!globalQ) {
      els.blocksList.querySelectorAll('.block-frame').forEach(f => {
        f.classList.remove('search-hit-frame', 'search-no-match');
      });
    }
  }

  // ==========================================
  // Etiketler (Tags) & Üst Etiket Filtre Barı
  // ==========================================
  async function loadUserTags() {
    try {
      const res = await API.getTags();
      state.tags = res.tags || [];
    } catch (err) {
      state.tags = [];
    }
  }

  function cleanTagName(raw) {
    return String(raw || '').trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, 40).trim();
  }

  // Hızlı ekleme kutusundan `#etiket` parçalarını ayıklar (metin kalıyorsa)
  function extractInlineTags(rawText) {
    const text = String(rawText || '').trim();
    const tags = [];
    const seen = new Set();
    const re = /(?:^|\s)#([a-zA-Z0-9çğıöşüÇĞİÖŞÜ_-]{1,40})(?=\s|$)/g;
    let match;
    while ((match = re.exec(text)) !== null) {
      const name = cleanTagName(match[1]);
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        tags.push(name);
      }
    }
    if (!tags.length) return { title: text, tags: [] };
    const cleanedTitle = text.replace(re, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanedTitle) return { title: text, tags: [] };
    return { title: cleanedTitle, tags };
  }

  function isTagFilterActive() {
    return state.selectedTags.length > 0;
  }

  function resolveTagNameById(tagId) {
    const numId = Number(tagId);
    const known = state.tags.find(t => Number(t.id) === numId);
    if (known && known.name) return known.name;
    for (const b of state.blocks) {
      if (b.type !== 'list') continue;
      for (const task of (b.tasks || [])) {
        const found = (task.tags || []).find(tg => Number(tg.id) === numId);
        if (found && found.name) return found.name;
      }
    }
    return '';
  }

  function getSelectedTagNames() {
    const names = [];
    const seen = new Set();
    for (const id of state.selectedTags) {
      const name = cleanTagName(resolveTagNameById(id));
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        names.push(name);
      }
    }
    return names;
  }

  function mergeUniqueTags(baseNames, extraNames) {
    const merged = [];
    const seen = new Set();
    for (const raw of [...(baseNames || []), ...(extraNames || [])]) {
      const name = cleanTagName(raw);
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        merged.push(name);
      }
    }
    return merged;
  }

  function getAddTaskPlaceholder() {
    const activeNames = getSelectedTagNames();
    if (activeNames.length > 0) {
      const tagList = activeNames.map(n => `#${n}`).join(', ');
      return L(
        `Görev ekle (otomatik: ${tagList}), Enter'a basın...`,
        `Add a task (auto: ${tagList}), press Enter...`
      );
    }
    return L("Görev ekle (#etiket destekler), Enter'a basın...", "Add a task (#tags work), press Enter...");
  }

  function syncAddTaskPlaceholders() {
    if (!els || !els.blocksList) return;
    const ph = getAddTaskPlaceholder();
    els.blocksList.querySelectorAll('.add-task-input').forEach(inp => {
      inp.placeholder = ph;
    });
  }

  function findTaskByIdInBlocks(taskId) {
    if (!taskId) return null;
    for (const b of state.blocks) {
      if (b.type !== 'list') continue;
      const found = (b.tasks || []).find(t => String(t.id) === String(taskId));
      if (found) return found;
    }
    return null;
  }

  function taskMatchesTagFilter(task) {
    // "✓ Tamamlananlar" kapalıysa tamamlanan görevler hiçbir yerde gösterilmez
    if (!state.tagIncludeCompleted && task.is_completed) return false;
    if (!isTagFilterActive()) return true;
    const taskTagIds = new Set((task.tags || []).map(tg => Number(tg.id)));
    // Alt görev, bağlı olduğu üst görevin etiketlerini de miras alır (üst görev eşleşince alt görevleri de gelir)
    if (task.parent_id) {
      const parent = findTaskByIdInBlocks(task.parent_id);
      if (parent && Array.isArray(parent.tags)) {
        parent.tags.forEach(tg => taskTagIds.add(Number(tg.id)));
      }
    }
    if (state.tagMode === 'OR') {
      return state.selectedTags.some(id => taskTagIds.has(Number(id)));
    }
    // Varsayılan: AND (kesişim) — seçili TÜM etiketler görevde (veya üst görevinde) olmalı
    return state.selectedTags.every(id => taskTagIds.has(Number(id)));
  }

  function toggleTagFilter(tagId) {
    const numId = Number(tagId);
    if (!Number.isFinite(numId)) return;
    const idx = state.selectedTags.indexOf(numId);
    if (idx >= 0) {
      state.selectedTags.splice(idx, 1);
    } else {
      state.selectedTags.push(numId);
    }
    applyTagFilterToView();
  }

  function setTagFilterMode(mode) {
    state.tagMode = mode === 'OR' ? 'OR' : 'AND';
    localStorage.setItem(TAG_MODE_KEY, state.tagMode);
    applyTagFilterToView();
  }

  function clearTagFilter() {
    if (!state.selectedTags.length) return;
    state.selectedTags = [];
    applyTagFilterToView();
  }

  const TAG_EDIT_COLORS = [
    '#6366f1', '#3b82f6', '#06b6d4', '#10b981', '#84cc16',
    '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#8b5cf6'
  ];

  function openTagEditModal(tagId) {
    if (!els.tagEditModal) return;
    const numId = Number(tagId);
    let tagObj = state.tags.find(t => Number(t.id) === numId);
    if (!tagObj) {
      for (const b of state.blocks) {
        for (const task of (b.tasks || [])) {
          const found = (task.tags || []).find(tg => Number(tg.id) === numId);
          if (found) { tagObj = found; break; }
        }
        if (tagObj) break;
      }
    }
    if (!tagObj) return;

    const totalCount = tagObj.task_count !== undefined ? Number(tagObj.task_count) : null;
    els.editTagId.value = String(numId);
    els.editTagName.value = tagObj.name || '';
    const currentColor = (tagObj.color || '#6366f1').toLowerCase();

    if (els.editTagColors) {
      els.editTagColors.innerHTML = TAG_EDIT_COLORS.map(c => `
        <button type="button" class="tag-color-swatch ${c === currentColor ? 'selected' : ''}" data-color="${c}" style="background:${c};" title="${c}"></button>
      `).join('');
      els.editTagColors.dataset.selectedColor = currentColor;
    }

    if (els.editTagImpact) {
      els.editTagImpact.textContent = totalCount !== null
        ? L(`Bu değişiklik, "#${tagObj.name}" etiketinin atandığı tüm görevlere (${totalCount} görev) anında yansır.`, `This change applies at once to every task tagged "#${tagObj.name}" (${P(totalCount, 'task')}).`)
        : L(`Bu değişiklik, "#${tagObj.name}" etiketinin atandığı tüm görevlere anında yansır.`, `This change applies at once to every task tagged "#${tagObj.name}".`);
    }

    els.tagEditModal.classList.remove('hidden');
    els.editTagName.focus();
    els.editTagName.select();
  }

  function closeTagEditModal() {
    if (els.tagEditModal) els.tagEditModal.classList.add('hidden');
  }

  let suppressNextTagClick = false;

  function setupTagFilterBar() {
    if (!els.tagFilterBar) return;

    if (els.tagBarList) {
      els.tagBarList.addEventListener('click', (e) => {
        if (suppressNextTagClick) {
          suppressNextTagClick = false;
          return;
        }
        const editBtn = e.target.closest('.tag-pill-edit');
        if (editBtn) {
          e.stopPropagation();
          openTagEditModal(editBtn.dataset.tagId);
          return;
        }
        const pill = e.target.closest('.tag-filter-pill');
        if (!pill) return;
        toggleTagFilter(pill.dataset.tagId);
      });

      // Sağ tık ile de etiketi hızlıca düzenle
      els.tagBarList.addEventListener('contextmenu', (e) => {
        const pill = e.target.closest('.tag-filter-pill');
        if (!pill) return;
        e.preventDefault();
        openTagEditModal(pill.dataset.tagId);
      });
    }

    // Etiket Düzenleme Modalı olayları
    if (els.editTagColors) {
      els.editTagColors.addEventListener('click', (e) => {
        const sw = e.target.closest('.tag-color-swatch');
        if (!sw) return;
        els.editTagColors.dataset.selectedColor = sw.dataset.color;
        els.editTagColors.querySelectorAll('.tag-color-swatch').forEach(s => {
          s.classList.toggle('selected', s === sw);
        });
      });
    }

    if (els.closeTagEditModal) els.closeTagEditModal.addEventListener('click', closeTagEditModal);
    if (els.cancelTagEditModal) els.cancelTagEditModal.addEventListener('click', closeTagEditModal);
    if (els.tagEditModal) {
      els.tagEditModal.addEventListener('click', (e) => {
        if (e.target === els.tagEditModal) closeTagEditModal();
      });
    }

    if (els.tagEditForm) {
      els.tagEditForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = Number(els.editTagId.value);
        const newName = cleanTagName(els.editTagName.value);
        const newColor = (els.editTagColors && els.editTagColors.dataset.selectedColor) || '#6366f1';
        if (!id || !newName) {
          UI.showToast(L('Etiket adı boş bırakılamaz.', "Tag name cannot be empty."), 'error');
          return;
        }

        const oldTag = state.tags.find(t => Number(t.id) === id);
        const oldName = oldTag ? oldTag.name : '';

        try {
          const res = await API.updateTag(id, { name: newName, color: newColor });
          const updated = res.tag;
          // Sayfadaki tüm görevlerin etiket listesini anında güncelle
          for (const b of state.blocks) {
            for (const task of (b.tasks || [])) {
              if (!Array.isArray(task.tags)) continue;
              task.tags.forEach(tg => {
                if (Number(tg.id) === id) {
                  tg.name = updated.name;
                  tg.color = updated.color;
                }
              });
            }
          }
          await loadUserTags();
          closeTagEditModal();
          applySearchAndFilterToView();

          UI.showToast(
            oldName && oldName !== updated.name
              ? L(`🏷️ "#${oldName}" etiketi "#${updated.name}" olarak güncellendi.`, `🏷️ Tag "#${oldName}" renamed to "#${updated.name}".`)
              : L(`🏷️ "#${updated.name}" etiketi güncellendi.`, `🏷️ Tag "#${updated.name}" updated.`),
            'success'
          );
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
      });
    }

    if (els.deleteTagBtn) {
      els.deleteTagBtn.addEventListener('click', async () => {
        const id = Number(els.editTagId.value);
        if (!id) return;
        const tagObj = state.tags.find(t => Number(t.id) === id);
        const name = (tagObj && tagObj.name) || els.editTagName.value || '';

        const confirmed = await UI.confirmAction({
          title: L('Etiketi Kalıcı Olarak Sil', "Delete Tag Permanently"),
          message: L(`"#${name}" etiketini silmek istediğinizden emin misiniz? Bu etiket atanmış olduğu tüm görevlerden kaldırılır (görevler silinmez).`, `Delete tag "#${name}"? It is removed from all its tasks (tasks are not deleted).`),
          confirmText: L('Evet, Etiketi Sil', "Yes, Delete Tag")
        });
        if (!confirmed) return;

        try {
          await API.deleteTag(id);
          state.selectedTags = state.selectedTags.filter(selId => Number(selId) !== id);
          for (const b of state.blocks) {
            for (const task of (b.tasks || [])) {
              if (!Array.isArray(task.tags)) continue;
              task.tags = task.tags.filter(tg => Number(tg.id) !== id);
            }
          }
          await loadUserTags();
          closeTagEditModal();
          applySearchAndFilterToView();
          UI.showToast(L(`"#${name}" etiketi tüm görevlerden kaldırıldı.`, `Tag "#${name}" removed from all tasks.`), 'info');
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && els.tagEditModal && !els.tagEditModal.classList.contains('hidden')) {
        closeTagEditModal();
      }
    });

    if (els.tagModeToggle) {
      els.tagModeToggle.addEventListener('click', (e) => {
        const btn = e.target.closest('.tag-mode-btn');
        if (!btn) return;
        setTagFilterMode(btn.dataset.mode);
      });
    }

    if (els.tagIncludeCompletedBtn) {
      els.tagIncludeCompletedBtn.addEventListener('click', () => {
        state.tagIncludeCompleted = !state.tagIncludeCompleted;
        localStorage.setItem(TAG_COMPLETED_KEY, state.tagIncludeCompleted ? '1' : '0');
        applyTagFilterToView();
      });
    }

    if (els.tagFilterClear) {
      els.tagFilterClear.addEventListener('click', () => {
        clearTagFilter();
      });
    }

    if (els.tagSplitBtn) {
      els.tagSplitBtn.addEventListener('click', () => {
        splitFilteredTasksToNewList();
      });
    }
  }

  // Yeni oluşturulacak çerçeve için mevcut çerçevelerin üstüne binmeyen konum hesaplar
  function computeNextFreeFramePos() {
    computeGrid();
    const frames = [...els.blocksList.querySelectorAll('.block-frame')];
    if (frames.length === 0) return defaultPos(0);

    const canvasW = els.blocksList.clientWidth || 1000;
    const margin = GRID.margin;
    const gap = GRID.gap;

    // En sağdaki çerçevenin sağına sığıyorsa yanına koy; sığmıyorsa en alt çerçevenin altına koy
    let rightmost = frames[0];
    let maxBottom = 0;
    for (const f of frames) {
      if (f.offsetLeft + f.offsetWidth > rightmost.offsetLeft + rightmost.offsetWidth) {
        rightmost = f;
      }
      const b = f.offsetTop + f.offsetHeight;
      if (b > maxBottom) maxBottom = b;
    }

    const besideX = rightmost.offsetLeft + rightmost.offsetWidth + gap;
    if (besideX + GRID.frameW <= canvasW - margin + 40) {
      return { x: besideX, y: rightmost.offsetTop };
    }
    return { x: margin, y: maxBottom + gap };
  }

  // Etiketle gruplanmış görevleri mevcut listelerinden koparıp yeni bir Görev Listesi çerçevesine taşır
  async function splitFilteredTasksToNewList() {
    if (!state.activeId) return;
    if (!isTagFilterActive()) {
      UI.showToast(L('Önce yukarıdaki bardan bir veya birden fazla etiket seçin.', "First select one or more tags in the bar above."), 'info');
      return;
    }

    const matchedTasks = [];
    for (const block of state.blocks) {
      if (block.type !== 'list') continue;
      for (const task of (block.tasks || [])) {
        if (taskMatchesTagFilter(task)) {
          matchedTasks.push(task);
        }
      }
    }

    if (matchedTasks.length === 0) {
      UI.showToast(
        state.selectedTags.length > 1 && state.tagMode === 'AND'
          ? L('Seçili tüm etiketlere aynı anda sahip görev yok. "VEYA (Birleşim)" modunu deneyebilirsiniz.', "No task has all selected tags. Try \"OR (any)\".")
          : L('Ayrı listeye taşınacak eşleşen görev bulunamadı.', "No matching task to move."),
        'info'
      );
      return;
    }

    // Seçili etiketlerden okunaklı liste başlığı ve renk üret
    const selectedTagObjects = state.selectedTags
      .map(id => {
        const fromUser = state.tags.find(t => Number(t.id) === Number(id));
        if (fromUser) return fromUser;
        for (const t of matchedTasks) {
          const found = (t.tags || []).find(tg => Number(tg.id) === Number(id));
          if (found) return found;
        }
        return null;
      })
      .filter(Boolean);

    const joiner = state.tagMode === 'OR' ? ' / ' : ' + ';
    const defaultTitle = selectedTagObjects.length
      ? selectedTagObjects.map(tg => `#${tg.name}`).join(joiner)
      : L('Etiketli Görevler', "Tagged Tasks");
    const frameColor = (selectedTagObjects[0] && selectedTagObjects[0].color) || null;
    const pos = computeNextFreeFramePos();

    try {
      const res = await API.splitTasksToNewBlock(state.activeId, {
        title: defaultTitle,
        color: frameColor,
        task_ids: matchedTasks.map(t => t.id),
        pos_x: pos.x,
        pos_y: pos.y
      });

      const undoPayload = res.undo_payload;
      const newBlockId = res.block && res.block.id;

      // Filtreyi temizle ki hem eski listeden koptuğunu hem yeni listeyi yan yana anında görsün
      state.selectedTags = [];
      await loadUserTags();
      await selectPage(state.activeId);

      // Yeni çerçeveye kaydır ve kısa vurgu animasyonu uygula
      if (newBlockId) {
        const newFrame = els.blocksList.querySelector(`.block-frame[data-id="${newBlockId}"]`);
        if (newFrame) {
          newFrame.classList.add('just-created');
          newFrame.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
          setTimeout(() => newFrame.classList.remove('just-created'), 1800);
        }
      }

      UI.showToast(L(`✂️ ${res.moved_count} görev "${defaultTitle}" listesine ayrıldı.`, `✂️ ${P(res.moved_count, 'task')} split into "${defaultTitle}".`), 'success', {
        action: undoPayload ? {
          label: L('↩ Geri Al', "↩ Undo"),
          handler: async () => {
            try {
              await API.unsplitBlock(undoPayload);
              await loadUserTags();
              await selectPage(state.activeId);
              UI.showToast(L('Görevler eski listelerine geri taşındı. ✔', "Tasks moved back to their lists. ✔"), 'success');
            } catch (err) {
              UI.showToast(err.message, 'error');
            }
          }
        } : null
      });
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  function applyTagFilterToView() {
    applySearchAndFilterToView();
  }

  // ==========================================
  // Etiket Barı Sürükle-Bırak Sıralama
  // ==========================================
  function setupTagBarDragAndDrop() {
    if (!els.tagBarList) return;
    let ctx = null;

    function clearTagDropIndicators() {
      els.tagBarList.querySelectorAll('.tag-filter-pill.drop-left, .tag-filter-pill.drop-right').forEach(el => {
        el.classList.remove('drop-left', 'drop-right');
      });
    }

    function cleanupTagDrag() {
      if (!ctx) return;
      clearTagDropIndicators();
      if (ctx.ghost && ctx.ghost.parentNode) ctx.ghost.remove();
      els.tagBarList.querySelectorAll('.tag-filter-pill.is-dragging').forEach(el => {
        el.classList.remove('is-dragging');
      });
      document.body.classList.remove('task-dragging');
      ctx = null;
    }

    els.tagBarList.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.tag-pill-edit')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const pill = e.target.closest('.tag-filter-pill');
      if (!pill) return;

      ctx = {
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        tagId: Number(pill.dataset.tagId),
        pill,
        color: pill.style.getPropertyValue('--tag-color') || '#6366f1',
        label: (pill.querySelector('.tag-pill-name') || {}).textContent || '',
        ghost: null,
        targetTagId: null,
        side: null
      };
    });

    window.addEventListener('pointermove', (e) => {
      if (!ctx) return;

      if (!ctx.active) {
        if (Math.hypot(e.clientX - ctx.startX, e.clientY - ctx.startY) < 5) return;
        ctx.active = true;
        document.body.classList.add('task-dragging');
        ctx.pill.classList.add('is-dragging');

        const ghost = document.createElement('div');
        ghost.className = 'tag-drag-ghost';
        ghost.style.setProperty('--tag-color', ctx.color);
        ghost.textContent = `#${ctx.label}`;
        document.body.appendChild(ghost);
        ctx.ghost = ghost;
      }

      if (ctx.ghost) {
        ctx.ghost.style.transform = `translate3d(${e.clientX + 12}px, ${e.clientY - 16}px, 0)`;
      }

      clearTagDropIndicators();
      const pills = [...els.tagBarList.querySelectorAll('.tag-filter-pill')].filter(
        p => Number(p.dataset.tagId) !== ctx.tagId
      );
      if (pills.length === 0) {
        ctx.targetTagId = null;
        return;
      }

      // Çok satıra sarmış etiketlerde bile en yakın etiketi 2D mesafeyle bul
      let best = null;
      let bestDist = Infinity;
      for (const p of pills) {
        const r = p.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dist = (e.clientX - cx) ** 2 + (e.clientY - cy) ** 2;
        if (dist < bestDist) {
          bestDist = dist;
          best = p;
        }
      }

      if (!best) return;
      const br = best.getBoundingClientRect();
      const side = e.clientX < br.left + br.width / 2 ? 'left' : 'right';
      best.classList.add(side === 'left' ? 'drop-left' : 'drop-right');
      ctx.targetTagId = Number(best.dataset.tagId);
      ctx.side = side;
    });

    async function finishTagDrag() {
      if (!ctx) return;
      const drag = ctx;
      const wasActive = drag.active;
      cleanupTagDrag();

      if (!wasActive) return;

      // Sürükleme biterken tetiklenecek click olayını yut (filtre yanlışlıkla değişmesin)
      suppressNextTagClick = true;
      setTimeout(() => { suppressNextTagClick = false; }, 120);

      if (!drag.targetTagId || drag.targetTagId === drag.tagId) return;

      // Görünür etiket sırasını al ve sürükleneni hedef konumuna taşı
      const visibleIds = [...els.tagBarList.querySelectorAll('.tag-filter-pill')].map(p => Number(p.dataset.tagId));
      const withoutDragged = visibleIds.filter(id => id !== drag.tagId);
      const targetIdx = withoutDragged.indexOf(drag.targetTagId);
      if (targetIdx < 0) return;

      const insertIdx = drag.side === 'left' ? targetIdx : targetIdx + 1;
      withoutDragged.splice(insertIdx, 0, drag.tagId);

      // Sayfada görünmeyen (başka sayfalardaki) kullanıcı etiketlerini listenin sonuna ekle
      const visibleSet = new Set(withoutDragged);
      const otherIds = state.tags
        .map(t => Number(t.id))
        .filter(id => !visibleSet.has(id));
      const fullOrder = [...withoutDragged, ...otherIds];

      // Position haritasını state.tags ve görevlerin etiketlerine hemen yansıt (sıfır gecikme)
      const posMap = new Map(fullOrder.map((id, idx) => [id, idx]));
      state.tags.forEach(t => {
        if (posMap.has(Number(t.id))) t.position = posMap.get(Number(t.id));
      });
      state.tags.sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));

      for (const b of state.blocks) {
        for (const task of (b.tasks || [])) {
          if (!Array.isArray(task.tags) || task.tags.length < 2) continue;
          task.tags.forEach(tg => {
            if (posMap.has(Number(tg.id))) tg.position = posMap.get(Number(tg.id));
          });
          task.tags.sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
        }
      }

      applySearchAndFilterToView();

      try {
        await API.reorderTags(fullOrder);
      } catch (err) {
        UI.showToast(err.message, 'error');
        await loadUserTags();
        renderTagFilterBar();
      }
    }

    window.addEventListener('pointerup', finishTagDrag);
    window.addEventListener('pointercancel', cleanupTagDrag);
  }

  function renderTagFilterBar() {
    if (!els.tagBarList) return;

    // Collect tags used on the active page along with open (activeCount) and completed (doneCount) counts
    const pageTagMap = new Map();
    for (const block of state.blocks) {
      if (block.type !== 'list') continue;
      for (const task of (block.tasks || [])) {
        const isDone = !!task.is_completed;
        for (const tg of (task.tags || [])) {
          const id = Number(tg.id);
          const entry = pageTagMap.get(id);
          if (entry) {
            if (isDone) entry.doneCount++;
            else entry.activeCount++;
          } else {
            pageTagMap.set(id, {
              id,
              name: tg.name,
              color: tg.color || '#6366f1',
              activeCount: isDone ? 0 : 1,
              doneCount: isDone ? 1 : 0
            });
          }
        }
      }
    }

    // Hide tags with no uncompleted tasks unless "✓ Completed" filter is active
    const visibleTags = [...pageTagMap.values()].filter(tg =>
      state.tagIncludeCompleted ? (tg.activeCount > 0 || tg.doneCount > 0) : tg.activeCount > 0
    );
    const visibleTagIdSet = new Set(visibleTags.map(tg => tg.id));
    if (state.selectedTags.length) {
      state.selectedTags = state.selectedTags.filter(id => visibleTagIdSet.has(Number(id)));
    }

    let totalTasks = 0;
    let matchedTasks = 0;
    for (const block of state.blocks) {
      if (block.type !== 'list') continue;
      for (const task of (block.tasks || [])) {
        const isDone = !!task.is_completed;
        if (state.tagIncludeCompleted || !isDone) totalTasks++;
        if (taskMatchesTagFilter(task)) matchedTasks++;
      }
    }

    const tagPosMap = new Map(state.tags.map((t, idx) => [Number(t.id), Number.isFinite(Number(t.position)) ? Number(t.position) : idx]));
    const displayTags = visibleTags.sort((a, b) => {
      const pa = tagPosMap.has(a.id) ? tagPosMap.get(a.id) : 999999;
      const pb = tagPosMap.has(b.id) ? tagPosMap.get(b.id) : 999999;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name, 'tr');
    });

    els.tagBarList.innerHTML = '';
    if (displayTags.length === 0) {
      const hint = document.createElement('span');
      hint.className = 'tag-bar-empty';
      hint.textContent = pageTagMap.size > 0 && !state.tagIncludeCompleted
        ? L('Açık görevli etiket yok — tamamlananlar için "✓ Tamamlananlar"ı seçin', 'No tags with open tasks — enable "✓ Completed" to show completed tags')
        : L('Henüz etiket yok — bir görevin 🏷️ butonundan veya #etiket yazarak ekleyin', "No tags yet. Add one with 🏷️ on a task or by typing #tag");
      els.tagBarList.appendChild(hint);
    } else {
      displayTags.forEach(tg => {
        const isSelected = state.selectedTags.includes(tg.id);
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `tag-filter-pill ${isSelected ? 'selected' : ''}`;
        pill.dataset.tagId = tg.id;
        pill.style.setProperty('--tag-color', tg.color);
        const countSummaryTr = tg.doneCount > 0
          ? `${tg.activeCount} açık, ${tg.doneCount} tamamlandı`
          : `${tg.activeCount} açık görev`;
        const countSummaryEn = tg.doneCount > 0
          ? `${tg.activeCount} open, ${tg.doneCount} completed`
          : `${tg.activeCount} open ${tg.activeCount === 1 ? 'task' : 'tasks'}`;
        pill.title = isSelected
          ? L(`#${tg.name} filtresini kaldır (${countSummaryTr})`, `Remove #${tg.name} filter (${countSummaryEn})`)
          : L(`#${tg.name} etiketine göre filtrele (${countSummaryTr})`, `Filter by #${tg.name} (${countSummaryEn})`);
        const countLabel = tg.activeCount > 0 ? String(tg.activeCount) : `✓ ${tg.doneCount}`;
        const readOnlyView = isSharedView();
        pill.innerHTML = `
          ${isSelected ? '<span class="tag-pill-check">✓</span>' : ''}
          <span class="tag-pill-hash">#</span><span class="tag-pill-name">${escAttr(tg.name)}</span>
          <span class="tag-pill-count">${countLabel}</span>
          ${readOnlyView ? '' : `<span class="tag-pill-edit" role="button" tabindex="0" data-tag-id="${tg.id}" title="${L("Etiketi düzenle (isim / renk / sil)", "Edit tag (name / color / delete)")}">✎</span>`}
        `;
        els.tagBarList.appendChild(pill);
      });
    }

    // VE / VEYA + Tamamlananlar butonlarını güncelle
    if (els.tagModeToggle) {
      els.tagModeToggle.querySelectorAll('.tag-mode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === state.tagMode);
      });
      els.tagModeToggle.classList.toggle('is-active-filter', state.selectedTags.length > 1);
    }
    if (els.tagIncludeCompletedBtn) {
      els.tagIncludeCompletedBtn.classList.toggle('active', state.tagIncludeCompleted);
      els.tagIncludeCompletedBtn.setAttribute('aria-pressed', String(state.tagIncludeCompleted));
    }

    // Filtre özeti & temizle butonu
    const active = isTagFilterActive();
    if (els.tagFilterSummary) {
      els.tagFilterSummary.classList.toggle('hidden', !active);
      if (active) {
        const modePrefix = state.selectedTags.length > 1
          ? (state.tagMode === 'AND' ? L('VE (Kesişim) • ', "AND (all) • ") : L('VEYA (Birleşim) • ', "OR (any) • "))
          : '';
        els.tagFilterSummary.textContent = `${modePrefix}${matchedTasks} / ${totalTasks} ${L('görev', 'tasks')}`;
      }
    }
    if (els.tagSplitBtn) {
      if (isSharedView()) {
        els.tagSplitBtn.classList.add('hidden');
      } else {
        const canSplit = active && matchedTasks > 0;
        els.tagSplitBtn.classList.remove('hidden');
        els.tagSplitBtn.classList.toggle('ready', canSplit);
        els.tagSplitBtn.textContent = canSplit
          ? L(`✂️ Ayrı Görev Listesi Oluştur (${matchedTasks})`, `✂️ Split into New List (${matchedTasks})`)
          : L('✂️ Ayrı Görev Listesi Oluştur', "✂️ Split into New List");
      }
    }
    if (els.tagFilterClear) {
      els.tagFilterClear.classList.toggle('hidden', !active);
    }
    syncAddTaskPlaceholders();
  }

  function isSharedView() {
    return state.activeId === 'shared';
  }

  function getBlockPerm(block) {
    if (!block) return 'owner';
    if (block.is_shared || isSharedView()) {
      const p = String(block.share_permission || 'read').toLowerCase();
      return ['read', 'comment', 'edit', 'full'].includes(p) ? p : 'read';
    }
    return 'owner';
  }

  function getBlockCaps(block) {
    const role = getBlockPerm(block);
    const isOwner = role === 'owner';
    return {
      role,
      isOwner,
      isShared: !isOwner,
      canRead: true,
      canComment: isOwner || role === 'comment' || role === 'edit' || role === 'full',
      canEditTasks: isOwner || role === 'edit' || role === 'full',
      canAddDeleteTasks: isOwner || role === 'full',
      canEditNote: isOwner || role === 'edit' || role === 'full',
      canManageFrame: isOwner
    };
  }

  function getShareRoleIcon(role) {
    if (role === 'comment') return '💬';
    if (role === 'edit') return '✏️';
    if (role === 'full') return '⚡';
    return '🔒';
  }

  function getShareRoleLabel(role) {
    if (role === 'comment') return L('Yorumcu', 'Commenter');
    if (role === 'edit') return L('Düzenleyici', 'Editor');
    if (role === 'full') return L('Tam Kontrol', 'Full Control');
    return L('Salt Okunur', 'Read-only');
  }

  function applySharedBlocksPayload(blocks) {
    state.activeId = 'shared';
    state.activePage = { id: 'shared', title: L('Paylaşılanlar', 'Shared With Me') };
    state.blocks = (blocks || []).map(b => {
      const perm = ['read', 'comment', 'edit', 'full'].includes(String(b.share_permission || '').toLowerCase())
        ? String(b.share_permission).toLowerCase()
        : 'read';
      return { ...b, is_shared: true, share_permission: perm, is_shared_readonly: perm === 'read' };
    });
    state.sharedCount = state.blocks.length;
    localStorage.setItem(ACTIVE_PAGE_KEY, 'shared');
    renderTabs();
    renderPage();
  }

  async function selectSharedView() {
    try {
      const pageChanged = state.activeId !== 'shared';
      if (pageChanged) {
        state.selectedTags = [];
        state.pageSearch = '';
        state.frameSearch = {};
        if (els.pageSearchInput) els.pageSearchInput.value = '';
      }
      const res = await API.getSharedBlocks();
      applySharedBlocksPayload(res.blocks || []);
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  async function selectPage(id) {
    try {
      const pageChanged = String(state.activeId) !== String(id);
      state.activeId = id;
      if (pageChanged) {
        state.selectedTags = [];
        state.pageSearch = '';
        state.frameSearch = {};
        if (els.pageSearchInput) els.pageSearchInput.value = '';
      }
      localStorage.setItem(ACTIVE_PAGE_KEY, String(id));

      const res = await API.getPage(id);
      state.activePage = res.page;
      state.blocks = res.blocks || [];

      renderTabs();
      renderPage();
    } catch (err) {
      UI.showToast(err.message, 'error');
      await start();
    }
  }

  async function newPage() {
    try {
      const res = await API.createPage(L('Yeni Sayfa', "New Page"));
      UI.showToast(L('Yeni sayfa oluşturuldu! 📄', "New page created! 📄"), 'success');
      await loadPages();
      await selectPage(res.page.id);
      els.pageTitleInput.focus();
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  // ==========================================
  // Sayfa Editörü (Serbest Tuval)
  // ==========================================
  function renderPage() {
    els.pagesEmpty.classList.add('hidden');
    els.pageEditor.classList.remove('hidden');
    const shared = isSharedView();
    const title = shared
      ? L('Paylaşılanlar', 'Shared With Me')
      : ((state.activePage && state.activePage.title) || '');
    els.pageTitleInput.value = title;
    if (els.sidebarPageControls) els.sidebarPageControls.classList.toggle('hidden', shared);
    if (els.headerActivePage) {
      els.headerActivePage.textContent = shared
        ? `🤝 ${L('Paylaşılanlar', 'Shared With Me')}`
        : (title || L('Adsız Sayfa', "Untitled Page"));
      els.headerActivePage.classList.remove('hidden');
    }
    if (els.exportExcelBtn) els.exportExcelBtn.classList.toggle('hidden', shared);
    if (els.headerAddFrames) els.headerAddFrames.classList.toggle('hidden', shared);
    if (els.headerArrangeBtn) els.headerArrangeBtn.classList.toggle('hidden', shared);

    // Show/hide read-only banner above canvas when viewing shared frames
    let banner = document.getElementById('shared-readonly-banner');
    if (shared) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'shared-readonly-banner';
        banner.className = 'shared-readonly-banner';
        els.blocksList.parentNode.insertBefore(banner, els.blocksList);
      }
      banner.innerHTML = `
        <span>🤝 <strong>${escAttr(L('Paylaşılan Çerçeveler', 'Shared Frames'))}:</strong> ${escAttr(L('Her çerçeveye verilen yetkiye göre (Salt Okunur, Yorumcu, Düzenleyici veya Tam Kontrol) erişebilirsiniz. Çerçeve silme her zaman kapalıdır.', 'Access depends on the permission granted per frame (Read-only, Commenter, Editor, or Full Control). Frame deletion is always disabled.'))}</span>
        <button type="button" class="btn btn-outline btn-sm" id="shared-refresh-btn">↻ ${escAttr(L('Yenile', 'Refresh'))}</button>
      `;
      banner.classList.remove('hidden');
      const refBtn = document.getElementById('shared-refresh-btn');
      if (refBtn) refBtn.onclick = () => selectSharedView();
    } else if (banner) {
      banner.classList.add('hidden');
    }

    renderTagFilterBar();
    updateGlobalSearchCounter();
    renderBlocks();
  }

  function renderBlocks() {
    computeGrid();
    els.blocksList.innerHTML = '';
    els.blocksList.style.minHeight = '0px';

    const visibleBlocks = state.blocks.filter(isBlockVisible);
    if (visibleBlocks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'blocks-empty';
      if (isSharedView()) {
        empty.innerHTML = state.blocks.length > 0 && !state.tagIncludeCompleted
          ? L('<p>Paylaşılan tüm notlar tamamlandı olarak işaretli.</p><p>Görmek için yukarıdan <strong>✓ Tamamlananlar</strong>ı seçin.</p>', '<p>All shared notes are marked completed.</p><p>Enable <strong>✓ Completed</strong> above to view them.</p>')
          : L('<p>Sizinle henüz paylaşılan bir çerçeve yok.</p><p>Başka bir kullanıcı bir çerçeveyi sizin kullanıcı adınızla paylaştığında burada salt okunur olarak görünür.</p>', '<p>No frames shared with you yet.</p><p>When another user shares a frame with your username, it will appear here read-only.</p>');
      } else {
        empty.innerHTML = state.blocks.length > 0 && !state.tagIncludeCompleted
          ? L('<p>Tüm notlar tamamlandı olarak işaretlendi.</p><p>Görmek için yukarıdan <strong>✓ Tamamlananlar</strong>ı seçin.</p>', '<p>All notes are marked completed.</p><p>Enable <strong>✓ Completed</strong> above to view them.</p>')
          : L('<p>Henüz çerçeve yok.</p><p>Üstteki <strong>Not Ekle</strong> veya <strong>Liste Ekle</strong> butonlarından yeni çerçeve ekleyin, sonra istediğiniz yere sürükleyin.</p>', '<p>No frames yet.</p><p>Add a <strong>Note</strong> or <strong>Task List</strong> using the buttons in the top bar, then drag it anywhere.</p>');
      }
      els.blocksList.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    visibleBlocks.forEach((block, index) => {
      frag.appendChild(createBlockFrame(block, index));
    });
    els.blocksList.appendChild(frag);

    // Tüm görev metin kutularını tek toplu ölçümle boyutlandır (layout thrashing yok)
    autoGrowTaskInputsBatch(els.blocksList.querySelectorAll('textarea.mini-task-input'));

    updateCanvasHeight();
  }

  function createBlockFrame(block, index) {
    const frame = document.createElement('div');
    const caps = getBlockCaps(block);
    const isShared = caps.isShared;
    const isReadOnly = caps.role === 'read';
    const isNoteDone = block.type === 'note' && !!block.is_completed;
    frame.className = `block-frame block-${block.type}${isNoteDone ? ' is-completed' : ''}${isShared ? ' is-shared-frame' : ''}${isReadOnly ? ' is-shared-readonly' : ''}`;
    frame.dataset.id = block.id;
    frame.dataset.type = block.type;
    frame.dataset.role = caps.role;

    const fs = getFrameSearch(block.id);
    const shareCount = Number(block.share_count || 0);
    const noteCompleteTitle = isNoteDone
      ? L('Notu tekrar aktife al (tamamlandı işaretini kaldır)', 'Mark note active again')
      : L('Notla işim bitti (tamamlandı olarak işaretle)', 'Done with this note (mark completed)');
    const shareTitle = shareCount > 0
      ? L(`Paylaş (${shareCount} kişiyle paylaşılıyor)`, `Share (shared with ${shareCount})`)
      : L('Bu çerçeveyi başka kullanıcılarla paylaş', 'Share frame with other users');
    const ownerLabel = block.owner_display_name || (block.owner_username ? `@${block.owner_username}` : '');
    const roleIcon = isShared ? getShareRoleIcon(caps.role) : '⠿';
    const roleLabel = isShared ? getShareRoleLabel(caps.role) : '';
    const displayTitle = (block.title || '').trim() || L('Adsız Çerçeve', 'Untitled Frame');

    frame.innerHTML = `
      <div class="block-header">
        <span class="block-icon ${caps.isOwner ? 'grip' : ''}" title="${caps.isOwner ? L('Buradan tutup sürükleyin', 'Drag from here') : escAttr(`${roleLabel} ${L('paylaşılan çerçeve', 'shared frame')}`)}">${roleIcon}</span>
        ${isShared
          ? `<div class="block-title-readonly" title="${escAttr(displayTitle)}">${escAttr(displayTitle)}</div>`
          : `<input class="block-title-input" placeholder="${block.type === 'list' ? L('Görev listesi adı...', "Task list name...") : L('Çerçeve başlığı (isteğe bağlı)...', "Frame title (optional)...")}">`}
        ${isShared && ownerLabel ? `<span class="block-shared-owner role-${escAttr(caps.role)}" title="${escAttr(L('Paylaşan', 'Shared by') + ': @' + (block.owner_username || '') + (block.source_page_title ? ' · ' + block.source_page_title : ''))}">${escAttr(ownerLabel)} · ${escAttr(roleLabel)}</span>` : ''}
        ${isNoteDone ? `<span class="note-completed-stamp" title="${L('Tamamlanma zamanı', 'Completed at')}">✔ ${escAttr(UI.formatDate(block.completed_at || block.updated_at))}</span>` : ''}
        <span class="save-hint">${L('Kaydedildi ✔', 'Saved ✔')}</span>
        ${block.type === 'note' ? '<button type="button" class="note-search-badge hidden" data-action="note-match-next" title="' + L('Sonraki eşleşmeye git', 'Go to next match') + '"></button>' : ''}
        <div class="block-actions">
          <button class="block-btn-action btn-frame-search ${fs.open ? 'active' : ''}" data-action="frame-search" title="${L("Bu çerçevede ara", "Search this frame")}">🔍</button>
          ${block.type === 'note' && caps.canEditNote ? '<button class="block-btn-action btn-format block-format-btn" data-action="block-format" title="' + L('Yazı biçimi (boyut / kalın / italik)', 'Text format (size / bold / italic)') + '">Aa</button>' : ''}
          ${caps.isOwner && block.type === 'list' ? `<button class="block-btn-action btn-columns" data-action="columns" title="${L("Kolon Sayısı (görevler yan yana dizilir)", "Columns (tasks side by side)")}">▦</button>` : ''}
          ${caps.isOwner ? `<button class="block-btn-action btn-color" data-action="color" title="${L("Çerçeve Rengi", "Frame color")}">🎨</button>` : ''}
          ${isShared || shareCount > 0 ? `<button class="block-btn-action btn-history" data-action="block-history" title="${L('Değişiklik tarihçesi', 'Change history')}">🕒</button>` : ''}
          ${caps.isOwner ? `<button class="block-btn-action btn-share ${shareCount > 0 ? 'is-shared' : ''}" data-action="share-block" title="${escAttr(shareTitle)}">👥${shareCount > 0 ? `<span class="block-share-badge">${shareCount}</span>` : ''}</button>` : ''}
          ${caps.isOwner && block.type === 'note' ? `<button class="block-btn-action btn-note-complete ${isNoteDone ? 'completed' : ''}" data-action="toggle-note-complete" aria-pressed="${isNoteDone}" title="${noteCompleteTitle}">✓</button>` : ''}
          ${caps.isOwner ? `<button class="block-btn-action btn-delete" data-action="delete" title="${L("Çerçeveyi Sil", "Delete frame")}">×</button>` : ''}
        </div>
      </div>
      <div class="block-search-bar ${fs.open ? '' : 'hidden'}">
        <input type="text" class="block-search-input" placeholder="${block.type === 'note' ? L('Bu notta ara (Enter: sonraki)...', "Search this note (Enter: next)...") : L('Bu listede ara...', "Search this list...")}" autocomplete="off">
        <span class="block-search-count"></span>
        ${block.type === 'note' ? `
          <button type="button" class="block-search-nav" data-action="note-match-prev" title="${L("Önceki eşleşme (Shift+Enter)", "Previous match (Shift+Enter)")}">‹</button>
          <button type="button" class="block-search-nav" data-action="note-match-next" title="${L("Sonraki eşleşme (Enter)", "Next match (Enter)")}">›</button>
        ` : ''}
        <button type="button" class="block-search-clear" data-action="frame-search-close" title="${L("Aramayı kapat (Esc)", "Close search (Esc)")}">×</button>
      </div>
      ${caps.isOwner ? '<div class="color-palette hidden"></div>' : ''}
      ${block.type === 'note' && caps.canEditNote ? '<div class="block-format-palette hidden"></div>' : ''}
      ${caps.isOwner && block.type === 'list' ? '<div class="columns-palette hidden"></div>' : ''}
      <div class="block-rz rz-n" data-edge="n" title="${L("Üst kenardan boyutlandır", "Resize from top edge")}"></div>
      <div class="block-rz rz-s" data-edge="s" title="${L("Alt kenardan boyutlandır", "Resize from bottom edge")}"></div>
      <div class="block-rz rz-e" data-edge="e" title="${L("Sağ kenardan boyutlandır", "Resize from right edge")}"></div>
      <div class="block-rz rz-w" data-edge="w" title="${L("Sol kenardan boyutlandır", "Resize from left edge")}"></div>
      <div class="block-rz rz-ne" data-edge="ne" title="${L("Köşeden boyutlandır", "Resize from corner")}"></div>
      <div class="block-rz rz-nw" data-edge="nw" title="${L("Köşeden boyutlandır", "Resize from corner")}"></div>
      <div class="block-rz rz-se" data-edge="se" title="${L("Köşeden boyutlandır", "Resize from corner")}"></div>
      <div class="block-rz rz-sw" data-edge="sw" title="${L("Köşeden boyutlandır", "Resize from corner")}"></div>
    `;

    const titleInput = frame.querySelector('.block-title-input');
    if (titleInput) titleInput.value = block.title || '';
    const frameSearchInp = frame.querySelector('.block-search-input');
    if (frameSearchInp) frameSearchInp.value = fs.query || '';

    // Dinamik optimum genişlik + kullanıcı boyutu + renk (paylaşılanlarda yalnızca alıcının yerel boyutu kullanılır)
    const localSize = isShared ? getSharedLocalSize(block.id) : null;
    const initWidth = isShared
      ? (localSize && localSize.width ? localSize.width : GRID.frameW)
      : (block.width ? block.width : GRID.frameW);
    const initHeight = isShared
      ? (localSize && localSize.height ? localSize.height : null)
      : (block.height ? block.height : null);
    frame.style.width = `${initWidth}px`;
    if (initHeight) {
      frame.style.height = `${initHeight}px`;
      frame.classList.add('has-height');
    }
    if (block.color) {
      frame.style.borderLeftColor = block.color;
    }
    if (caps.isOwner) {
      renderColorPalette(frame.querySelector('.color-palette'), block);
      if (block.type === 'list') {
        renderColumnsPalette(frame.querySelector('.columns-palette'), block);
      }
    }

    // Konum: paylaşılan görünümde çakışmaması için düzenli grid; kendi sayfanda kaydedilmiş konum
    const def = defaultPos(index);
    const px = isShared ? def.x : ((block.pos_x !== null && block.pos_x !== undefined) ? block.pos_x : def.x);
    const py = isShared ? def.y : ((block.pos_y !== null && block.pos_y !== undefined) ? block.pos_y : def.y);
    frame.style.left = `${px}px`;
    frame.style.top = `${py}px`;

    if (block.type === 'note') {
      if (caps.canEditNote) {
        const textarea = document.createElement('textarea');
        textarea.className = 'block-note-input';
        textarea.rows = 8;
        textarea.placeholder = L('Bu çerçeve içine notunuzu yazın... (otomatik kaydedilir)', "Write your note here... (saves automatically)");
        textarea.value = block.content || '';
        frame.appendChild(textarea);
        renderBlockFormatPalette(frame.querySelector('.block-format-palette'), block);
      } else {
        const div = document.createElement('div');
        div.className = 'block-note-readonly';
        div.textContent = block.content || '';
        frame.appendChild(div);
        applyBlockFormat(frame, block);
      }
      updateNoteFrameSearchUI(frame, block);
    } else {
      const cols = Math.max(1, Math.min(3, Number(block.columns) || 1));
      const listBody = document.createElement('div');
      listBody.className = 'block-list-body';
      listBody.innerHTML = `
        ${caps.canAddDeleteTasks ? `<div class="add-task-bar"><input class="add-task-input" placeholder="${escAttr(getAddTaskPlaceholder())}" maxlength="200"></div>` : ''}
        <div class="block-tasks cols-${cols}"></div>
      `;
      frame.appendChild(listBody);
      renderBlockTasks(listBody.querySelector('.block-tasks'), block.tasks || [], block.columns, block.id, frame, { caps });
    }

    return frame;
  }

  // Çerçevenin kolon seçici paletini çizer (1 / 2 / 3 kolon)
  function renderColumnsPalette(container, block) {
    if (!container) return;
    const current = Math.max(1, Math.min(3, Number(block.columns) || 1));
    container.innerHTML = `
      <span class="fmt-label">Kolon:</span>
      <button class="col-opt ${current === 1 ? 'active' : ''}" data-action="set-columns" data-cols="1" title="${L("Tek kolon (alt alta)", "One column")}">1</button>
      <button class="col-opt ${current === 2 ? 'active' : ''}" data-action="set-columns" data-cols="2" title="${L("2 kolon (yan yana)", "2 columns")}">2</button>
      <button class="col-opt ${current === 3 ? 'active' : ''}" data-action="set-columns" data-cols="3" title="${L("3 kolon (yan yana)", "3 columns")}">3</button>
    `;
  }

  // Çerçeveye renk paleti (varsayılan + renk seçenekleri) çizer
  function renderColorPalette(container, block) {
    if (!container) return;
    const colors = [
      '#6366f1', // indigo
      '#3b82f6', // mavi
      '#06b6d4', // camgöbeği
      '#10b981', // yeşil
      '#84cc16', // limon
      '#f59e0b', // turuncu
      '#ef4444', // kırmızı
      '#ec4899', // pembe
      '#8b5cf6', // mor
      '#6b7280'  // gri
    ];

    container.innerHTML = '';

    const defaultBtn = document.createElement('button');
    defaultBtn.className = 'color-swatch default-swatch';
    defaultBtn.dataset.action = 'set-color';
    defaultBtn.dataset.color = '';
    defaultBtn.title = L('Varsayılan renk (tip rengi)', "Default color");
    container.appendChild(defaultBtn);

    colors.forEach(c => {
      const swatch = document.createElement('button');
      swatch.className = 'color-swatch';
      swatch.dataset.action = 'set-color';
      swatch.dataset.color = c;
      swatch.style.background = c;
      swatch.title = c;
      if (block.color && block.color.toLowerCase() === c) {
        swatch.classList.add('selected');
      }
      container.appendChild(swatch);
    });
  }

  function renderBlockTasks(container, tasks, columns = 1, blockId = null, frameEl = null, opts = {}) {
    container.innerHTML = '';

    const frame = frameEl || container.closest('.block-frame');
    const resolvedBlockId = blockId !== null ? blockId : (frame ? frame.dataset.id : null);
    const blockObj = state.blocks.find(b => b.id == resolvedBlockId);
    const caps = (opts && opts.caps) ? opts.caps : getBlockCaps(blockObj);
    const isReadOnly = !caps.canEditTasks;
    const fs = resolvedBlockId ? getFrameSearch(resolvedBlockId) : null;
    const localQuery = fs ? (fs.query || '').trim() : '';
    const globalQuery = (state.pageSearch || '').trim();
    const hasSearch = !!(localQuery || globalQuery);
    const filteringByTags = isTagFilterActive();
    const showCompleted = state.tagIncludeCompleted;

    const updateFrameListSearchUI = (visibleCount, totalCount) => {
      if (!frame) return;
      const countEl = frame.querySelector('.block-search-count');
      if (countEl) {
        if (localQuery) {
          countEl.textContent = `${visibleCount} / ${totalCount}`;
          countEl.classList.toggle('zero', visibleCount === 0);
        } else {
          countEl.textContent = '';
          countEl.classList.remove('zero');
        }
      }
      if (globalQuery) {
        const blockObj = state.blocks.find(b => b.id == resolvedBlockId);
        const titleHit = blockObj && trLower(blockObj.title || '').includes(trLower(globalQuery));
        frame.classList.toggle('search-hit-frame', visibleCount > 0 || !!titleHit);
        frame.classList.toggle('search-no-match', visibleCount === 0 && !titleHit);
      } else {
        frame.classList.remove('search-hit-frame', 'search-no-match');
      }
    };

    if (!tasks || tasks.length === 0) {
      updateFrameListSearchUI(0, 0);
      const hint = document.createElement('div');
      hint.className = 'block-tasks-empty';
      hint.textContent = !caps.canAddDeleteTasks
        ? L('Bu listede henüz görev yok.', 'No tasks in this list yet.')
        : L('Bu listede henüz görev yok. Yukarıya yazıp Enter\'a basın.', "No tasks yet. Type above and press Enter.");
      container.appendChild(hint);
      return;
    }

    const visibleTasks = (!showCompleted || filteringByTags || hasSearch)
      ? tasks.filter(t => (
        (showCompleted || !t.is_completed) &&
        (!filteringByTags || taskMatchesTagFilter(t)) &&
        (!globalQuery || taskMatchesText(t, globalQuery)) &&
        (!localQuery || taskMatchesText(t, localQuery))
      ))
      : tasks;

    updateFrameListSearchUI(visibleTasks.length, tasks.length);

    if (visibleTasks.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'block-tasks-empty filtered-empty';
      if (hasSearch && filteringByTags) {
        hint.textContent = L('Seçili etiketler ve aramayla eşleşen görev yok.', "No task matches the selected tags and search.");
      } else if (hasSearch) {
        hint.textContent = L('Aramayla eşleşen görev yok.', "No task matches the search.");
      } else if (filteringByTags) {
        hint.textContent = L('Seçili etiketlerle eşleşen görev yok.', "No task matches the selected tags.");
      } else {
        hint.textContent = L(
          `Tüm görevler tamamlandı (${tasks.length}). Görmek için yukarıdan "✓ Tamamlananlar"ı seçin.`,
          `All ${P(tasks.length, 'task')} completed. Select "✓ Completed" above to view.`
        );
      }
      container.appendChild(hint);
      return;
    }

    // Sıralı ağaç: alt görevler (parent_id kendinden önceki üst görevin ardına) yerleştirilir
    const ordered = orderTasksWithSubtasks(visibleTasks);
    const cols = Math.max(1, Math.min(3, Number(columns) || 1));
    if (cols === 1) {
      ordered.forEach(item => {
        const row = createMiniTaskRow(item.task, item.isSub, { caps });
        if (hasSearch) row.classList.add('search-hit');
        container.appendChild(row);
      });
    } else {
      // Her kolon bağımsız yığın. Üst seviye görevler round-robin dağıtılır;
      // alt görevler DAIMA üstünün sahiplenmiş olduğu kolonda, onun altında durur.
      const colDivs = [];
      for (let i = 0; i < cols; i++) {
        const c = document.createElement('div');
        c.className = 'task-col';
        container.appendChild(c);
        colDivs.push(c);
      }
      let topLevelCount = 0;
      const colOfParent = {}; // üst görev id -> kolon sırası
      ordered.forEach(item => {
        const row = createMiniTaskRow(item.task, item.isSub, { caps });
        if (hasSearch) row.classList.add('search-hit');
        if (item.isSub && colOfParent[item.task.parent_id] !== undefined) {
          colDivs[colOfParent[item.task.parent_id]].appendChild(row);
        } else if (item.isSub) {
          colDivs[topLevelCount % cols].appendChild(row); // üstü filtrede gizlenmiş alt görev
          topLevelCount++;
        } else {
          colOfParent[item.task.id] = topLevelCount % cols;
          colDivs[colOfParent[item.task.id]].appendChild(row);
          topLevelCount++;
        }
      });
    }

    autoGrowTaskInputsBatch(container.querySelectorAll('textarea.mini-task-input'));
  }

  // Çok satırlı görev metinlerini tek geçişte ölçüp boyutlandırır (forced reflow fırtınasını önler)
  function autoGrowTaskInputsBatch(elements) {
    const list = [];
    for (const el of (elements || [])) {
      if (el && el.tagName === 'TEXTAREA' && el.isConnected) {
        list.push(el);
      }
    }
    if (list.length === 0) return;

    for (const el of list) el.style.height = 'auto';
    const heights = list.map(el => el.scrollHeight);
    const maxH = 200;
    for (let i = 0; i < list.length; i++) {
      const h = heights[i];
      if (h > maxH) {
        list[i].style.height = `${maxH}px`;
        list[i].style.overflowY = 'auto';
      } else {
        list[i].style.height = `${h}px`;
        list[i].style.overflowY = 'hidden';
      }
    }
  }

  // Çok satırlı görev metni: yüksekliği içeriğe göre büyüt (taşan yazı alt satıra akar)
  function autoGrowTaskInput(el) {
    autoGrowTaskInputsBatch([el]);
  }

  // Düz görev dizisini ağaç sırasına çevirir:
  // alt görevler (parent_id) kendi üst görevinin hemen ardına eklenir.
  // Filtreleme nedeniyle üstü gizlenmiş alt görevler de görünür kalır.
  function orderTasksWithSubtasks(tasks) {
    const presentIds = new Set(tasks.map(t => t.id));
    const childrenOf = {};
    const orphanSubs = [];
    for (const t of tasks) {
      if (t.parent_id) {
        if (presentIds.has(t.parent_id)) {
          (childrenOf[t.parent_id] = childrenOf[t.parent_id] || []).push(t);
        } else {
          orphanSubs.push(t);
        }
      }
    }
    const out = [];
    for (const t of tasks) {
      if (t.parent_id) continue; // alt görevler üstlerinin ardında işlenir
      out.push({ task: t, isSub: false });
      for (const c of (childrenOf[t.id] || [])) {
        out.push({ task: c, isSub: true });
      }
    }
    for (const orphan of orphanSubs) {
      out.push({ task: orphan, isSub: true });
    }
    return out;
  }

  function createMiniTaskRow(task, isSub = false, opts = {}) {
    const caps = (opts && opts.caps) ? opts.caps : {
      role: 'owner',
      isOwner: true,
      canComment: true,
      canEditTasks: true,
      canAddDeleteTasks: true
    };
    const isReadOnly = !caps.canEditTasks;
    const isCommentOnly = !caps.canEditTasks && caps.canComment;
    const row = document.createElement('div');
    const taskTags = Array.isArray(task.tags) ? task.tags : [];
    const taskNotes = Array.isArray(task.notes) ? task.notes : [];
    const noRowActions = !caps.canEditTasks && !caps.canComment;
    row.className = `mini-task ${isSub ? 'subtask' : ''} ${task.is_completed ? 'completed' : ''} ${isReadOnly ? 'is-readonly' : ''} ${noRowActions ? 'is-no-row-actions' : ''} ${isCommentOnly ? 'is-comment-only' : ''}`;
    row.dataset.id = task.id;

    let actionsHtml = '';
    if (isCommentOnly) {
      actionsHtml = `
        <div class="mini-task-actions">
          <button class="mini-notes-btn ${taskNotes.length ? 'has-notes' : ''}" data-action="task-notes" title="${L("Takip notu ekle / gör", "Add / view notes")}" aria-label="${L("Görev notları", "Task notes")}">💬</button>
        </div>
      `;
    } else if (caps.canEditTasks) {
      actionsHtml = `
        <div class="mini-task-actions">
          <button class="mini-notes-btn ${taskNotes.length ? 'has-notes' : ''}" data-action="task-notes" ${taskNotes.length ? '' : `title="${L("Görev notları / görüşme kayıtları", "Task notes / updates")}"`} aria-label="${L("Görev notları / görüşme kayıtları", "Task notes / updates")}">📝</button>
          <button class="mini-tag-btn ${taskTags.length ? 'has-tags' : ''}" data-action="tags" title="${L("Etiket ekle / düzenle", "Add / edit tags")}">🏷️</button>
          ${caps.canAddDeleteTasks ? `<button class="mini-sub-btn ${isSub ? 'is-sub' : ''}" data-action="add-subtask" title="${L("Alt görev ekle ↳ (ya da satıra yazıp Tab'a basın)", "Add subtask ↳ (or type in a row and press Tab)")}">↳</button>` : ''}
          <button class="mini-format-btn" data-action="format" title="${L('Yazı biçimi (boyut / kalın / italik)', 'Text format (size / bold / italic)')}">Aa</button>
          ${caps.canAddDeleteTasks ? `<button class="mini-delete-btn" data-action="delete" title="${L("Görevi Sil", "Delete task")}">×</button>` : ''}
        </div>
      `;
    }

    row.innerHTML = `
      <div class="mini-task-main">
        ${caps.canEditTasks ? `<span class="mini-drag-handle" title="${L("Sürükleyerek sırayı değiştirin", "Drag to reorder")}">⋮⋮</span>` : ''}
        <button class="mini-check-btn" ${caps.canEditTasks ? 'data-action="toggle"' : 'disabled tabindex="-1"'} title="${!caps.canEditTasks ? L('Salt okunur görev', 'Read-only task') : (task.is_completed ? L('Tiki kaldır (geri al)', "Uncheck (undo)") : L('Tamamlandı işaretle (saat kaydedilir)', "Mark done (time is recorded)"))}">
          <div class="checkbox-circle mini ${task.is_completed ? 'done' : ''}">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
          </div>
        </button>
        ${caps.canEditTasks
          ? `<textarea class="mini-task-input ${task.is_completed ? 'done' : ''}" rows="1" maxlength="2000"></textarea>`
          : `<div class="mini-task-text ${task.is_completed ? 'done' : ''}"></div>`}
        <button type="button" class="mini-notes-pill ${taskNotes.length ? '' : 'hidden'}" data-action="task-notes" aria-label="${L(`${taskNotes.length} takip notu`, `${P(taskNotes.length, 'note')}`)}">📝 ${taskNotes.length}</button>
        <div class="mini-task-tags ${taskTags.length ? '' : 'hidden'}"></div>
        <span class="mini-task-time" title="${L("Tamamlanma Saati", "Completion time")}"></span>
        ${actionsHtml}
      </div>
      ${caps.canEditTasks ? '<div class="mini-format-palette hidden"></div><div class="mini-tag-palette hidden"></div>' : ''}
    `;

    const titleEl = row.querySelector('.mini-task-input, .mini-task-text');
    if (titleEl) {
      if (titleEl.tagName === 'TEXTAREA') titleEl.value = task.title || '';
      else titleEl.textContent = task.title || '';
    }

    if (task.is_completed && task.completed_at) {
      row.querySelector('.mini-task-time').textContent =
        `✔ ${UI.formatDate(task.completed_at)} (${UI.formatRelativeTime(task.completed_at)})`;
    }

    renderMiniTaskTags(row, task, { readOnly: isReadOnly });
    if (caps.canEditTasks) {
      renderFormatPalette(row.querySelector('.mini-format-palette'), task);
    } else {
      applyTaskFormat(row, task);
    }

    return row;
  }

  function renderMiniTaskTags(row, task, opts = {}) {
    if (!row) return;
    const isReadOnly = !!(opts && opts.readOnly) || !!row.classList.contains('is-readonly');
    const tagsWrap = row.querySelector('.mini-task-tags');
    const tagBtn = row.querySelector('.mini-tag-btn');
    const taskTags = Array.isArray(task.tags) ? task.tags : [];

    if (tagBtn) tagBtn.classList.toggle('has-tags', taskTags.length > 0);
    if (!tagsWrap) return;

    tagsWrap.innerHTML = '';
    tagsWrap.classList.toggle('hidden', taskTags.length === 0);

    taskTags.forEach(tg => {
      const isSelected = state.selectedTags.includes(Number(tg.id));
      const chip = document.createElement('span');
      chip.className = `mini-tag-chip ${isSelected ? 'active-filter' : ''}`;
      chip.style.setProperty('--tag-color', tg.color || '#6366f1');
      chip.innerHTML = `
        <button type="button" class="mini-tag-chip-label" data-action="filter-tag" data-tag-id="${tg.id}" title="${L("Bu etikete göre filtrele", "Filter by this tag")}">#${escAttr(tg.name)}</button>
        ${isReadOnly ? '' : `<button type="button" class="mini-tag-remove" data-action="remove-task-tag" data-tag-name="${escAttr(tg.name)}" title="${L("Bu etiketi görevden kaldır", "Remove this tag from task")}">×</button>`}
      `;
      tagsWrap.appendChild(chip);
    });
  }

  function getSuggestedTagsPool(block) {
    if (block && block.is_shared) {
      const map = new Map();
      for (const t of (block.tasks || [])) {
        for (const tg of (t.tags || [])) {
          if (!tg || !tg.name) continue;
          const key = tg.name.toLowerCase();
          if (!map.has(key)) {
            map.set(key, {
              id: Number(tg.id),
              name: tg.name,
              color: tg.color || '#6366f1',
              position: tg.position
            });
          }
        }
      }
      return [...map.values()].sort((a, b) => {
        const pa = Number.isFinite(Number(a.position)) ? Number(a.position) : 999999;
        const pb = Number.isFinite(Number(b.position)) ? Number(b.position) : 999999;
        if (pa !== pb) return pa - pb;
        return a.name.localeCompare(b.name, 'tr');
      });
    }
    return state.tags;
  }

  function renderTagPalette(palette, task, block = null) {
    if (!palette || !task) return;
    const ownerBlock = block || (task.block_id ? state.blocks.find(b => String(b.id) === String(task.block_id)) : null);
    const taskTags = Array.isArray(task.tags) ? task.tags : [];
    const taskTagNamesLower = new Set(taskTags.map(t => t.name.toLowerCase()));
    const suggestions = getSuggestedTagsPool(ownerBlock).filter(t => !taskTagNamesLower.has(t.name.toLowerCase()));

    palette.innerHTML = `
      <div class="tag-palette-header">
        <span class="fmt-label">${L('Görev Etiketleri', 'Task Tags')}</span>
      </div>
      <div class="tag-palette-current">
        ${taskTags.length
          ? taskTags.map(tg => `
              <span class="tag-pal-chip" style="--tag-color: ${escAttr(tg.color || '#6366f1')};">
                #${escAttr(tg.name)}
                <button type="button" class="tag-pal-rm" data-action="remove-task-tag" data-tag-name="${escAttr(tg.name)}" title="${L("Kaldır", "Remove")}">×</button>
              </span>
            `).join('')
          : `<span class="tag-pal-empty">${L('Etiket atanmamış', 'No tags')}</span>`
        }
      </div>
      <div class="tag-palette-input-row">
        <input type="text" class="tag-palette-input" placeholder="${L("Yeni etiket yaz, Enter...", "Type a new tag, Enter...")}" maxlength="40" autocomplete="off">
        <button type="button" class="tag-palette-add-btn" data-action="submit-task-tag">${L('Ekle', 'Add')}</button>
      </div>
      ${suggestions.length ? `
        <div class="tag-palette-suggestions">
          <span class="tag-pal-sug-title">${L('Hızlı ekle:', 'Quick add:')}</span>
          ${suggestions.map(tg => `
            <button type="button" class="tag-pal-sug-btn" data-action="add-existing-tag" data-tag-name="${escAttr(tg.name)}" style="--tag-color: ${escAttr(tg.color || '#6366f1')};">
              + #${escAttr(tg.name)}
            </button>
          `).join('')}
        </div>
      ` : ''}
    `;
  }

  async function updateTaskTags(row, frame, nextTagNames, keepPaletteOpen = false) {
    if (!row || !frame) return;
    const block = state.blocks.find(b => b.id == frame.dataset.id);
    const task = block && (block.tasks || []).find(t => t.id == row.dataset.id);
    if (!task) return;

    try {
      const res = await API.updateTask(task.id, { tags: nextTagNames });
      if (res.task && Array.isArray(res.task.tags)) {
        task.tags = res.task.tags;
      } else if (nextTagNames.length > 0) {
        UI.showToast(L('Sunucu etiket desteği yanıt vermedi. Lütfen sunucuyu yeniden başlatın.', "Tags could not be updated."), 'error');
        return;
      } else {
        task.tags = [];
      }
      if (!(block && block.is_shared)) {
        await loadUserTags();
      }
      renderTagFilterBar();

      // Filtre aktifse ve görev artık filtreye uymuyorsa (veya alt görevleri olan bir üst görevin etiketi değiştiyse) çerçeveyi yeniden çiz
      const hasChildren = !task.parent_id && (block.tasks || []).some(t => String(t.parent_id) === String(task.id));
      if (isTagFilterActive() && (!taskMatchesTagFilter(task) || hasChildren)) {
        renderBlockTasksForFrame(frame, block);
        setSaveHint(frame, L('Etiket güncellendi ✔', "Tag updated ✔"));
        return;
      }

      renderMiniTaskTags(row, task);
      const palette = row.querySelector('.mini-tag-palette');
      if (palette && keepPaletteOpen) {
        renderTagPalette(palette, task, block);
        palette.classList.remove('hidden');
        const inp = palette.querySelector('.tag-palette-input');
        if (inp) inp.focus();
      }
      setSaveHint(frame, L('Etiket kaydedildi ✔', 'Tag saved ✔'));
      updateCanvasHeight();
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  // Mini görev yazısına biçimi uygular (satır yüksekliği içeriğe göre kendiliğinden uyarlanır)
  function applyTaskFormat(row, task) {
    const input = row.querySelector('.mini-task-input, .mini-task-text');
    if (!input) return;

    if (task.font_size) {
      input.style.fontSize = `${task.font_size}px`;
    } else {
      input.style.removeProperty('font-size');
    }
    input.style.fontWeight = task.is_bold ? '700' : '';
    input.style.fontStyle = task.is_italic ? 'italic' : '';

    // Boyut değişince metnin farklı sayıda satıra taşma ihtimali var → textarea ise yeniden ölç
    if (input.tagName === 'TEXTAREA') autoGrowTaskInput(input);

    // Paletteki seçili durumları yansıt
    row.querySelectorAll('.mini-format-palette .fmt-btn').forEach(btn => {
      const fmt = btn.dataset.fmt;
      let active = false;
      if (fmt === 'size') active = Number(btn.dataset.size) === Number(task.font_size);
      else if (fmt === 'bold') active = !!task.is_bold;
      else if (fmt === 'italic') active = !!task.is_italic;
      btn.classList.toggle('active', active);
    });
  }

  // Görev satırı biçim paletini çizer (boyut + B + I)
  function renderFormatPalette(container, task) {
    if (!container) return;
    container.innerHTML = `
      <button class="fmt-btn" data-fmt="size" data-size="12" title="${L("Küçük yazı", "Small text")}">A₂</button>
      <button class="fmt-btn" data-fmt="size" data-size="14" title="${L("Normal yazı", "Normal text")}">A</button>
      <button class="fmt-btn" data-fmt="size" data-size="18" title="${L("Büyük yazı", "Large text")}">A⁺</button>
      <button class="fmt-btn" data-fmt="size" data-size="22" title="${L("Çok büyük yazı", "Extra large text")}">A⁺⁺</button>
      <span class="fmt-sep"></span>
      <button class="fmt-btn" data-fmt="bold" title="${L("Kalın", "Bold")}"><strong>B</strong></button>
      <button class="fmt-btn" data-fmt="italic" title="${L("İtalik", "Italic")}"><em>I</em></button>
    `;

    applyTaskFormat(container.closest('.mini-task'), task);
  }

  // ==========================================
  // Not Çerçevesi Yazı Biçimi (çerçeve başına Aa)
  // ==========================================
  function applyBlockFormat(frame, block) {
    const note = frame.querySelector('.block-note-input, .block-note-readonly');
    if (!note) return;

    if (block.font_size) {
      note.style.fontSize = `${block.font_size}px`;
    } else {
      note.style.removeProperty('font-size');
    }
    note.style.fontWeight = block.is_bold ? '700' : '';
    note.style.fontStyle = block.is_italic ? 'italic' : '';

    // Paletteki seçili durumları yansıt
    frame.querySelectorAll('.block-format-palette .fmt-btn').forEach(btn => {
      const fmt = btn.dataset.fmt;
      let active = false;
      if (fmt === 'size') active = Number(btn.dataset.size) === Number(block.font_size);
      else if (fmt === 'bold') active = !!block.is_bold;
      else if (fmt === 'italic') active = !!block.is_italic;
      btn.classList.toggle('active', active);
    });
  }

  // Not çerçevesi biçim paletini çizer
  function renderBlockFormatPalette(container, block) {
    if (!container) return;
    container.innerHTML = `
      <button class="fmt-btn" data-fmt="size" data-size="12" title="${L("Küçük yazı", "Small text")}">A₂</button>
      <button class="fmt-btn" data-fmt="size" data-size="14" title="${L("Normal yazı", "Normal text")}">A</button>
      <button class="fmt-btn" data-fmt="size" data-size="18" title="${L("Büyük yazı", "Large text")}">A⁺</button>
      <button class="fmt-btn" data-fmt="size" data-size="22" title="${L("Çok büyük yazı", "Extra large text")}">A⁺⁺</button>
      <span class="fmt-sep"></span>
      <button class="fmt-btn" data-fmt="bold" title="${L("Kalın", "Bold")}"><strong>B</strong></button>
      <button class="fmt-btn" data-fmt="italic" title="${L("İtalik", "Italic")}"><em>I</em></button>
      <span class="fmt-sep"></span>
      <button class="fmt-btn fmt-reset" data-fmt="reset" title="${L("Bu çerçevenin biçimini sıfırla", "Reset this frame's format")}">↺ ${L('Sıfırla', 'Reset')}</button>
    `;

    applyBlockFormat(container.closest('.block-frame'), block);
  }

  // ==========================================
  // Sayfa Geneli Yazı Biçimi (tüm görevlere tek tıkla)
  // ==========================================
  function renderFormatAll() {
    if (!els.formatAllPalette) return;
    els.formatAllPalette.innerHTML = `
      <span class="fmt-label">${L('Tüm çerçevelere uygula:', 'Apply to all frames:')}</span>
      <button class="fmt-btn" data-fmt="size" data-size="12" title="${L("Küçük yazı", "Small text")}">A₂</button>
      <button class="fmt-btn" data-fmt="size" data-size="14" title="${L("Normal yazı", "Normal text")}">A</button>
      <button class="fmt-btn" data-fmt="size" data-size="18" title="${L("Büyük yazı", "Large text")}">A⁺</button>
      <button class="fmt-btn" data-fmt="size" data-size="22" title="${L("Çok büyük yazı", "Extra large text")}">A⁺⁺</button>
      <span class="fmt-sep"></span>
      <button class="fmt-btn" data-fmt="bold" title="${L("Tümünü kalın yap / kaldır", "Toggle bold for all")}"><strong>B</strong></button>
      <button class="fmt-btn" data-fmt="italic" title="${L("Tümünü italik yap / kaldır", "Toggle italic for all")}"><em>I</em></button>
      <span class="fmt-sep"></span>
      <button class="fmt-btn fmt-reset" data-fmt="reset" title="${L("Tüm biçimleri kaldır (varsayılana dön)", "Remove all formatting")}">↺ ${L('Sıfırla', 'Reset')}</button>
    `;
  }

  // Dil değişince bekleyen kayıtları yaz, sonra ekranı yeniden çiz
  window.addEventListener('lang:change', async () => {
    const waiting = Object.keys(pendingSaves).map(key => {
      clearTimeout(saveTimers[key]);
      const fn = pendingSaves[key];
      delete pendingSaves[key];
      return fn();
    });
    await Promise.all(waiting);
    renderFormatAll();
    syncSidebarUI();
    if (!API.getToken()) return;
    await loadPages();
    await loadUserTags();
    if (state.activeId) await selectPage(state.activeId);
  });

  function setupFormatAll() {
    if (!els.formatAllBtn || !els.formatAllPalette) return;

    renderFormatAll();

    els.formatAllBtn.addEventListener('click', () => {
      els.formatAllPalette.classList.toggle('hidden');
    });

    els.formatAllPalette.addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      await applyFormatToAll(btn.dataset.fmt, btn.dataset.size);
    });
  }

  // Aktif sayfadaki TÜM görevlere VE not çerçevelerine biçim uygular
  async function applyFormatToAll(fmt, sizeValue) {
    const tasks = [];
    const notes = [];
    state.blocks.forEach(b => {
      (b.tasks || []).forEach(t => tasks.push(t));
      if (b.type === 'note') notes.push(b);
    });

    if (!tasks.length && !notes.length) {
      UI.showToast(L('Bu sayfada görev veya not çerçevesi bulunmuyor.', "This page has no tasks or note frames."), 'info');
      return;
    }

    const count = tasks.length + notes.length;

    try {
      if (fmt === 'reset') {
        await Promise.all(tasks.map(t => API.updateTask(t.id, { font_size: null, is_bold: 0, is_italic: 0 })));
        await Promise.all(notes.map(b => API.updateBlock(b.id, { font_size: null, is_bold: 0, is_italic: 0 })));
        UI.showToast(L(`Sayfadaki ${count} öğenin biçimi sıfırlandı. ↺`, `Formatting reset for ${P(count, 'item')}. ↺`), 'success');
      } else if (fmt === 'size') {
        const size = Number(sizeValue);
        // Tümü zaten bu boyuttaysa varsayılana dön
        const allSame = [...tasks.map(t => Number(t.font_size)), ...notes.map(b => Number(b.font_size))]
          .every(v => v === size);
        const fs = allSame ? null : size;
        await Promise.all(tasks.map(t => API.updateTask(t.id, { font_size: fs })));
        await Promise.all(notes.map(b => API.updateBlock(b.id, { font_size: fs })));
        UI.showToast(fs ? L(`Sayfadaki tüm yazılar ${fs}px yapıldı. 🅰`, `All text on this page set to ${fs}px. 🅰`) : L('Yazı boyutu varsayılana döndürüldü.', "Text size reset to default."), 'success');
      } else {
        const flag = fmt === 'bold' ? 'is_bold' : 'is_italic';
        const turnOn = [...tasks, ...notes].some(x => !x[flag]); // biri bile kapalıysa hepsini aç
        await Promise.all(tasks.map(t => API.updateTask(t.id, { [flag]: turnOn ? 1 : 0 })));
        await Promise.all(notes.map(b => API.updateBlock(b.id, { [flag]: turnOn ? 1 : 0 })));
        UI.showToast(
          turnOn
            ? L(`Sayfadaki tüm yazılar ${fmt === 'bold' ? 'kalın' : 'italik'} yapıldı. 🅰`, `All text on this page set to ${fmt === 'bold' ? 'bold' : 'italic'}. 🅰`)
            : L(`${fmt === 'bold' ? 'Kalın' : 'İtalik'} tüm yazılardan kaldırıldı.`, `${fmt === 'bold' ? 'Bold' : 'Italic'} removed from all text.`),
          'success'
        );
      }

      els.formatAllPalette.classList.add('hidden');
      await selectPage(state.activeId);
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  // ==========================================
  // Serbest Sürükle-Bırak (Pointer Events, mobil + masaüstü)
  // ==========================================
  function setupDragAndDrop() {
    let dragCtx = null;

    els.blocksList.addEventListener('pointerdown', (e) => {
      const header = e.target.closest('.block-header');
      if (!header) return;
      // Kutu içindeki buton/input'lardan sürüklemeyi başlatma
      if (e.target.closest('input, button, textarea')) return;

      const frame = header.closest('.block-frame');
      if (!frame || frame.classList.contains('is-shared-frame')) return;

      e.preventDefault();
      try { header.setPointerCapture(e.pointerId); } catch (_) { /* yoksay */ }

      dragCtx = {
        frame,
        blockId: frame.dataset.id,
        grabX: (e.clientX - els.blocksList.getBoundingClientRect().left + els.blocksList.scrollLeft) - frame.offsetLeft,
        grabY: (e.clientY - els.blocksList.getBoundingClientRect().top + els.blocksList.scrollTop) - frame.offsetTop
      };
      header.classList.add('dragging');
      frame.classList.add('dragging');
    });

    window.addEventListener('pointermove', (e) => {
      if (!dragCtx) return;
      const rect = els.blocksList.getBoundingClientRect();
      let x = e.clientX - rect.left + els.blocksList.scrollLeft - dragCtx.grabX;
      let y = e.clientY - rect.top + els.blocksList.scrollTop - dragCtx.grabY;

      x = Math.max(0, x);
      y = Math.max(0, y);

      dragCtx.frame.style.left = `${x}px`;
      dragCtx.frame.style.top = `${y}px`;
    });

    async function endDrag(e) {
      if (!dragCtx) return;
      const { frame, blockId } = dragCtx;
      const header = frame.querySelector('.block-header');
      header.classList.remove('dragging');
      frame.classList.remove('dragging');
      dragCtx = null;

      const x = Math.round(parseFloat(frame.style.left)) || 0;
      const y = Math.round(parseFloat(frame.style.top)) || 0;

      const block = state.blocks.find(b => b.id == blockId);
      if (block) {
        block.pos_x = x;
        block.pos_y = y;
      }

      try {
        await API.updateBlock(blockId, { pos_x: x, pos_y: y });
        setSaveHint(frame, L('Konum kaydedildi ✔', 'Position saved ✔'));
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
      updateCanvasHeight();
    }

    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  // ==========================================
  // Görev Sürükle-Bırak Sıralama (Tek/Çok Kolon & Çerçeveler Arası)
  // ==========================================
  function setupTaskDragAndDrop() {
    let ctx = null;

    function clearDropIndicators() {
      els.blocksList.querySelectorAll('.mini-task.drop-before, .mini-task.drop-after, .mini-task.drop-inside').forEach(el => {
        el.classList.remove('drop-before', 'drop-after', 'drop-inside');
        delete el.dataset.dropHint;
      });
      els.blocksList.querySelectorAll('.block-frame.task-drop-target').forEach(el => {
        el.classList.remove('task-drop-target');
      });
      els.blocksList.querySelectorAll('.block-tasks.drop-into-empty').forEach(el => {
        el.classList.remove('drop-into-empty');
      });
    }

    function cleanupDrag() {
      if (!ctx) return;
      clearDropIndicators();
      if (ctx.ghost && ctx.ghost.parentNode) ctx.ghost.remove();
      els.blocksList.querySelectorAll('.mini-task.is-dragging').forEach(el => {
        el.classList.remove('is-dragging');
      });
      document.body.classList.remove('task-dragging');
      ctx = null;
    }

    function findListFrameAt(clientX, clientY) {
      const frames = [...els.blocksList.querySelectorAll('.block-frame[data-type="list"]')];
      let matched = null;
      for (const f of frames) {
        const r = f.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          matched = f; // üst üste binen varsa DOM'da üstte olanı seç
        }
      }
      return matched;
    }

    function findDropTarget(frame, clientX, clientY, movingIdSet, isCompletedGroup, canNest = false) {
      const block = state.blocks.find(b => b.id == frame.dataset.id);
      if (!block) return null;
      const taskById = new Map((block.tasks || []).map(t => [String(t.id), t]));
      const rows = [...frame.querySelectorAll('.mini-task:not(.pending)')].filter(r => {
        const id = String(r.dataset.id);
        if (movingIdSet.has(id)) return false;
        const t = taskById.get(id);
        if (!t) return false;
        return Boolean(t.is_completed) === Boolean(isCompletedGroup);
      });

      if (rows.length === 0) {
        return { frame, block, row: null, taskId: null, pos: 'end' };
      }

      // Çok kolonlu düzende önce yatay olarak imlecin bulunduğu kolondaki satırları önceliklendir
      const sameColRows = rows.filter(r => {
        const rect = r.getBoundingClientRect();
        return clientX >= rect.left - 12 && clientX <= rect.right + 12;
      });
      const pool = sameColRows.length > 0 ? sameColRows : rows;

      let bestRow = null;
      let bestDist = Infinity;
      for (const r of pool) {
        const rect = r.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = sameColRows.length > 0 ? 0 : (clientX - cx);
        const dy = clientY - cy;
        const dist = dx * dx + dy * dy;
        if (dist < bestDist) {
          bestDist = dist;
          bestRow = r;
        }
      }

      if (!bestRow) return null;
      const rect = bestRow.getBoundingClientRect();
      let pos;
      // Sürüklenen görevin kendi alt görevleri yoksa orta %50 bölgeye bırakıldığında ALT GÖREV olur
      if (canNest && clientY >= rect.top && clientY <= rect.bottom) {
        const relY = (clientY - rect.top) / Math.max(1, rect.height);
        if (relY < 0.25) pos = 'before';
        else if (relY > 0.75) pos = 'after';
        else pos = 'inside';
      } else {
        pos = clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      }
      return { frame, block, row: bestRow, taskId: String(bestRow.dataset.id), pos };
    }

    els.blocksList.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('.mini-drag-handle');
      if (!handle) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const row = handle.closest('.mini-task');
      const frame = handle.closest('.block-frame[data-type="list"]');
      if (!row || !frame || row.classList.contains('pending')) return;

      const sourceBlock = state.blocks.find(b => b.id == frame.dataset.id);
      if (!sourceBlock || !getBlockCaps(sourceBlock).canEditTasks) return;
      const task = (sourceBlock.tasks || []).find(t => t.id == row.dataset.id);
      if (!task) return;

      e.preventDefault();
      e.stopPropagation();
      closeAllPalettes();

      // Üst görev sürükleniyorsa kendi alt görevlerini de beraberinde paketle
      const children = !task.parent_id
        ? (sourceBlock.tasks || []).filter(t => String(t.parent_id) === String(task.id))
        : [];
      const movingTasks = [task, ...children];
      const movingIdSet = new Set(movingTasks.map(t => String(t.id)));

      ctx = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        task,
        movingTasks,
        movingIdSet,
        sourceFrame: frame,
        sourceBlock,
        ghost: null,
        dropTarget: null
      };
    });

    window.addEventListener('pointermove', (e) => {
      if (!ctx) return;

      if (!ctx.active) {
        const dx = e.clientX - ctx.startX;
        const dy = e.clientY - ctx.startY;
        if (Math.hypot(dx, dy) < 4) return;

        ctx.active = true;
        document.body.classList.add('task-dragging');

        // Sürüklenen satır (ve varsa alt görevleri) yer tutucu görünümüne geçsin
        ctx.movingIdSet.forEach(id => {
          const el = ctx.sourceFrame.querySelector(`.mini-task[data-id="${id}"]`);
          if (el) el.classList.add('is-dragging');
        });

        // Yüzen önizleme kartı (ghost)
        const ghost = document.createElement('div');
        ghost.className = 'task-drag-ghost';
        const extraSubs = ctx.movingTasks.length - 1;
        ghost.innerHTML = `
          <span class="ghost-grip">⋮⋮</span>
          <span class="ghost-title">${escAttr(ctx.task.title || '')}</span>
          ${extraSubs > 0 ? `<span class="ghost-subs">+${extraSubs} alt</span>` : ''}
        `;
        document.body.appendChild(ghost);
        ctx.ghost = ghost;
      }

      if (ctx.ghost) {
        ctx.ghost.style.transform = `translate3d(${e.clientX + 14}px, ${e.clientY - 18}px, 0)`;
      }

      clearDropIndicators();
      const targetFrame = findListFrameAt(e.clientX, e.clientY);
      if (!targetFrame) {
        ctx.dropTarget = null;
        return;
      }
      // Shared editors/full-control users can only reorder within the same frame
      if (!getBlockCaps(ctx.sourceBlock).isOwner && targetFrame !== ctx.sourceFrame) {
        ctx.dropTarget = null;
        return;
      }

      // Liste kenarına yaklaşıldığında otomatik kaydır
      const listEl = targetFrame.querySelector('.block-tasks');
      if (listEl) {
        const lr = listEl.getBoundingClientRect();
        if (e.clientY < lr.top + 28) listEl.scrollTop -= 12;
        else if (e.clientY > lr.bottom - 28) listEl.scrollTop += 12;
      }

      if (targetFrame !== ctx.sourceFrame) {
        targetFrame.classList.add('task-drop-target');
      }

      const canNest = ctx.movingTasks.length === 1;
      const target = findDropTarget(targetFrame, e.clientX, e.clientY, ctx.movingIdSet, ctx.task.is_completed, canNest);
      ctx.dropTarget = target;
      if (ctx.ghost) ctx.ghost.classList.toggle('nesting', !!(target && target.pos === 'inside'));
      if (target && target.row) {
        if (target.pos === 'inside') {
          target.row.classList.add('drop-inside');
          target.row.dataset.dropHint = L('↳ Alt görev yap', '↳ Make subtask');
        } else {
          target.row.classList.add(target.pos === 'before' ? 'drop-before' : 'drop-after');
        }
      } else if (target && listEl) {
        listEl.classList.add('drop-into-empty');
      }
    });

    async function finishTaskDrag() {
      if (!ctx) return;
      const drag = ctx;
      const wasActive = drag.active;
      const target = drag.dropTarget;
      cleanupDrag();

      if (!wasActive || !target || !target.block) return;

      const sourceBlock = drag.sourceBlock;
      const targetBlock = target.block;
      const isCrossFrame = String(sourceBlock.id) !== String(targetBlock.id);
      const draggedTask = drag.task;
      const origParentId = draggedTask.parent_id ? Number(draggedTask.parent_id) : null;

      // Eski diziyi yedekle (hata olursa geri döneriz)
      const prevSourceTasks = [...(sourceBlock.tasks || [])];
      const prevTargetTasks = isCrossFrame ? [...(targetBlock.tasks || [])] : prevSourceTasks;

      // 1) Kaynak listeden sürüklenen öğeleri çıkar
      sourceBlock.tasks = (sourceBlock.tasks || []).filter(t => !drag.movingIdSet.has(String(t.id)));
      const nextTargetList = isCrossFrame ? [...(targetBlock.tasks || [])] : [...sourceBlock.tasks];

      // 2) Hedef konuma göre parent_id ilişkisini belirle (üzerine bırakma = alt görev yap!)
      const targetTaskObj = target.taskId
        ? nextTargetList.find(t => String(t.id) === String(target.taskId))
        : null;
      let nextParentId = origParentId;
      let parentChanged = false;

      if (target.pos === 'inside' && targetTaskObj && drag.movingTasks.length === 1) {
        // Başka bir görevin üzerine bırakıldı → onun (veya üst görevinin) ALT GÖREVİ yap
        nextParentId = targetTaskObj.parent_id ? Number(targetTaskObj.parent_id) : Number(targetTaskObj.id);
        if (nextParentId !== origParentId) {
          draggedTask.parent_id = nextParentId;
          parentChanged = true;
        }
      } else if (origParentId !== null) {
        if (targetTaskObj && targetTaskObj.parent_id) {
          // Başka bir alt görevin yanına bırakıldı → aynı üst görevin altına bağlan
          nextParentId = Number(targetTaskObj.parent_id);
        } else if (targetTaskObj && target.pos === 'after' && Number(targetTaskObj.id) === origParentId && !isCrossFrame) {
          // Kendi üst görevinin hemen altına bırakıldı → üst görevine bağlı ilk alt görev olarak kal
          nextParentId = origParentId;
        } else {
          // Üst seviye bir görevin üstüne/yanına veya başka çerçeveye bırakıldı → üst seviye görev olsun
          nextParentId = null;
        }
        if (nextParentId !== origParentId) {
          draggedTask.parent_id = nextParentId;
          parentChanged = true;
        }
      }

      // 3) Hedef listede doğru konuma yerleştir
      let insertIdx = nextTargetList.length;
      if (target.taskId) {
        const idx = nextTargetList.findIndex(t => String(t.id) === String(target.taskId));
        if (idx >= 0) {
          if (target.pos === 'inside') {
            // Hedef üst görevin (ve mevcut alt görevlerinin) hemen ardına ekle
            insertIdx = idx + 1;
            const groupParentId = nextParentId;
            while (
              insertIdx < nextTargetList.length &&
              String(nextTargetList[insertIdx].parent_id) === String(groupParentId)
            ) {
              insertIdx++;
            }
          } else {
            insertIdx = target.pos === 'before' ? idx : idx + 1;
            // Üst seviye bir görevi başka bir üst görevin ALTINA bırakırken, o üst görevin alt görevlerini bölme
            if (target.pos === 'after' && !draggedTask.parent_id) {
              const anchorTask = nextTargetList[idx];
              if (anchorTask && !anchorTask.parent_id) {
                while (
                  insertIdx < nextTargetList.length &&
                  String(nextTargetList[insertIdx].parent_id) === String(anchorTask.id)
                ) {
                  insertIdx++;
                }
              }
            }
          }
        }
      } else {
        // Boş grup: aktif görevleri tamamlananların önüne koy
        if (!draggedTask.is_completed) {
          const firstDone = nextTargetList.findIndex(t => t.is_completed);
          insertIdx = firstDone >= 0 ? firstDone : nextTargetList.length;
        }
      }

      drag.movingTasks.forEach(t => { t.block_id = Number(targetBlock.id); });
      nextTargetList.splice(insertIdx, 0, ...drag.movingTasks);

      // Position alanlarını senkronize et
      nextTargetList.forEach((t, i) => { t.position = i; });
      targetBlock.tasks = nextTargetList;
      if (isCrossFrame) {
        sourceBlock.tasks.forEach((t, i) => { t.position = i; });
      }

      // 4) Ekranda anında güncelle (sıfır gecikme)
      renderBlockTasksForFrame(target.frame, targetBlock);
      if (isCrossFrame) {
        renderBlockTasksForFrame(drag.sourceFrame, sourceBlock);
      }

      // 5) Veritabanına kalıcı olarak kaydet
      try {
        const payload = {
          block_id: Number(targetBlock.id),
          order: targetBlock.tasks.map(t => t.id),
          moved_task_id: Number(draggedTask.id)
        };
        if (parentChanged) payload.parent_id = nextParentId;

        await API.reorderTasks(payload);
        if (isCrossFrame && sourceBlock.tasks.length > 0) {
          await API.reorderTasks({
            block_id: Number(sourceBlock.id),
            order: sourceBlock.tasks.map(t => t.id)
          });
        }
        setSaveHint(
          target.frame,
          target.pos === 'inside'
            ? L('Alt görev yapıldı ↳', 'Made a subtask ↳')
            : (isCrossFrame ? L('Listeye taşındı ✔', "Moved to list ✔") : L('Sıra kaydedildi ✔', "Order saved ✔"))
        );
      } catch (err) {
        // Hata olursa eski diziyi geri yükle
        sourceBlock.tasks = prevSourceTasks;
        if (isCrossFrame) targetBlock.tasks = prevTargetTasks;
        draggedTask.parent_id = origParentId;
        renderBlockTasksForFrame(drag.sourceFrame, sourceBlock);
        if (isCrossFrame) renderBlockTasksForFrame(target.frame, targetBlock);
        UI.showToast(err.message, 'error');
      }
    }

    window.addEventListener('pointerup', finishTaskDrag);
    window.addEventListener('pointercancel', cleanupDrag);
  }

  // ==========================================
  // Boyutlandırma (4 kenar + 4 köşe)
  // ==========================================
  function setupResize() {
    let rz = null;

    els.blocksList.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('.block-rz');
      if (!handle) return;
      const frame = handle.closest('.block-frame');
      if (!frame) return;

      e.preventDefault();
      e.stopPropagation();
      try { handle.setPointerCapture(e.pointerId); } catch (_) { /* yoksay */ }

      const edge = handle.dataset.edge;
      const verticalResize = edge.includes('n') || edge.includes('s');

      rz = {
        frame,
        blockId: frame.dataset.id,
        edge,
        verticalResize,
        sx: e.clientX,
        sy: e.clientY,
        sl: parseInt(frame.style.left, 10) || 0,
        st: parseInt(frame.style.top, 10) || 0,
        sw: frame.offsetWidth,
        sh: frame.offsetHeight
      };
      if (verticalResize) {
        frame.style.maxHeight = '';
        frame.style.height = `${rz.sh}px`;
        frame.classList.add('has-height');
      }
      frame.classList.add('resizing');
    });

    window.addEventListener('pointermove', (e) => {
      if (!rz) return;
      const dx = e.clientX - rz.sx;
      const dy = e.clientY - rz.sy;
      const edge = rz.edge;

      let left = rz.sl, top = rz.st, width = rz.sw, height = rz.sh;

      // Kenar/köşeye göre genişlik-yükseklik ve konumu güncelle
      if (edge.includes('e')) width = rz.sw + dx;
      if (edge.includes('s')) height = rz.sh + dy;
      if (edge.includes('w')) {
        width = rz.sw - dx;
        left = rz.sl + (rz.sw - width);
        if (left < 0) { // tuvalin soluna taşma
          width += left;
          left = 0;
        }
      }
      if (edge.includes('n')) {
        height = rz.sh - dy;
        top = rz.st + (rz.sh - height);
        if (top < 0) { // tuvalin üstüne taşma
          height += top;
          top = 0;
        }
      }

      width = Math.round(Math.max(240, Math.min(2400, width)));
      height = Math.round(Math.max(110, Math.min(3000, height)));

      rz.frame.style.left = `${Math.round(left)}px`;
      rz.frame.style.top = `${Math.round(top)}px`;
      rz.frame.style.width = `${width}px`;
      if (rz.verticalResize) {
        rz.frame.style.height = `${height}px`;
      }
    });

    async function endResize() {
      if (!rz) return;
      const { frame, blockId, verticalResize } = rz;
      frame.classList.remove('resizing');
      rz = null;

      const left = Math.round(parseFloat(frame.style.left)) || 0;
      const top = Math.round(parseFloat(frame.style.top)) || 0;
      const w = Math.round(parseFloat(frame.style.width)) || null;
      const block = state.blocks.find(b => b.id == blockId);
      const isSharedFrame = frame.classList.contains('is-shared-frame') || !!(block && block.is_shared);

      if (isSharedFrame) {
        const prevLocal = getSharedLocalSize(blockId);
        const h = verticalResize
          ? (Math.round(parseFloat(frame.style.height)) || null)
          : (prevLocal && prevLocal.height ? prevLocal.height : null);

        frame.classList.toggle('has-height', !!h);
        autoGrowTaskInputsBatch(frame.querySelectorAll('textarea.mini-task-input'));
        setSharedLocalSize(blockId, { width: w, height: h });
        setSaveHint(frame, L('Boyut bu ekranda kaydedildi ✔', 'Size saved locally ✔'));
        updateCanvasHeight();
        return;
      }

      const h = verticalResize
        ? (Math.round(parseFloat(frame.style.height)) || null)
        : (block ? (block.height || null) : null);

      frame.classList.toggle('has-height', !!h);
      autoGrowTaskInputsBatch(frame.querySelectorAll('textarea.mini-task-input'));

      if (block) {
        block.pos_x = left;
        block.pos_y = top;
        block.width = w;
        block.height = h;
      }

      try {
        // Sol/üst kenarlardan boyutlandırma konumu da değiştirir → pos_x/pos_y ile birlikte kaydet
        await API.updateBlock(blockId, { pos_x: left, pos_y: top, width: w, height: h });
        setSaveHint(frame, L('Boyut kaydedildi ✔', 'Size saved ✔'));
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
      updateCanvasHeight();
    }

    window.addEventListener('pointerup', endResize);
    window.addEventListener('pointercancel', endResize);
  }

  // ==========================================
  // Olay Dinleyicileri
  // ==========================================
  function setupEditorEvents() {
    // Sayfa başlığını otomatik kaydet
    els.pageTitleInput.addEventListener('input', () => {
      const value = els.pageTitleInput.value.trim();
      const id = state.activeId;
      if (!id) return;
      if (els.headerActivePage) {
        els.headerActivePage.textContent = value || L('Yeni Sayfa', "New Page");
      }
      debounce(`page_${id}`, async () => {
        try {
          await API.updatePage(id, { title: value || L('Yeni Sayfa', "New Page") });
          const page = state.pages.find(p => p.id == id);
          if (page) page.title = value || L('Yeni Sayfa', "New Page");
          renderTabs();
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
      });
    });

    // ⤢ Akıllı Tam Genişlik Masonry Otomatik Diz (hem üst bar hem sol menü)
    async function autoArrangeFrames() {
      const visibleBlocks = state.blocks.filter(isBlockVisible);
      if (!state.activeId || visibleBlocks.length === 0) return;

      try {
        const canvasW = els.blocksList.clientWidth || 1000;
        const margin = GRID.margin;
        const gap = GRID.gap;
        const usable = Math.max(260, canvasW - margin * 2);

        const maxCols = canvasW >= 1320 ? 3 : (canvasW >= 720 ? 2 : 1);
        const cols = Math.max(1, Math.min(visibleBlocks.length, maxCols));
        const colW = Math.max(260, Math.min(1600, Math.floor((usable - gap * (cols - 1)) / cols)));
        const colY = new Array(cols).fill(margin);

        for (const block of visibleBlocks) {
          // En kısa sütunu seç (Masonry) → kısa çerçevelerin altında boşluk kalmaz
          let bestCol = 0;
          for (let c = 1; c < cols; c++) {
            if (colY[c] < colY[bestCol]) bestCol = c;
          }

          const frame = els.blocksList.querySelector(`.block-frame[data-id="${block.id}"]`);
          let measuredH = Number(block.height) || 260;
          if (frame) {
            frame.style.width = `${colW}px`;
            if (block.type === 'list') {
              frame.style.height = '';
              frame.style.maxHeight = '';
              frame.querySelectorAll('textarea.mini-task-input').forEach(autoGrowTaskInput);
            }
            measuredH = frame.offsetHeight || measuredH;
          }

          block.width = colW;
          block.pos_x = margin + bestCol * (colW + gap);
          block.pos_y = colY[bestCol];
          if (block.type === 'list') {
            block.height = null; // Kısa listeler içeriğe tam otursun
          }

          colY[bestCol] += measuredH + gap;
        }

        await Promise.all(visibleBlocks.map(block => API.updateBlock(block.id, {
          pos_x: block.pos_x,
          pos_y: block.pos_y,
          width: block.width,
          height: block.type === 'list' ? null : (block.height || null)
        })));

        renderBlocks();
        UI.showToast(L('Çerçeveler ekrana sığdırıldı. ⤢', "Frames fitted to screen. ⤢"), 'success');
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    }

    els.autoArrangeBtn.addEventListener('click', autoArrangeFrames);
    if (els.headerArrangeBtn) {
      els.headerArrangeBtn.addEventListener('click', autoArrangeFrames);
    }

    // Aktif sayfayı Excel raporu (.xlsx) olarak indir — her çerçeve ayrı sekme
    if (els.exportExcelBtn) {
      els.exportExcelBtn.addEventListener('click', async () => {
        if (!state.activeId) return;
        if (state.blocks.length === 0) {
          UI.showToast(L('Bu sayfada dışa aktarılacak çerçeve yok.', 'No frames to export on this page.'), 'info');
          return;
        }
        els.exportExcelBtn.disabled = true;
        try {
          const title = (state.activePage && state.activePage.title) || L('SelfNote', 'SelfNote');
          await API.downloadPageExcel(state.activeId, title);
          UI.showToast(L('Excel raporu indirildi! 📊', 'Excel report downloaded! 📊'), 'success');
        } catch (err) {
          UI.showToast(err.message, 'error');
        } finally {
          els.exportExcelBtn.disabled = false;
        }
      });
    }

    // Sayfa Sil (önce "Emin misin?" onay popup'ı + ardından Geri Al bildirimi)
    els.pageDeleteBtn.addEventListener('click', async () => {
      if (!state.activeId) return;

      const pageTitle = (state.activePage && state.activePage.title) || els.pageTitleInput.value || L('Yeni Sayfa', "New Page");
      const frameCount = state.blocks.length;
      const confirmed = await UI.confirmAction({
        title: L('Sayfayı Sil', "Delete Page"),
        message: frameCount > 0
          ? L(`"${pageTitle}" sayfasını ve içindeki ${frameCount} çerçeveyi silmek istediğinizden emin misiniz?`, `Delete page "${pageTitle}" and its ${P(frameCount, 'frame')}?`)
          : L(`"${pageTitle}" sayfasını silmek istediğinizden emin misiniz?`, `Delete page "${pageTitle}"?`),
        confirmText: L('Evet, Sayfayı Sil', "Yes, Delete Page")
      });
      if (!confirmed) return;

      const pageData = {
        title: pageTitle,
        blocks: JSON.parse(JSON.stringify(state.blocks))
      };

      try {
        await API.deletePage(state.activeId);
        UI.showToast(L('Sayfa silindi.', "Page deleted."), 'info', {
          action: {
            label: L('↩ Geri Al', "↩ Undo"),
            handler: async () => {
              try {
                const res = await API.restorePage(pageData);
                await start();
                await selectPage(res.page.id);
                UI.showToast(L('Sayfa geri alındı. ✔', "Page restored. ✔"), 'success');
              } catch (err) {
                UI.showToast(err.message, 'error');
              }
            }
          }
        });

        state.activeId = null;
        localStorage.removeItem(ACTIVE_PAGE_KEY);
        await loadPages();
        restoreActivePage();
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    });

    // Çerçeve ekleme butonları
    els.addNoteFrameBtn.addEventListener('click', () => addFrame('note'));
    els.addListFrameBtn.addEventListener('click', () => addFrame('list'));

    // Sayfa sekmeleri (delegation)
    els.pageTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('button');
      if (!tab) return;

      if (tab.dataset.action === 'new-page') {
        newPage();
      } else if (tab.dataset.action === 'shared-view') {
        selectSharedView();
        if (state.sidebarOverlayOpen) closeSidebarOverlay();
      } else if (tab.dataset.pageId) {
        selectPage(tab.dataset.pageId);
        if (state.sidebarOverlayOpen) closeSidebarOverlay();
      }
    });

    // Tıklanan tek bir görev satırını aktif yap (aksiyon barı sadece o satırda açılır)
    function setActiveTaskRow(targetRow) {
      els.blocksList.querySelectorAll('.mini-task.is-active').forEach(r => {
        if (r !== targetRow) r.classList.remove('is-active');
      });
      if (targetRow && !targetRow.classList.contains('pending') && !targetRow.classList.contains('is-no-row-actions')) {
        targetRow.classList.add('is-active');
      }
    }

    els.blocksList.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.mini-task-tags, .mini-notes-pill, .mini-check-btn')) {
        return;
      }
      const row = e.target.closest('.mini-task:not(.pending)');
      if (row) {
        setActiveTaskRow(row);
      } else if (!e.target.closest('.mini-tag-palette, .mini-format-palette')) {
        setActiveTaskRow(null);
      }
    });

    els.blocksList.addEventListener('focusin', (e) => {
      if (e.target.closest('.mini-task-tags, .mini-notes-pill, .mini-check-btn')) {
        return;
      }
      const row = e.target.closest('.mini-task:not(.pending)');
      if (row) setActiveTaskRow(row);
    });

    document.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.mini-task') || e.target.closest('.modal-overlay')) return;
      setActiveTaskRow(null);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const anyModalOpen = document.querySelector('.modal-overlay:not(.hidden)');
      if (!anyModalOpen) setActiveTaskRow(null);
    });

    // Palet dışına tıklanınca açık renk/biçim paletlerini kapat
    // (paletin İÇİNE yapılan tıklamalar kapatmamalı — aksi halde palet açılır açılmaz kaybolur!)
    document.addEventListener('click', (e) => {
      if (e.target.closest('.block-actions') || e.target.closest('.color-palette')) return;
      if (e.target.closest('.mini-format-btn') || e.target.closest('.mini-format-palette')) return;
      if (e.target.closest('.mini-tag-btn') || e.target.closest('.mini-tag-palette')) return;
      if (e.target.closest('.block-format-btn') || e.target.closest('.block-format-palette')) return;
      if (e.target.closest('.columns-palette')) return;
      if (els.formatAllWrap && els.formatAllWrap.contains(e.target)) return;

      els.blocksList.querySelectorAll('.color-palette:not(.hidden)').forEach(p => p.classList.add('hidden'));
      els.blocksList.querySelectorAll('.mini-format-palette:not(.hidden)').forEach(p => p.classList.add('hidden'));
      els.blocksList.querySelectorAll('.mini-tag-palette:not(.hidden)').forEach(p => p.classList.add('hidden'));
      els.blocksList.querySelectorAll('.block-format-palette:not(.hidden)').forEach(p => p.classList.add('hidden'));
      els.blocksList.querySelectorAll('.columns-palette:not(.hidden)').forEach(p => p.classList.add('hidden'));
      if (els.formatAllPalette) els.formatAllPalette.classList.add('hidden');
    });

    // Blok içi yazma olayları (otomatik kayıt + çerçeve içi canlı arama)
    els.blocksList.addEventListener('input', (e) => {
      const frame = e.target.closest('.block-frame');
      if (!frame) return;
      const blockId = frame.dataset.id;

      // Çerçeve içi arama kutusu
      if (e.target.classList.contains('block-search-input')) {
        const block = state.blocks.find(b => b.id == blockId);
        const fs = getFrameSearch(blockId);
        fs.query = e.target.value;
        fs.matchIndex = -1;
        if (block && block.type === 'list') {
          renderBlockTasksForFrame(frame, block);
        } else if (block && block.type === 'note') {
          updateNoteFrameSearchUI(frame, block);
        }
        return;
      }

      const block = state.blocks.find(b => b.id == blockId);
      const caps = getBlockCaps(block);

      if (e.target.classList.contains('block-title-input')) {
        if (!caps.isOwner) return;
        if (block) block.title = e.target.value;
        setSaveHint(frame, 'Kaydediliyor...');
        debounce(`block_${blockId}`, async () => {
          try {
            await API.updateBlock(blockId, {
              title: frame.querySelector('.block-title-input').value,
              content: (frame.querySelector('.block-note-input') || { value: '' }).value
            });
            setSaveHint(frame, 'Kaydedildi ✔');
          } catch (err) {
            setSaveHint(frame, '');
            UI.showToast(err.message, 'error');
          }
        });
        return;
      }

      if (e.target.classList.contains('block-note-input')) {
        if (!caps.canEditNote) return;
        if (block) {
          block.content = e.target.value;
          if (block.type === 'note' && ((getFrameSearch(blockId).query || '').trim() || (state.pageSearch || '').trim())) {
            updateNoteFrameSearchUI(frame, block);
            updateGlobalSearchCounter();
          }
        }
        setSaveHint(frame, 'Kaydediliyor...');
        debounce(`block_${blockId}`, async () => {
          try {
            const payload = caps.isOwner
              ? {
                  title: (frame.querySelector('.block-title-input') || { value: block ? block.title : '' }).value,
                  content: e.target.value
                }
              : { content: e.target.value };
            await API.updateBlock(blockId, payload);
            setSaveHint(frame, 'Kaydedildi ✔');
          } catch (err) {
            setSaveHint(frame, '');
            UI.showToast(err.message, 'error');
          }
        });
        return;
      }

      // Mini görev başlığı (debounce 500ms) + metni alta akıtacak şekilde yeniden ölç
      if (e.target.classList.contains('mini-task-input')) {
        if (!caps.canEditTasks) return;
        autoGrowTaskInput(e.target);
        const row = e.target.closest('.mini-task');
        // Geçici alt görev yazma satırında (henüz DB kaydı yok) updateTask tetikleme!
        if (!row || row.classList.contains('pending') || !row.dataset.id) return;
        row.classList.remove('is-active');
        const taskId = row.dataset.id;
        // Yazarken state'i ANINDA güncelle: kolon değişimi gibi yeniden çizimler
        // girilen son metni görmeli (istek henüz debounce'da bekliyor olabilir!)
        const editedBlock = state.blocks.find(b => b.id == frame.dataset.id);
        const editedTask = editedBlock && (editedBlock.tasks || []).find(t => t.id == taskId);
        if (editedTask) editedTask.title = e.target.value;
        setSaveHint(frame, 'Kaydediliyor...');
        debounce(`task_${taskId}`, async () => {
          try {
            await API.updateTask(taskId, { title: e.target.value });
            setSaveHint(frame, 'Kaydedildi ✔');
          } catch (err) {
            setSaveHint(frame, '');
            UI.showToast(err.message, 'error');
          }
        });
      }
    });

    // Görev ekleme (Enter), Çerçeve içi arama & Etiket paleti klavye kısayolları
    els.blocksList.addEventListener('keydown', (e) => {
      // Çerçeve içi arama kutusu: Enter / Shift+Enter (notlarda eşleşmeler arası gez), Esc → kapat
      if (e.target.classList.contains('block-search-input')) {
        const frame = e.target.closest('.block-frame');
        const block = frame && state.blocks.find(b => b.id == frame.dataset.id);
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (frame) closeFrameSearch(frame, block);
          return;
        }
        if (e.key === 'Enter' && block && block.type === 'note') {
          e.preventDefault();
          e.stopPropagation();
          jumpNoteSearchMatch(frame, block, e.shiftKey ? -1 : 1);
          return;
        }
        return;
      }

      // Etiket paleti metin kutusu: Enter veya virgül → etiketi ekle, Esc → kapat
      if (e.target.classList.contains('tag-palette-input')) {
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault();
          e.stopPropagation();
          const row = e.target.closest('.mini-task');
          const frame = e.target.closest('.block-frame');
          const block = frame && state.blocks.find(b => b.id == frame.dataset.id);
          const task = block && (block.tasks || []).find(t => t.id == row.dataset.id);
          const raw = e.target.value.trim();
          if (task && raw) {
            const parts = raw.split(',').map(cleanTagName).filter(Boolean);
            const currentNames = (task.tags || []).map(tg => tg.name);
            const nextNames = [...currentNames, ...parts];
            e.target.value = '';
            updateTaskTags(row, frame, nextNames, true);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          const palette = e.target.closest('.mini-tag-palette');
          if (palette) palette.classList.add('hidden');
          return;
        }
        return;
      }

      // Görev metin kutusunda Enter yeni satır açmasın (uzun yazı kendiliğinden alta akar)
      if (e.target.classList.contains('mini-task-input') && !e.target.classList.contains('pending-input') && e.key === 'Enter') {
        e.preventDefault();
        e.target.blur();
        return;
      }

      // Tab → görevi üstündeki görevin altına al (↳ alt görev)
      // Shift+Tab → alt görevi üst seviyeye yükselt
      if (e.target.classList.contains('mini-task-input') && !e.target.classList.contains('pending-input') && e.key === 'Tab') {
        e.preventDefault();
        indentTask(e.target.closest('.mini-task'), e.shiftKey);
        return;
      }

      if (!e.target.classList.contains('add-task-input') || e.key !== 'Enter') return;
      e.preventDefault();

      const frame = e.target.closest('.block-frame');
      const block = frame && state.blocks.find(b => b.id == frame.dataset.id);
      if (!block || !getBlockCaps(block).canAddDeleteTasks) return;
      const title = e.target.value.trim();
      if (!title) return;

      createTasksInFrame(frame, [title]);
      e.target.value = '';
    });

    // Çoklu yapıştırma: Birden çok satır veya virgülle ayrılmış metin → her biri ayrı görev
    els.blocksList.addEventListener('paste', (e) => {
      if (!e.target.classList.contains('add-task-input')) return;
      const frame = e.target.closest('.block-frame');
      const block = frame && state.blocks.find(b => b.id == frame.dataset.id);
      if (!block || !getBlockCaps(block).canAddDeleteTasks) return;

      const text = (e.clipboardData || window.clipboardData).getData('text') || '';
      const items = UI.splitTaskText(text);
      if (items.length < 2) return; // tek öğe ise normal yapıştırma yolu

      e.preventDefault();
      e.target.value = '';
      createTasksInFrame(e.target.closest('.block-frame'), items);
    });

    // Buton aksiyonları (delegation)
    els.blocksList.addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;

      const frame = btn.closest('.block-frame');

      // --- Çerçeve içi arama aç / kapat (🔍) ---
      if (btn.dataset.action === 'frame-search' && frame) {
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        const fs = getFrameSearch(frame.dataset.id);
        if (fs.open) {
          closeFrameSearch(frame, block);
        } else {
          fs.open = true;
          btn.classList.add('active');
          const bar = frame.querySelector('.block-search-bar');
          if (bar) {
            bar.classList.remove('hidden');
            const inp = bar.querySelector('.block-search-input');
            if (inp) {
              inp.value = fs.query || '';
              inp.focus();
              inp.select();
            }
          }
          if (block && block.type === 'note') updateNoteFrameSearchUI(frame, block);
        }
        return;
      }

      // --- Çerçeve içi aramayı temizle ve kapat (×) ---
      if (btn.dataset.action === 'frame-search-close' && frame) {
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        closeFrameSearch(frame, block);
        return;
      }

      // --- Not çerçevesinde eşleşmeler arası gez (‹ / ›) ---
      if ((btn.dataset.action === 'note-match-prev' || btn.dataset.action === 'note-match-next') && frame) {
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        jumpNoteSearchMatch(frame, block, btn.dataset.action === 'note-match-prev' ? -1 : 1);
        return;
      }

      // --- Detaylı görev ekleme (paylaşılan modal → bu çerçeveye) ---
      if (btn.dataset.action === 'detail-add' && frame) {
        openDetailAddModal(frame);
        return;
      }

      // --- Yeni kategori oluştur (paylaşılan kategori modalı) ---
      if (btn.dataset.action === 'new-category') {
        const catModal = document.getElementById('category-modal');
        const newCatInput = document.getElementById('new-cat-name');
        if (catModal && newCatInput) {
          catModal.classList.remove('hidden');
          newCatInput.value = '';
          newCatInput.focus();
        }
        return;
      }

      // --- Etiket çipine tıkla → üst etiket filtresinde seç/kaldır ---
      if (btn.dataset.action === 'filter-tag') {
        toggleTagFilter(btn.dataset.tagId);
        return;
      }

      // --- Görev takip notları popup'ı (📝) ---
      if (btn.dataset.action === 'task-notes' && frame) {
        const row = btn.closest('.mini-task');
        if (row && row.dataset.id) {
          closeAllPalettes();
          openTaskNotesModal(row.dataset.id, frame);
        }
        return;
      }

      // --- Görev etiket paletini aç / kapat (🏷️) ---
      if (btn.dataset.action === 'tags' && frame) {
        const row = btn.closest('.mini-task');
        const palette = row && row.querySelector('.mini-tag-palette');
        if (!palette) return;
        const wasHidden = palette.classList.contains('hidden');
        closeAllPalettes(palette);
        if (wasHidden) {
          const block = state.blocks.find(b => b.id == frame.dataset.id);
          const task = block && (block.tasks || []).find(t => t.id == row.dataset.id);
          if (task) {
            renderTagPalette(palette, task, block);
            palette.classList.remove('hidden', 'open-up');
            // Çerçeve altına yakınsa paleti yukarı doğru aç ki kesilmesin
            const listBox = frame.querySelector('.block-tasks');
            if (listBox) {
              const boxRect = listBox.getBoundingClientRect();
              const palRect = palette.getBoundingClientRect();
              if (palRect.bottom > boxRect.bottom - 4 && (row.getBoundingClientRect().top - boxRect.top) > 130) {
                palette.classList.add('open-up');
              }
            }
            const inp = palette.querySelector('.tag-palette-input');
            if (inp) inp.focus();
          }
        } else {
          palette.classList.add('hidden');
        }
        return;
      }

      // --- Etiket paleti: yeni etiket ekle butonu ---
      if (btn.dataset.action === 'submit-task-tag' && frame) {
        const row = btn.closest('.mini-task');
        const palette = btn.closest('.mini-tag-palette');
        const inp = palette && palette.querySelector('.tag-palette-input');
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        const task = block && (block.tasks || []).find(t => t.id == row.dataset.id);
        const raw = inp ? inp.value.trim() : '';
        if (task && raw) {
          const parts = raw.split(',').map(cleanTagName).filter(Boolean);
          const currentNames = (task.tags || []).map(tg => tg.name);
          inp.value = '';
          await updateTaskTags(row, frame, [...currentNames, ...parts], true);
        }
        return;
      }

      // --- Etiket paleti: mevcut etikete tek tıkla ekle ---
      if (btn.dataset.action === 'add-existing-tag' && frame) {
        const row = btn.closest('.mini-task');
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        const task = block && (block.tasks || []).find(t => t.id == row.dataset.id);
        const tagName = btn.dataset.tagName;
        if (task && tagName) {
          const currentNames = (task.tags || []).map(tg => tg.name);
          await updateTaskTags(row, frame, [...currentNames, tagName], true);
        }
        return;
      }

      // --- Görevden etiket kaldır (çip üzerindeki × veya palet içindeki ×) ---
      if (btn.dataset.action === 'remove-task-tag' && frame) {
        const row = btn.closest('.mini-task');
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        const task = block && (block.tasks || []).find(t => t.id == row.dataset.id);
        const tagName = btn.dataset.tagName;
        const keepOpen = !!btn.closest('.mini-tag-palette');
        if (task && tagName) {
          const nextNames = (task.tags || [])
            .map(tg => tg.name)
            .filter(n => n.toLowerCase() !== tagName.toLowerCase());
          await updateTaskTags(row, frame, nextNames, keepOpen);
        }
        return;
      }

      // --- Alt görev ekle (↳) ---
      if (btn.dataset.action === 'add-subtask' && frame) {
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        if (!block || !getBlockCaps(block).canAddDeleteTasks) return;
        startSubTaskEdit(btn.closest('.mini-task'), frame);
        return;
      }

      // --- Geçici alt görev düzenleme satırında vazgeç ---
      if (btn.dataset.action === 'cancel-subtask') {
        const pendingRow = btn.closest('.mini-task.pending');
        if (pendingRow) pendingRow.remove();
        return;
      }

      // --- Mini görev yazı biçimi paleti aç / kapat ---
      if (btn.dataset.action === 'format' && frame) {
        const row = btn.closest('.mini-task');
        const palette = row && row.querySelector('.mini-format-palette');
        if (!palette) return;
        const wasHidden = palette.classList.contains('hidden');
        closeAllPalettes(palette);
        palette.classList.toggle('hidden', !wasHidden);
        return;
      }

      // --- Not çerçevesi yazı biçimi paleti aç / kapat ---
      if (btn.dataset.action === 'block-format' && frame) {
        const palette = frame.querySelector('.block-format-palette');
        if (!palette) return;
        const wasHidden = palette.classList.contains('hidden');
        closeAllPalettes(palette);
        palette.classList.toggle('hidden', !wasHidden);
        return;
      }

      // --- Kolon paleti aç / kapat ---
      if (btn.dataset.action === 'columns' && frame) {
        const palette = frame.querySelector('.columns-palette');
        if (!palette) return;
        const wasHidden = palette.classList.contains('hidden');
        closeAllPalettes(palette);
        palette.classList.toggle('hidden', !wasHidden);
        return;
      }

      // --- Kolon sayısı seçildi ---
      if (btn.dataset.action === 'set-columns' && frame) {
        const n = Math.max(1, Math.min(3, Number(btn.dataset.cols) || 1));
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        if (block) block.columns = n;

        // Kolon seçince görevler bağımsız kolon yığınlarına yeniden dağıtılır
        const tasksEl = frame.querySelector('.block-tasks');
        if (tasksEl) {
          tasksEl.classList.remove('cols-1', 'cols-2', 'cols-3');
          tasksEl.classList.add(`cols-${n}`);
          renderBlockTasks(tasksEl, (block && block.tasks) || [], n);
        }
        frame.querySelectorAll('.columns-palette .col-opt').forEach(b => b.classList.toggle('active', Number(b.dataset.cols) === n));
        // Palet açık kalsın: 3→2→1 gibi art arda seçimler tek açılışta yapılabilsin.
        // (Dışına tıklayınca zaten kapanır.)

        try {
          await API.updateBlock(frame.dataset.id, { columns: n });
          setSaveHint(frame, `${n} kolon kaydedildi ✔`);
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
        return;
      }

      // --- Biçim tuşu (boyut / kalın / italik) ---
      if (btn.classList.contains('fmt-btn') && frame) {
        const row = btn.closest('.mini-task');

        // --- Not çerçevesi biçimi (çerçevenin kendisine uygulanır) ---
        if (!row) {
          if (!btn.closest('.block-format-palette')) return;
          const block = state.blocks.find(b => b.id == frame.dataset.id);
          if (!block) return;

          const fmtB = btn.dataset.fmt;
          if (fmtB === 'size') {
            // Aynı boyuta tekrar tıklanırsa varsayılana döner
            block.font_size = Number(btn.dataset.size) === Number(block.font_size) ? null : Number(btn.dataset.size);
          } else if (fmtB === 'reset') {
            block.font_size = null;
            block.is_bold = 0;
            block.is_italic = 0;
          } else if (fmtB === 'bold') {
            block.is_bold = block.is_bold ? 0 : 1;
          } else if (fmtB === 'italic') {
            block.is_italic = block.is_italic ? 0 : 1;
          }

          applyBlockFormat(frame, block);

          try {
            await API.updateBlock(frame.dataset.id, {
              font_size: block.font_size,
              is_bold: block.is_bold,
              is_italic: block.is_italic
            });
            setSaveHint(frame, L('Biçim kaydedildi ✔', "Format saved ✔"));
          } catch (err) {
            UI.showToast(err.message, 'error');
          }
          return;
        }

        // --- Mini görev biçimi ---
        const task = state.blocks
          .flatMap(b => b.tasks || [])
          .find(t => t.id == row.dataset.id);
        if (!task) return;

        const fmt = btn.dataset.fmt;
        if (fmt === 'size') {
          // Aynı boyuta tekrar tıklanırsa varsayılana döner
          task.font_size = Number(btn.dataset.size) === Number(task.font_size) ? null : Number(btn.dataset.size);
        } else if (fmt === 'bold') {
          task.is_bold = task.is_bold ? 0 : 1;
        } else if (fmt === 'italic') {
          task.is_italic = task.is_italic ? 0 : 1;
        }

        applyTaskFormat(row, task);

        try {
          await API.updateTask(row.dataset.id, {
            font_size: task.font_size,
            is_bold: task.is_bold,
            is_italic: task.is_italic
          });
          setSaveHint(frame, L('Biçim kaydedildi ✔', "Format saved ✔"));
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
        return;
      }

      // --- Renk paleti aç / kapat ---
      if (btn.dataset.action === 'color' && frame) {
        const palette = frame.querySelector('.color-palette');
        const wasHidden = palette.classList.contains('hidden');
        closeAllPalettes(palette);
        palette.classList.toggle('hidden', !wasHidden);
        return;
      }

      // --- Renk seçildi ---
      if (btn.dataset.action === 'set-color' && frame) {
        const blockId = frame.dataset.id;
        const color = btn.dataset.color || null; // boş → varsayılan (tip rengi)

        const block = state.blocks.find(b => b.id == blockId);
        if (block) block.color = color;

        if (color) {
          frame.style.borderLeftColor = color;
        } else {
          frame.style.removeProperty('border-left-color');
        }

        frame.querySelectorAll('.color-palette .color-swatch').forEach(s => s.classList.toggle('selected', s.dataset.color && s.dataset.color === color));
        frame.querySelector('.color-palette').classList.add('hidden');

        try {
          await API.updateBlock(blockId, { color });
          setSaveHint(frame, color ? L('Renk kaydedildi ✔', "Color saved ✔") : L('Renk sıfırlandı ✔', "Color reset ✔"));
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
        return;
      }

      if (!btn.dataset.action || !frame) return;

      // --- Paylaşılan çerçeve değişiklik tarihçesi ---
      if (btn.dataset.action === 'block-history' && frame) {
        closeAllPalettes();
        openHistoryModal(frame.dataset.id);
        return;
      }

      // --- Çerçeveyi başka kullanıcılarla paylaş (salt okunur) ---
      if (btn.dataset.action === 'share-block' && frame) {
        closeAllPalettes();
        openShareModal(frame.dataset.id, frame);
        return;
      }

      // --- Not çerçevesini tamamla / aktife al ---
      if (btn.dataset.action === 'toggle-note-complete' && frame) {
        const blockId = frame.dataset.id;
        const block = state.blocks.find(b => b.id == blockId);
        if (!block || block.type !== 'note') return;

        const nextCompleted = block.is_completed ? 0 : 1;
        const nextCompletedAt = nextCompleted ? new Date().toISOString() : null;
        try {
          const res = await API.updateBlock(blockId, {
            is_completed: nextCompleted,
            completed_at: nextCompletedAt
          });
          if (res && res.block) {
            block.is_completed = res.block.is_completed;
            block.completed_at = res.block.completed_at;
            block.updated_at = res.block.updated_at;
          } else {
            block.is_completed = nextCompleted;
            block.completed_at = nextCompletedAt;
          }

          if (block.is_completed) {
            UI.showToast(
              `✔ ${L('Not tamamlandı', 'Note completed')}: ${UI.formatDate(block.completed_at)}`,
              'success',
              !state.tagIncludeCompleted ? {
                action: {
                  label: L('↩ Geri Al', '↩ Undo'),
                  handler: async () => {
                    try {
                      const r = await API.updateBlock(blockId, { is_completed: 0, completed_at: null });
                      if (r && r.block) {
                        block.is_completed = r.block.is_completed;
                        block.completed_at = r.block.completed_at;
                      } else {
                        block.is_completed = 0;
                        block.completed_at = null;
                      }
                      renderBlocks();
                      updateGlobalSearchCounter();
                      UI.showToast(L('Not tekrar aktife alındı.', 'Note is active again.'), 'info');
                    } catch (err) {
                      UI.showToast(err.message, 'error');
                    }
                  }
                }
              } : undefined
            );
          } else {
            UI.showToast(L('Not tekrar aktife alındı.', 'Note is active again.'), 'info');
          }

          renderBlocks();
          updateGlobalSearchCounter();
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
        return;
      }

      // --- Çerçeve sil (önce "Emin misin?" onay popup'ı + ardından Geri Al bildirimi) ---
      if (btn.dataset.action === 'delete' && btn.classList.contains('block-btn-action') && btn.closest('.block-header')) {
        const blockId = frame.dataset.id;
        const blockData = state.blocks.find(b => b.id == blockId);
        const isNote = blockData && blockData.type === 'note';
        const frameLabel = (blockData && blockData.title && blockData.title.trim())
          ? `"${blockData.title.trim()}"`
          : (isNote ? L('Bu not', "This note") : L('Bu görev listesi', "This task list"));
        const taskCount = blockData && Array.isArray(blockData.tasks) ? blockData.tasks.length : 0;

        const confirmed = await UI.confirmAction({
          title: isNote ? L('Not Çerçevesini Sil', "Delete Note Frame") : L('Görev Listesini Sil', "Delete Task List"),
          message: !isNote && taskCount > 0
            ? L(`${frameLabel} çerçevesini ve içindeki ${taskCount} görevi silmek istediğinizden emin misiniz?`, `Delete ${frameLabel} and its ${P(taskCount, 'task')}?`)
            : L(`${frameLabel} çerçevesini silmek istediğinizden emin misiniz?`, `Delete ${frameLabel}?`),
          confirmText: L('Evet, Sil', "Yes, Delete")
        });
        if (!confirmed) return;

        try {
          await API.deleteBlock(blockId);
          state.blocks = state.blocks.filter(b => b.id != blockId);
          renderTagFilterBar();
          renderBlocks();
          UI.showToast(L('Çerçeve silindi.', "Frame deleted."), 'info', {
            action: {
              label: L('↩ Geri Al', "↩ Undo"),
              handler: async () => {
                try {
                  await API.restoreBlock({
                    page_id: state.activeId,
                    type: blockData.type,
                    title: blockData.title,
                    content: blockData.content,
                    color: blockData.color,
                    pos_x: blockData.pos_x,
                    pos_y: blockData.pos_y,
                    font_size: blockData.font_size,
                    is_bold: blockData.is_bold ? 1 : 0,
                    is_italic: blockData.is_italic ? 1 : 0,
                    width: blockData.width,
                    height: blockData.height,
                    columns: blockData.columns,
                    is_completed: blockData.is_completed ? 1 : 0,
                    completed_at: blockData.completed_at || null,
                    tasks: blockData.tasks || []
                  });
                  await start();
                  UI.showToast(L('Çerçeve geri alındı. ✔', "Frame restored. ✔"), 'success');
                } catch (err) {
                  UI.showToast(err.message, 'error');
                }
              }
            }
          });
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
        return;
      }

      // --- Mini görev: tik / sil (anında yerel DOM güncellemesi; tüm sayfayı baştan indirmez) ---
      if (btn.dataset.action === 'toggle') {
        const block = state.blocks.find(b => b.id == frame.dataset.id);
        if (!block || !getBlockCaps(block).canEditTasks) return;
        const row = btn.closest('.mini-task');
        const taskId = row && row.dataset.id;
        if (!taskId) return;
        try {
          const res = await API.toggleTask(taskId);
          const updated = res.task;
          const localTask = (block.tasks || []).find(t => String(t.id) === String(taskId));
          if (localTask && updated) {
            localTask.is_completed = updated.is_completed;
            localTask.completed_at = updated.completed_at;
            localTask.updated_at = updated.updated_at;
            block.tasks.sort((a, b) => {
              const ca = a.is_completed ? 1 : 0;
              const cb = b.is_completed ? 1 : 0;
              if (ca !== cb) return ca - cb;
              return (Number(a.position) || 0) - (Number(b.position) || 0);
            });
          }
          if (updated && updated.is_completed) {
            UI.showToast(`✔ ${L('Tamamlandı', 'Completed')}: ${UI.formatDate(updated.completed_at)}`, 'success');
          } else {
            UI.showToast(L('Görev tekrar aktife alındı.', "Task is active again."), 'info');
          }
          renderTagFilterBar();
          updateGlobalSearchCounter();
          if (block) renderBlockTasksForFrame(frame, block);
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
        return;
      }

      if (btn.classList.contains('mini-delete-btn')) {
        const row = btn.closest('.mini-task');
        const blockId = frame.dataset.id;
        const block = state.blocks.find(b => b.id == blockId);
        if (!block || !getBlockCaps(block).canAddDeleteTasks) return;
        const task = block && (block.tasks || []).find(t => t.id == row.dataset.id);
        // Silinen üst görev beraberinde alt görevlerini de taşıyorsa undo bunları geri kılmalı
        const children = task && !task.parent_id
          ? (block.tasks || []).filter(t => t.parent_id == task.id)
          : [];

        const rawTitle = (task && task.title ? task.title.trim() : '');
        const shortTitle = rawTitle.length > 60 ? `${rawTitle.slice(0, 60)}…` : rawTitle;
        const confirmed = await UI.confirmAction({
          title: L('Görevi Sil', "Delete Task"),
          message: shortTitle
            ? L(`"${shortTitle}" görevini${children.length ? ` ve ${children.length} alt görevini` : ''} silmek istediğinizden emin misiniz?`, `Delete task "${shortTitle}"${children.length ? ` and ${P(children.length, 'subtask')}` : ''}?`)
            : L(`Bu görevi${children.length ? ` ve ${children.length} alt görevini` : ''} silmek istediğinizden emin misiniz?`, `Delete this task${children.length ? ` and ${P(children.length, 'subtask')}` : ''}?`),
          confirmText: L('Evet, Sil', "Yes, Delete")
        });
        if (!confirmed) return;

        try {
          await API.deleteTask(row.dataset.id);
          if (block) {
            const removedIds = new Set([String(row.dataset.id), ...children.map(ch => String(ch.id))]);
            block.tasks = (block.tasks || []).filter(t => !removedIds.has(String(t.id)));
          }
          renderTagFilterBar();
          updateGlobalSearchCounter();
          if (block) renderBlockTasksForFrame(frame, block);
          UI.showToast(L(`Görev silindi.${children.length ? ` (${children.length} alt görevle)` : ''}`, `Task deleted.${children.length ? ` (with ${P(children.length, 'subtask')})` : ''}`), 'info', {
            action: task ? {
              label: L('↩ Geri Al', "↩ Undo"),
              handler: async () => {
                try {
                  // Önce üst görevi oluştur, dönen yeni id'yi alt görevlere bağla
                  const res = await API.createTask({
                    title: task.title,
                    description: task.description,
                    category: task.category,
                    priority: task.priority,
                    due_date: task.due_date,
                    is_starred: task.is_starred ? 1 : 0,
                    block_id: blockId,
                    is_completed: task.is_completed ? 1 : 0,
                    completed_at: task.completed_at,
                    created_at: task.created_at,
                    font_size: task.font_size,
                    is_bold: task.is_bold ? 1 : 0,
                    is_italic: task.is_italic ? 1 : 0,
                    parent_id: task.parent_id || undefined,
                    tags: (task.tags || []).map(tg => tg.name),
                    notes: task.notes || []
                  });
                  const newParentId = res.task ? res.task.id : undefined;
                  for (const ch of children) {
                    try {
                      await API.createTask({
                        title: ch.title,
                        description: ch.description,
                        category: ch.category,
                        priority: ch.priority,
                        due_date: ch.due_date,
                        is_starred: ch.is_starred ? 1 : 0,
                        block_id: blockId,
                        is_completed: ch.is_completed ? 1 : 0,
                        completed_at: ch.completed_at,
                        created_at: ch.created_at,
                        font_size: ch.font_size,
                        is_bold: ch.is_bold ? 1 : 0,
                        is_italic: ch.is_italic ? 1 : 0,
                        parent_id: ch.parent_id || newParentId,
                        tags: (ch.tags || []).map(tg => tg.name),
                        notes: ch.notes || []
                      });
                    } catch (innerErr) {
                      console.error('Alt görev geri alınamadı:', innerErr);
                    }
                  }
                  await loadUserTags();
                  await selectPage(state.activeId);
                  UI.showToast(L('Görev geri alındı. ✔', "Task restored. ✔"), 'success');
                } catch (err) {
                  UI.showToast(err.message, 'error');
                }
              }
            } : null
          });
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
      }
    });
  }

  // ==========================================
  // Görev Takip Notları Popup'ı (En son girilen en üstte)
  // ==========================================
  let activeNotesCtx = null;

  function syncRowNotesBadge(taskId, count) {
    if (!els || !els.blocksList) return;
    const row = els.blocksList.querySelector(`.mini-task[data-id="${taskId}"]`);
    if (!row) return;
    const pill = row.querySelector('.mini-notes-pill');
    const btn = row.querySelector('.mini-notes-btn');
    if (pill) {
      pill.classList.toggle('hidden', count === 0);
      pill.textContent = `📝 ${count}`;
      pill.setAttribute('aria-label', L(`${count} takip notu`, `${P(count, 'note')}`));
      pill.removeAttribute('title');
    }
    if (btn) {
      btn.classList.toggle('has-notes', count > 0);
      if (count > 0) btn.removeAttribute('title');
      else btn.title = L('Görev notları / görüşme kayıtları', 'Task notes / updates');
    }
  }

  function getCurrentUserId() {
    try {
      const raw = localStorage.getItem('selfnote_user');
      const u = raw ? JSON.parse(raw) : null;
      return u ? Number(u.id) : null;
    } catch (_) {
      return null;
    }
  }

  function getSharedLocalSize(blockId) {
    try {
      const raw = localStorage.getItem(SHARED_FRAME_SIZES_KEY);
      if (!raw) return null;
      const map = JSON.parse(raw);
      if (!map || typeof map !== 'object') return null;
      const entry = map[`${getCurrentUserId() || 'anon'}:${blockId}`];
      if (!entry || typeof entry !== 'object') return null;
      const wRaw = Number(entry.width);
      const hRaw = Number(entry.height);
      const width = Number.isFinite(wRaw) && wRaw >= 240 && wRaw <= 2400 ? Math.round(wRaw) : null;
      const height = Number.isFinite(hRaw) && hRaw >= 110 && hRaw <= 3000 ? Math.round(hRaw) : null;
      return (width || height) ? { width, height } : null;
    } catch (_) {
      return null;
    }
  }

  function setSharedLocalSize(blockId, size) {
    try {
      const raw = localStorage.getItem(SHARED_FRAME_SIZES_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const map = parsed && typeof parsed === 'object' ? parsed : {};
      const key = `${getCurrentUserId() || 'anon'}:${blockId}`;
      const wRaw = size && size.width !== null && size.width !== undefined ? Number(size.width) : NaN;
      const hRaw = size && size.height !== null && size.height !== undefined ? Number(size.height) : NaN;
      const width = Number.isFinite(wRaw) ? Math.round(Math.max(240, Math.min(2400, wRaw))) : null;
      const height = Number.isFinite(hRaw) ? Math.round(Math.max(110, Math.min(3000, hRaw))) : null;
      if (!width && !height) {
        delete map[key];
      } else {
        map[key] = { width, height };
      }
      localStorage.setItem(SHARED_FRAME_SIZES_KEY, JSON.stringify(map));
    } catch (_) { /* yoksay */ }
  }

  function renderTaskNotesList(notes, noteCaps = null) {
    if (!els.taskNotesList) return;
    const caps = (noteCaps && typeof noteCaps === 'object')
      ? noteCaps
      : { isOwner: !noteCaps, canComment: !noteCaps, canEditTasks: !noteCaps, canAddDeleteTasks: !noteCaps, isShared: false };
    const currentUid = getCurrentUserId();
    const list = Array.isArray(notes) ? notes : [];
    if (els.taskNotesCountBadge) {
      els.taskNotesCountBadge.textContent = String(list.length);
    }

    els.taskNotesList.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'task-notes-empty';
      empty.textContent = !caps.canComment
        ? L('Bu görev için not eklenmemiş.', 'No notes for this task yet.')
        : L('Bu görev için henüz not eklenmedi. Yukarıdan ilk notu ekleyebilirsin.', 'No notes for this task yet. Add the first note above.');
      els.taskNotesList.appendChild(empty);
      return;
    }

    list.forEach(note => {
      const item = document.createElement('div');
      item.className = 'task-note-item';
      item.dataset.noteId = note.id;

      const wasEdited = note.updated_at && note.created_at && note.updated_at !== note.created_at;
      const timeText = note.created_at
        ? `${UI.formatDate(note.created_at)} (${UI.formatRelativeTime(note.created_at)})`
        : '';
      const isAuthor = currentUid !== null && Number(note.user_id) === currentUid;
      const canEditThis = caps.canComment && isAuthor;
      const canDeleteThis = caps.canComment && isAuthor;
      const showAuthor = !!(note.author_username && (caps.isShared || (currentUid !== null && !isAuthor)));

      item.innerHTML = `
        <div class="task-note-item-head">
          <span class="task-note-time">
            ${showAuthor ? `<span class="task-note-author">@${escAttr(note.author_username)}</span>` : ''}
            🕒 ${escAttr(timeText)}${wasEdited ? ` <em class="task-note-edited">(${L('düzenlendi', 'edited')})</em>` : ''}
          </span>
          ${(canEditThis || canDeleteThis) ? `
            <div class="task-note-item-actions">
              ${canEditThis ? `<button type="button" class="task-note-act-btn" data-note-action="edit" title="${L('Notu düzenle', 'Edit note')}">✎</button>` : ''}
              ${canDeleteThis ? `<button type="button" class="task-note-act-btn danger" data-note-action="delete" title="${L('Notu sil', 'Delete note')}">×</button>` : ''}
            </div>
          ` : ''}
        </div>
        <div class="task-note-content">${UI.escapeHtml(note.content)}</div>
      `;
      els.taskNotesList.appendChild(item);
    });
  }

  // ==========================================
  // Takip Notu İkonu Üzerine Gelince Son Not Önizleme Popup'ı
  // ==========================================
  let hoverPreviewEl = null;
  let hoverPreviewTrigger = null;

  function ensureNoteHoverPreview() {
    if (!hoverPreviewEl) {
      hoverPreviewEl = document.createElement('div');
      hoverPreviewEl.id = 'task-note-hover-preview';
      hoverPreviewEl.className = 'task-note-hover-preview hidden';
      hoverPreviewEl.setAttribute('role', 'tooltip');
      document.body.appendChild(hoverPreviewEl);
    }
    return hoverPreviewEl;
  }

  function hideNoteHoverPreview() {
    hoverPreviewTrigger = null;
    if (hoverPreviewEl) {
      hoverPreviewEl.classList.add('hidden');
    }
  }

  function showNoteHoverPreview(triggerEl, task) {
    if (!triggerEl || !task || !Array.isArray(task.notes) || task.notes.length === 0) {
      hideNoteHoverPreview();
      return;
    }
    const latest = task.notes[0];
    const total = task.notes.length;
    const pop = ensureNoteHoverPreview();
    hoverPreviewTrigger = triggerEl;

    const timeText = latest.created_at
      ? `${UI.formatDate(latest.created_at)} · ${UI.formatRelativeTime(latest.created_at)}`
      : '';

    pop.innerHTML = `
      <div class="note-preview-head">
        <span class="note-preview-label">📝 ${L('Son Takip Notu', 'Latest Note')}</span>
        ${timeText ? `<span class="note-preview-time">${escAttr(timeText)}</span>` : ''}
      </div>
      <div class="note-preview-body">${UI.escapeHtml(latest.content || '')}</div>
      ${total > 1 ? `<div class="note-preview-foot">${L(`Toplam ${total} not • Tümünü görmek için tıkla`, `${P(total, 'note')} total • Click to view all`)}</div>` : ''}
    `;

    pop.classList.remove('hidden');
    pop.style.left = '-9999px';
    pop.style.top = '-9999px';

    const trRect = triggerEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const pad = 10;

    let left = trRect.left + (trRect.width / 2) - (popRect.width / 2);
    left = Math.max(pad, Math.min(window.innerWidth - popRect.width - pad, left));

    let top = trRect.top - popRect.height - 8;
    if (top < pad) {
      top = Math.min(window.innerHeight - popRect.height - pad, trRect.bottom + 8);
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  async function openTaskNotesModal(taskId, frame) {
    hideNoteHoverPreview();
    if (!els.taskNotesModal) return;
    const task = findTaskByIdInBlocks(taskId);
    if (!task) return;

    const block = frame ? state.blocks.find(b => b.id == frame.dataset.id) : null;
    const caps = getBlockCaps(block);
    activeNotesCtx = { taskId: Number(task.id), task, frame, caps };
    if (els.taskNotesTaskTitle) {
      els.taskNotesTaskTitle.textContent = task.title || L('Adsız Görev', 'Untitled Task');
    }
    if (els.taskNotesForm) {
      els.taskNotesForm.classList.toggle('hidden', !caps.canComment);
    }
    if (els.taskNoteInput) {
      els.taskNoteInput.value = '';
    }

    renderTaskNotesList(task.notes || [], caps);
    els.taskNotesModal.classList.remove('hidden');
    if (caps.canComment && els.taskNoteInput) els.taskNoteInput.focus();

    // Sunucudan en güncel not listesini de çek (paylaşılan tüm roller okuyabilir)
    try {
      const res = await API.getTaskNotes(task.id);
      if (activeNotesCtx && activeNotesCtx.taskId === Number(task.id)) {
        task.notes = res.notes || [];
        renderTaskNotesList(task.notes, caps);
        syncRowNotesBadge(task.id, task.notes.length);
      }
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  function closeTaskNotesModal() {
    if (els.taskNotesModal) els.taskNotesModal.classList.add('hidden');
    activeNotesCtx = null;
  }

  // ==========================================
  // Çerçeve Paylaşımı Modalı (Salt Okunur)
  // ==========================================
  let activeShareCtx = null;

  function updateFrameShareBadge(frame, block, count) {
    if (block) block.share_count = count;
    if (!frame) return;
    const actions = frame.querySelector('.block-actions');
    const btn = frame.querySelector('.btn-share');
    if (btn) {
      btn.classList.toggle('is-shared', count > 0);
      btn.title = count > 0
        ? L(`Paylaş (${count} kişiyle paylaşılıyor)`, `Share (shared with ${count})`)
        : L('Bu çerçeveyi başka kullanıcıyla paylaş (salt okunur)', 'Share frame with another user (read-only)');
      btn.innerHTML = count > 0 ? `👥<span class="block-share-badge">${count}</span>` : '👥';
    }
    if (actions) {
      const existingHistBtn = actions.querySelector('.btn-history');
      if (count > 0 || (block && block.is_shared)) {
        if (!existingHistBtn) {
          const histBtn = document.createElement('button');
          histBtn.className = 'block-btn-action btn-history';
          histBtn.dataset.action = 'block-history';
          histBtn.title = L('Değişiklik tarihçesi', 'Change history');
          histBtn.textContent = '🕒';
          actions.insertBefore(histBtn, btn || null);
        }
      } else if (existingHistBtn) {
        existingHistBtn.remove();
      }
    }
  }

  function renderBlockSharesList(shares) {
    if (!els.blockShareList) return;
    const list = Array.isArray(shares) ? shares : [];
    els.blockShareList.innerHTML = '';

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'share-empty';
      empty.textContent = L('Bu çerçeve henüz kimseyle paylaşılmamış.', 'Not shared with anyone yet.');
      els.blockShareList.appendChild(empty);
      return;
    }

    list.forEach(item => {
      const row = document.createElement('div');
      row.className = 'share-item';
      const disp = item.display_name && item.display_name.toLowerCase() !== item.username.toLowerCase()
        ? `${item.display_name} (@${item.username})`
        : `@${item.username}`;
      const perm = ['read', 'comment', 'edit', 'full'].includes(item.permission) ? item.permission : 'read';
      row.innerHTML = `
        <div class="share-user-info">
          <span class="share-user-name">${escAttr(disp)}</span>
          <span class="share-user-meta">${escAttr(item.created_at ? UI.formatDate(item.created_at) : '')}</span>
        </div>
        <div class="share-item-right">
          <select class="share-role-select" data-user-id="${item.user_id}" aria-label="${escAttr(L('Yetki düzeyi', 'Permission level'))}">
            <option value="read" ${perm === 'read' ? 'selected' : ''}>${escAttr(L('🔒 Salt Okunur', '🔒 Read-only'))}</option>
            <option value="comment" ${perm === 'comment' ? 'selected' : ''}>${escAttr(L('💬 Yorumcu', '💬 Commenter'))}</option>
            <option value="edit" ${perm === 'edit' ? 'selected' : ''}>${escAttr(L('✏️ Düzenleyici', '✏️ Editor'))}</option>
            <option value="full" ${perm === 'full' ? 'selected' : ''}>${escAttr(L('⚡ Tam Kontrol', '⚡ Full Control'))}</option>
          </select>
          <button type="button" class="share-remove-btn" data-user-id="${item.user_id}">${escAttr(L('Kaldır', 'Remove'))}</button>
        </div>
      `;
      els.blockShareList.appendChild(row);
    });
  }

  function syncShareSubmitButton() {
    if (!els.blockShareSubmit) return;
    const count = activeShareCtx && activeShareCtx.selectedIds ? activeShareCtx.selectedIds.size : 0;
    els.blockShareSubmit.disabled = count === 0;
    els.blockShareSubmit.textContent = count > 0
      ? L(`Seçilenlerle Paylaş (${count})`, `Share with Selected (${count})`)
      : L('Seçilenlerle Paylaş', 'Share with Selected');
  }

  function renderShareCandidatesList() {
    if (!els.blockShareCandidates) return;
    const ctx = activeShareCtx;
    els.blockShareCandidates.innerHTML = '';

    if (ctx && ctx.staleServer) {
      els.blockShareCandidates.innerHTML = `<div class="share-empty">${escAttr(L('Sunucu eski sürümde çalışıyor. Kullanıcı listesini görmek için sunucuyu yeniden başlatın.', 'Server is running an older version. Restart the server to load users.'))}</div>`;
      if (els.blockShareFilter) els.blockShareFilter.classList.add('hidden');
      syncShareSubmitButton();
      return;
    }

    const allUsers = (ctx && Array.isArray(ctx.allUsers)) ? ctx.allUsers : [];
    const sharedIds = new Set(((ctx && ctx.shares) || []).map(s => String(s.user_id)));
    const unshared = allUsers.filter(u => !sharedIds.has(String(u.id)));
    const unsharedIdSet = new Set(unshared.map(u => Number(u.id)));
    if (ctx && ctx.selectedIds) {
      for (const id of [...ctx.selectedIds]) {
        if (!unsharedIdSet.has(id)) ctx.selectedIds.delete(id);
      }
    }

    const q = els.blockShareFilter ? trLower(els.blockShareFilter.value).trim() : '';
    if (els.blockShareFilter) {
      els.blockShareFilter.classList.toggle('hidden', unshared.length <= 5 && !q);
    }

    const candidates = q
      ? unshared.filter(u => trLower(`${u.display_name || ''} ${u.username}`).includes(q))
      : unshared;

    if (candidates.length === 0) {
      const msg = allUsers.length === 0
        ? L('Sistemde başka kayıtlı kullanıcı yok.', 'No other registered users.')
        : (unshared.length === 0
            ? L('Tüm kullanıcılarla zaten paylaşıldı.', 'Already shared with all users.')
            : L('Aramayla eşleşen kullanıcı yok.', 'No users match filter.'));
      els.blockShareCandidates.innerHTML = `<div class="share-empty">${escAttr(msg)}</div>`;
      syncShareSubmitButton();
      return;
    }

    candidates.forEach(u => {
      const uid = Number(u.id);
      const checked = !!(ctx && ctx.selectedIds && ctx.selectedIds.has(uid));
      const label = document.createElement('label');
      label.className = 'share-candidate-item';
      const hasDisp = u.display_name && u.display_name.toLowerCase() !== u.username.toLowerCase();
      label.innerHTML = `
        <input type="checkbox" value="${uid}" ${checked ? 'checked' : ''}>
        <span class="share-candidate-text">
          <span class="share-candidate-name">${escAttr(hasDisp ? u.display_name : u.username)}</span>
          <span class="share-candidate-handle">@${escAttr(u.username)}</span>
        </span>
      `;
      els.blockShareCandidates.appendChild(label);
    });

    syncShareSubmitButton();
  }

  async function openShareModal(blockId, frame) {
    if (!els.blockShareModal) return;
    const block = state.blocks.find(b => b.id == blockId);
    if (!block || block.is_shared_readonly) return;

    activeShareCtx = { blockId: Number(blockId), block, frame, shares: [], allUsers: [], selectedIds: new Set(), staleServer: false };
    if (els.blockShareFrameName) {
      const label = (block.title || '').trim() || (block.type === 'list' ? L('Görev Listesi', 'Task List') : L('Not Çerçevesi', 'Note Frame'));
      els.blockShareFrameName.textContent = label;
    }
    if (els.blockShareFilter) {
      els.blockShareFilter.value = '';
      els.blockShareFilter.classList.add('hidden');
    }
    if (els.blockShareCandidates) {
      els.blockShareCandidates.innerHTML = `<div class="share-empty">${escAttr(L('Yükleniyor...', 'Loading...'))}</div>`;
    }
    syncShareSubmitButton();
    if (els.blockShareList) {
      els.blockShareList.innerHTML = `<div class="share-empty">${escAttr(L('Yükleniyor...', 'Loading...'))}</div>`;
    }
    els.blockShareModal.classList.remove('hidden');

    try {
      const res = await API.getBlockShares(blockId);
      if (activeShareCtx && activeShareCtx.blockId === Number(blockId)) {
        activeShareCtx.shares = res.shares || [];
        activeShareCtx.staleServer = !Array.isArray(res.users);
        activeShareCtx.allUsers = Array.isArray(res.users) ? res.users : [];
        renderShareCandidatesList();
        renderBlockSharesList(activeShareCtx.shares);
        updateFrameShareBadge(frame, block, activeShareCtx.shares.length);
      }
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  function closeShareModal() {
    if (els.blockShareModal) els.blockShareModal.classList.add('hidden');
    activeShareCtx = null;
  }

  function setupShareModal() {
    if (!els.blockShareModal) return;

    if (els.closeBlockShareModal) els.closeBlockShareModal.addEventListener('click', closeShareModal);
    if (els.doneBlockShareModal) els.doneBlockShareModal.addEventListener('click', closeShareModal);
    els.blockShareModal.addEventListener('click', (e) => {
      if (e.target === els.blockShareModal) closeShareModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.blockShareModal.classList.contains('hidden')) {
        closeShareModal();
      }
    });

    if (els.blockShareFilter) {
      els.blockShareFilter.addEventListener('input', () => {
        renderShareCandidatesList();
      });
    }
    if (els.blockShareCandidates) {
      els.blockShareCandidates.addEventListener('change', (e) => {
        const cb = e.target.closest('input[type="checkbox"]');
        if (!cb || !activeShareCtx) return;
        const uid = Number(cb.value);
        if (cb.checked) activeShareCtx.selectedIds.add(uid);
        else activeShareCtx.selectedIds.delete(uid);
        syncShareSubmitButton();
      });
    }

    if (els.blockShareForm) {
      els.blockShareForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeShareCtx) return;
        const userIds = [...activeShareCtx.selectedIds];
        if (userIds.length === 0) return;

        if (els.blockShareSubmit) els.blockShareSubmit.disabled = true;
        try {
          const { blockId, block, frame } = activeShareCtx;
          const permission = (els.blockSharePermission && els.blockSharePermission.value) || 'read';
          const res = await API.shareBlock(blockId, { user_ids: userIds, permission });
          if (Array.isArray(res.shares)) {
            activeShareCtx.shares = res.shares;
          } else if (res.share) {
            activeShareCtx.shares.unshift(res.share);
          }
          activeShareCtx.selectedIds.clear();
          renderBlockSharesList(activeShareCtx.shares);
          updateFrameShareBadge(frame, block, res.share_count !== undefined ? res.share_count : activeShareCtx.shares.length);
          renderShareCandidatesList();
          const addedCount = Array.isArray(res.added) ? res.added.length : userIds.length;
          const roleText = getShareRoleLabel(permission);
          UI.showToast(
            L(`${addedCount} kullanıcı ile "${roleText}" yetkisiyle paylaşıldı.`, `Shared with ${P(addedCount, 'user')} as ${roleText}.`),
            'success'
          );
        } catch (err) {
          UI.showToast(err.message, 'error');
        } finally {
          syncShareSubmitButton();
        }
      });
    }

    if (els.blockShareList) {
      els.blockShareList.addEventListener('change', async (e) => {
        const sel = e.target.closest('.share-role-select');
        if (!sel || !activeShareCtx) return;
        const targetUserId = sel.dataset.userId;
        const nextPerm = sel.value;
        const prevItem = activeShareCtx.shares.find(s => String(s.user_id) === String(targetUserId));
        const prevPerm = prevItem ? prevItem.permission : 'read';
        sel.disabled = true;
        try {
          const res = await API.updateBlockShare(activeShareCtx.blockId, targetUserId, nextPerm);
          if (prevItem) prevItem.permission = res.share ? res.share.permission : nextPerm;
          UI.showToast(L(`Yetki güncellendi: ${getShareRoleLabel(nextPerm)}`, `Permission updated: ${getShareRoleLabel(nextPerm)}`), 'success');
        } catch (err) {
          sel.value = prevPerm;
          UI.showToast(err.message, 'error');
        } finally {
          sel.disabled = false;
        }
      });

      els.blockShareList.addEventListener('click', async (e) => {
        const rmBtn = e.target.closest('.share-remove-btn');
        if (!rmBtn || !activeShareCtx) return;
        const targetUserId = rmBtn.dataset.userId;
        if (!targetUserId) return;
        rmBtn.disabled = true;
        try {
          const { blockId, block, frame } = activeShareCtx;
          const res = await API.unshareBlock(blockId, targetUserId);
          activeShareCtx.shares = activeShareCtx.shares.filter(s => String(s.user_id) !== String(targetUserId));
          renderBlockSharesList(activeShareCtx.shares);
          updateFrameShareBadge(frame, block, res.share_count !== undefined ? res.share_count : activeShareCtx.shares.length);
          renderShareCandidatesList();
          UI.showToast(L('Paylaşım kaldırıldı.', 'Share removed.'), 'info');
        } catch (err) {
          rmBtn.disabled = false;
          UI.showToast(err.message, 'error');
        }
      });
    }
  }

  // ==========================================
  // Paylaşılan Çerçeve Değişiklik Tarihçesi Modalı
  // ==========================================
  let activeHistoryCtx = null;

  function computeLineDiffPreview(oldText, newText) {
    const oldLines = (oldText === null || oldText === undefined ? '' : String(oldText)).split('\n');
    const newLines = (newText === null || newText === undefined ? '' : String(newText)).split('\n');
    let start = 0;
    while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) {
      start++;
    }
    let oldEnd = oldLines.length - 1;
    let newEnd = newLines.length - 1;
    while (oldEnd >= start && newEnd >= start && oldLines[oldEnd] === newLines[newEnd]) {
      oldEnd--;
      newEnd--;
    }
    const removed = oldLines.slice(start, oldEnd + 1);
    const added = newLines.slice(start, newEnd + 1);
    const MAX_LINES = 4;
    return {
      removed: removed.slice(0, MAX_LINES),
      removedMore: Math.max(0, removed.length - MAX_LINES),
      added: added.slice(0, MAX_LINES),
      addedMore: Math.max(0, added.length - MAX_LINES)
    };
  }

  function renderDiffHtml(oldVal, newVal, options = {}) {
    const hasOld = oldVal !== null && oldVal !== undefined && String(oldVal) !== '';
    const hasNew = newVal !== null && newVal !== undefined && String(newVal) !== '';
    if (!hasOld && !hasNew) return '';

    if (options.lineDiff && (String(oldVal || '').includes('\n') || String(newVal || '').includes('\n'))) {
      const diff = computeLineDiffPreview(oldVal, newVal);
      if (diff.removed.length === 0 && diff.added.length === 0) return '';
      let html = '<div class="history-diff">';
      diff.removed.forEach(line => {
        html += `<div class="history-diff-line history-diff-old">− ${escAttr(line || ' ')}</div>`;
      });
      if (diff.removedMore > 0) {
        html += `<div class="history-diff-more">${escAttr(L(`… ${diff.removedMore} silinen satır daha`, `… ${diff.removedMore} more removed lines`))}</div>`;
      }
      diff.added.forEach(line => {
        html += `<div class="history-diff-line history-diff-new">+ ${escAttr(line || ' ')}</div>`;
      });
      if (diff.addedMore > 0) {
        html += `<div class="history-diff-more">${escAttr(L(`… ${diff.addedMore} eklenen satır daha`, `… ${diff.addedMore} more added lines`))}</div>`;
      }
      html += '</div>';
      return html;
    }

    let html = '<div class="history-diff">';
    if (hasOld) {
      html += `<div class="history-diff-line history-diff-old">− ${escAttr(String(oldVal))}</div>`;
    }
    if (hasNew) {
      html += `<div class="history-diff-line history-diff-new">+ ${escAttr(String(newVal))}</div>`;
    }
    html += '</div>';
    return html;
  }

  function formatHistoryMeta(action) {
    switch (action) {
      case 'task_created': return { icon: '＋', kind: 'add', label: L('Görev ekledi', 'added a task') };
      case 'subtask_created': return { icon: '↳', kind: 'add', label: L('Alt görev ekledi', 'added a subtask') };
      case 'task_edited': return { icon: '✎', kind: 'edit', label: L('Görevi düzenledi', 'edited a task') };
      case 'task_deleted': return { icon: '🗑', kind: 'del', label: L('Görevi sildi', 'deleted a task') };
      case 'task_completed': return { icon: '✓', kind: 'done', label: L('Görevi tamamladı', 'completed a task') };
      case 'task_reopened': return { icon: '↺', kind: 'edit', label: L('Görevi tekrar açtı', 'reopened a task') };
      case 'task_starred': return { icon: '★', kind: 'note', label: L('Görevi yıldızladı', 'starred a task') };
      case 'task_unstarred': return { icon: '☆', kind: 'edit', label: L('Yıldızı kaldırdı', 'unstarred a task') };
      case 'task_tags_changed': return { icon: '🏷', kind: 'edit', label: L('Etiketleri değiştirdi', 'updated tags on') };
      case 'task_format_changed': return { icon: 'Aa', kind: 'edit', label: L('Biçimi değiştirdi', 'changed formatting on') };
      case 'task_reordered': return { icon: '↕', kind: 'edit', label: L('Görev sırasını değiştirdi', 'reordered tasks') };
      case 'task_note_added': return { icon: '💬', kind: 'note', label: L('Takip notu ekledi', 'added a note to') };
      case 'task_note_edited': return { icon: '💬', kind: 'edit', label: L('Takip notunu düzenledi', 'edited a note on') };
      case 'task_note_deleted': return { icon: '💬', kind: 'del', label: L('Takip notunu sildi', 'deleted a note on') };
      case 'note_edited': return { icon: '📝', kind: 'edit', label: L('Not içeriğini güncelledi', 'edited the note content') };
      case 'note_completed': return { icon: '✓', kind: 'done', label: L('Notu tamamlandı işaretledi', 'marked the note completed') };
      case 'note_reopened': return { icon: '↺', kind: 'edit', label: L('Notu tekrar aktife aldı', 'reopened the note') };
      case 'frame_renamed': return { icon: '✎', kind: 'edit', label: L('Çerçeve başlığını değiştirdi', 'renamed the frame') };
      case 'frame_format_changed': return { icon: 'Aa', kind: 'edit', label: L('Not biçimini değiştirdi', 'changed note formatting') };
      case 'share_added': return { icon: '👥', kind: 'share', label: L('Paylaşım ekledi', 'shared frame with') };
      case 'share_updated': return { icon: '🔑', kind: 'share', label: L('Paylaşım yetkisini güncelledi', 'updated permission for') };
      case 'share_removed': return { icon: '✕', kind: 'del', label: L('Paylaşımı kaldırdı', 'removed access for') };
      default: return { icon: '•', kind: 'edit', label: action };
    }
  }

  function formatHistoryEntry(entry) {
    const meta = formatHistoryMeta(entry.action);
    const username = entry.actor_username || L('bilinmeyen', 'unknown');
    const hasDisp = entry.actor_display_name && entry.actor_display_name.toLowerCase() !== username.toLowerCase();
    const actorName = hasDisp ? entry.actor_display_name : username;
    const whenText = entry.created_at ? UI.formatDate(entry.created_at) : '';
    const isShareAction = entry.action === 'share_added' || entry.action === 'share_updated' || entry.action === 'share_removed';
    const showTarget = entry.target_title && entry.action !== 'note_edited' && entry.action !== 'note_completed' && entry.action !== 'note_reopened' && entry.action !== 'frame_renamed' && entry.action !== 'frame_format_changed';

    const oldDiffVal = isShareAction && entry.old_value ? getShareRoleLabel(entry.old_value) : entry.old_value;
    const newDiffVal = isShareAction && entry.new_value ? getShareRoleLabel(entry.new_value) : entry.new_value;

    let diffHtml = '';
    if (entry.action === 'task_deleted') {
      diffHtml = '';
    } else if (entry.action === 'note_edited') {
      diffHtml = renderDiffHtml(oldDiffVal, newDiffVal, { lineDiff: true });
    } else if (entry.action === 'task_created' || entry.action === 'subtask_created') {
      diffHtml = newDiffVal ? renderDiffHtml(null, newDiffVal) : '';
    } else if (entry.action === 'share_added') {
      diffHtml = newDiffVal ? renderDiffHtml(null, newDiffVal) : '';
    } else if (entry.action === 'share_removed') {
      diffHtml = oldDiffVal ? renderDiffHtml(oldDiffVal, null) : '';
    } else {
      diffHtml = renderDiffHtml(oldDiffVal, newDiffVal);
    }

    const row = document.createElement('div');
    row.className = 'history-item';
    row.innerHTML = `
      <span class="history-icon kind-${escAttr(meta.kind)}">${escAttr(meta.icon)}</span>
      <div class="history-content">
        <div class="history-head">
          <span class="history-actor">${escAttr(actorName)}${hasDisp ? `<span class="history-actor-handle">@${escAttr(username)}</span>` : ''}</span>
          <span class="history-time">${escAttr(whenText)}</span>
        </div>
        <div class="history-summary">
          ${escAttr(meta.label)}${showTarget ? `: <span class="history-target">${escAttr(entry.target_title)}</span>` : ''}
        </div>
        ${diffHtml}
      </div>
    `;
    return row;
  }

  function renderBlockHistory() {
    if (!els.blockHistoryList || !activeHistoryCtx) return;
    const { items, filterUserId } = activeHistoryCtx;
    const filtered = filterUserId
      ? items.filter(it => String(it.user_id) === String(filterUserId))
      : items;

    if (els.blockHistoryCount) {
      els.blockHistoryCount.textContent = String(filtered.length);
    }

    els.blockHistoryList.innerHTML = '';
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'history-empty';
      empty.textContent = L('Henüz kayıtlı değişiklik yok.', 'No recorded changes yet.');
      els.blockHistoryList.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach(entry => {
      frag.appendChild(formatHistoryEntry(entry));
    });
    els.blockHistoryList.appendChild(frag);
  }

  function syncHistoryActorFilter(items) {
    if (!els.blockHistoryActorFilter || !activeHistoryCtx) return;
    const actors = new Map();
    items.forEach(it => {
      const uid = String(it.user_id || '');
      if (!uid || actors.has(uid)) return;
      const uname = it.actor_username || L('bilinmeyen', 'unknown');
      const disp = it.actor_display_name && it.actor_display_name.toLowerCase() !== uname.toLowerCase()
        ? `${it.actor_display_name} (@${uname})`
        : `@${uname}`;
      actors.set(uid, disp);
    });

    if (actors.size < 2) {
      els.blockHistoryActorFilter.classList.add('hidden');
      activeHistoryCtx.filterUserId = '';
      return;
    }

    const prev = activeHistoryCtx.filterUserId && actors.has(activeHistoryCtx.filterUserId)
      ? activeHistoryCtx.filterUserId
      : '';
    activeHistoryCtx.filterUserId = prev;
    els.blockHistoryActorFilter.innerHTML = `<option value="">${escAttr(L('Tüm kullanıcılar', 'All users'))}</option>` +
      [...actors.entries()].map(([uid, label]) => `<option value="${escAttr(uid)}"${uid === prev ? ' selected' : ''}>${escAttr(label)}</option>`).join('');
    els.blockHistoryActorFilter.classList.remove('hidden');
  }

  async function loadBlockHistory(blockId) {
    if (!els.blockHistoryList) return;
    els.blockHistoryList.innerHTML = `<div class="history-empty">${escAttr(L('Yükleniyor...', 'Loading...'))}</div>`;
    try {
      const res = await API.getBlockHistory(blockId, 100);
      if (!activeHistoryCtx || activeHistoryCtx.blockId !== Number(blockId)) return;
      const items = Array.isArray(res.history) ? res.history : [];
      activeHistoryCtx.items = items;
      syncHistoryActorFilter(items);
      renderBlockHistory();
    } catch (err) {
      if (activeHistoryCtx && activeHistoryCtx.blockId === Number(blockId)) {
        els.blockHistoryList.innerHTML = `<div class="history-empty">${escAttr(err.message)}</div>`;
      }
      UI.showToast(err.message, 'error');
    }
  }

  async function openHistoryModal(blockId) {
    if (!els.blockHistoryModal) return;
    const block = state.blocks.find(b => b.id == blockId);
    activeHistoryCtx = { blockId: Number(blockId), items: [], filterUserId: '' };

    if (els.blockHistoryFrameName) {
      const label = (block && block.title && block.title.trim())
        ? block.title.trim()
        : (block && block.type === 'list' ? L('Görev Listesi', 'Task List') : L('Not Çerçevesi', 'Note Frame'));
      els.blockHistoryFrameName.textContent = label;
    }
    if (els.blockHistoryCount) els.blockHistoryCount.textContent = '0';
    if (els.blockHistoryActorFilter) els.blockHistoryActorFilter.classList.add('hidden');
    els.blockHistoryModal.classList.remove('hidden');

    await loadBlockHistory(blockId);
  }

  function closeHistoryModal() {
    if (els.blockHistoryModal) els.blockHistoryModal.classList.add('hidden');
    activeHistoryCtx = null;
  }

  function setupHistoryModal() {
    if (!els.blockHistoryModal) return;
    if (els.closeBlockHistoryModal) els.closeBlockHistoryModal.addEventListener('click', closeHistoryModal);
    if (els.doneBlockHistoryModal) els.doneBlockHistoryModal.addEventListener('click', closeHistoryModal);
    els.blockHistoryModal.addEventListener('click', (e) => {
      if (e.target === els.blockHistoryModal) closeHistoryModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.blockHistoryModal.classList.contains('hidden')) {
        closeHistoryModal();
      }
    });
    if (els.refreshBlockHistoryBtn) {
      els.refreshBlockHistoryBtn.addEventListener('click', () => {
        if (activeHistoryCtx) loadBlockHistory(activeHistoryCtx.blockId);
      });
    }
    if (els.blockHistoryActorFilter) {
      els.blockHistoryActorFilter.addEventListener('change', () => {
        if (!activeHistoryCtx) return;
        activeHistoryCtx.filterUserId = els.blockHistoryActorFilter.value || '';
        renderBlockHistory();
      });
    }
  }

  function setupTaskNotesModal() {
    if (!els.taskNotesModal) return;

    // Takip notu ikonu (.mini-notes-pill / .mini-notes-btn) üzerine gelince son notu popup'ta göster
    if (els.blocksList) {
      els.blocksList.addEventListener('mouseover', (e) => {
        const trigger = e.target.closest('.mini-notes-pill, .mini-notes-btn');
        if (!trigger) return;
        if (trigger === hoverPreviewTrigger) return;
        const row = trigger.closest('.mini-task');
        if (!row || !row.dataset.id) return;
        const task = findTaskByIdInBlocks(row.dataset.id);
        if (task && Array.isArray(task.notes) && task.notes.length > 0) {
          showNoteHoverPreview(trigger, task);
        } else {
          hideNoteHoverPreview();
        }
      });

      els.blocksList.addEventListener('mouseout', (e) => {
        if (!hoverPreviewTrigger) return;
        const leftTrigger = e.target.closest('.mini-notes-pill, .mini-notes-btn');
        if (!leftTrigger || leftTrigger !== hoverPreviewTrigger) return;
        const nextEl = e.relatedTarget;
        if (nextEl && hoverPreviewTrigger.contains(nextEl)) return;
        hideNoteHoverPreview();
      });

      els.blocksList.addEventListener('pointerdown', hideNoteHoverPreview);
    }
    window.addEventListener('scroll', hideNoteHoverPreview, true);
    window.addEventListener('blur', hideNoteHoverPreview);

    if (els.closeTaskNotesModal) {
      els.closeTaskNotesModal.addEventListener('click', closeTaskNotesModal);
    }
    els.taskNotesModal.addEventListener('click', (e) => {
      if (e.target === els.taskNotesModal) closeTaskNotesModal();
    });

    // Enter -> hemen ekle, Shift+Enter -> yeni satır
    if (els.taskNoteInput) {
      els.taskNoteInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          if (els.taskNotesForm) els.taskNotesForm.requestSubmit();
        }
      });
    }

    // Yeni not ekle
    if (els.taskNotesForm) {
      els.taskNotesForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeNotesCtx) return;
        const text = (els.taskNoteInput && els.taskNoteInput.value || '').trim();
        if (!text) return;

        if (els.taskNoteAddBtn) els.taskNoteAddBtn.disabled = true;
        try {
          const { taskId, task, frame } = activeNotesCtx;
          const res = await API.addTaskNote(taskId, text);
          task.notes = Array.isArray(res.notes) ? res.notes : [res.note, ...(task.notes || [])];
          if (els.taskNoteInput) {
            els.taskNoteInput.value = '';
            els.taskNoteInput.focus();
          }
          renderTaskNotesList(task.notes, activeNotesCtx.caps);
          syncRowNotesBadge(taskId, task.notes.length);
          if (frame) setSaveHint(frame, L('Not eklendi ✔', 'Note added ✔'));
        } catch (err) {
          UI.showToast(err.message, 'error');
        } finally {
          if (els.taskNoteAddBtn) els.taskNoteAddBtn.disabled = false;
        }
      });
    }

    // Not listesi içi düzenleme & silme (delegation)
    if (els.taskNotesList) {
      els.taskNotesList.addEventListener('click', async (e) => {
        if (!activeNotesCtx) return;
        const btn = e.target.closest('button[data-note-action]');
        if (!btn) return;
        const item = btn.closest('.task-note-item');
        if (!item) return;
        const noteId = Number(item.dataset.noteId);
        const action = btn.dataset.noteAction;
        const { taskId, task, frame } = activeNotesCtx;
        const noteObj = (task.notes || []).find(n => Number(n.id) === noteId);
        if (!noteObj) return;

        if (action === 'delete') {
          const confirmed = await UI.confirmAction({
            title: L('Notu Sil', 'Delete Note'),
            message: L('Bu görev notunu silmek istediğinizden emin misiniz?', 'Are you sure you want to delete this task note?'),
            confirmText: L('Evet, Sil', 'Yes, Delete')
          });
          if (!confirmed) return;

          try {
            await API.deleteTaskNote(taskId, noteId);
            task.notes = (task.notes || []).filter(n => Number(n.id) !== noteId);
            renderTaskNotesList(task.notes, activeNotesCtx.caps);
            syncRowNotesBadge(taskId, task.notes.length);
            if (frame) setSaveHint(frame, L('Not silindi', 'Note deleted'));
          } catch (err) {
            UI.showToast(err.message, 'error');
          }
          return;
        }

        if (action === 'edit') {
          if (item.querySelector('.task-note-edit-wrap')) return;
          const contentEl = item.querySelector('.task-note-content');
          if (!contentEl) return;
          contentEl.classList.add('hidden');

          const wrap = document.createElement('div');
          wrap.className = 'task-note-edit-wrap';
          wrap.innerHTML = `
            <textarea class="task-note-edit-textarea" rows="3" maxlength="4000"></textarea>
            <div class="task-note-edit-btns">
              <button type="button" class="btn btn-secondary btn-sm" data-note-action="cancel-edit">${L('Vazgeç', 'Cancel')}</button>
              <button type="button" class="btn btn-primary btn-sm" data-note-action="save-edit">${L('Kaydet', 'Save')}</button>
            </div>
          `;
          const ta = wrap.querySelector('.task-note-edit-textarea');
          ta.value = noteObj.content || '';
          item.appendChild(wrap);
          ta.focus();
          ta.setSelectionRange(ta.value.length, ta.value.length);

          ta.addEventListener('keydown', (ke) => {
            if (ke.key === 'Enter' && !ke.shiftKey) {
              ke.preventDefault();
              wrap.querySelector('[data-note-action="save-edit"]')?.click();
            } else if (ke.key === 'Escape') {
              ke.stopPropagation();
              wrap.querySelector('[data-note-action="cancel-edit"]')?.click();
            }
          });
          return;
        }

        if (action === 'cancel-edit') {
          item.querySelector('.task-note-edit-wrap')?.remove();
          item.querySelector('.task-note-content')?.classList.remove('hidden');
          return;
        }

        if (action === 'save-edit') {
          const ta = item.querySelector('.task-note-edit-textarea');
          const nextText = (ta && ta.value || '').trim();
          if (!nextText) {
            UI.showToast(L('Not içeriği boş olamaz.', 'Note content cannot be empty.'), 'error');
            return;
          }
          try {
            const res = await API.updateTaskNote(taskId, noteId, nextText);
            if (res.note) {
              noteObj.content = res.note.content;
              noteObj.updated_at = res.note.updated_at;
            }
            renderTaskNotesList(task.notes, activeNotesCtx.caps);
            if (frame) setSaveHint(frame, L('Not güncellendi ✔', 'Note updated ✔'));
          } catch (err) {
            UI.showToast(err.message, 'error');
          }
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && els.taskNotesModal && !els.taskNotesModal.classList.contains('hidden')) {
        const confirmModal = document.getElementById('confirm-modal');
        if (confirmModal && !confirmModal.classList.contains('hidden')) return;
        closeTaskNotesModal();
      }
    });
  }

  // Çerçeve içi arama çubuğunu temizleyip kapatır
  function closeFrameSearch(frame, block) {
    if (!frame) return;
    const blockId = frame.dataset.id;
    const fs = getFrameSearch(blockId);
    fs.open = false;
    fs.query = '';
    fs.matchIndex = -1;

    const btn = frame.querySelector('.btn-frame-search');
    if (btn) btn.classList.remove('active');
    const bar = frame.querySelector('.block-search-bar');
    if (bar) {
      bar.classList.add('hidden');
      const inp = bar.querySelector('.block-search-input');
      if (inp) inp.value = '';
    }

    if (block && block.type === 'list') {
      renderBlockTasksForFrame(frame, block);
    } else if (block && block.type === 'note') {
      updateNoteFrameSearchUI(frame, block);
    }
  }

  // Çerçevenin görev listesini state'ten yeniden çizer (kolon bilgisi korunur)
  function renderBlockTasksForFrame(frame, block) {
    if (!frame || !block) return;
    const tasksEl = frame.querySelector('.block-tasks');
    if (!tasksEl) return; // not çerçevesi

    const cols = Math.max(1, Math.min(3, Number(block.columns) || 1));
    tasksEl.classList.remove('cols-1', 'cols-2', 'cols-3');
    tasksEl.classList.add(`cols-${cols}`);
    renderBlockTasks(tasksEl, block.tasks || [], cols, block.id, frame);
    updateCanvasHeight();
  }

  // Tab → üstündeki görevin altına al; Shift+Tab → üst seviyeye yükselt
  async function indentTask(row, outdent) {
    if (!row || !state.activeId) return;
    const frame = row.closest('.block-frame');
    const block = state.blocks.find(b => b.id == frame.dataset.id);
    const task = block && (block.tasks || []).find(t => t.id == row.dataset.id);
    if (!task) return;

    // Yazılan ama henüz debounce'da bekleyen metin: state v9b düzeltmesiyle güncel.
    const typedEl = row.querySelector('.mini-task-input');
    if (typedEl && task.title !== typedEl.value) task.title = typedEl.value;

    if (outdent) {
      if (!task.parent_id) { // zaten üst seviye
        return;
      }
      task.parent_id = null;
    } else {
      if (task.parent_id) return; // alt görevin alt görevi yapılamaz (tek seviye)

      // Ekranda kendinden önceki EN YAKIN üst seviye görev
      const tasks = block.tasks || [];
      const idx = tasks.findIndex(t => t.id == task.id);
      for (let i = idx - 1; i >= 0; i--) {
        if (!tasks[i].parent_id) {
          task.parent_id = tasks[i].id;
          break;
        }
      }
      if (!task.parent_id) return; // üstünde görev yok → girinti yapılamaz
    }

    const wasSub = !!task.parent_id;
    try {
      await API.updateTask(task.id, { parent_id: task.parent_id === undefined ? null : task.parent_id || null });
      renderBlockTasksForFrame(frame, block);
      setSaveHint(frame, wasSub ? L('Alt görev yapıldı ↳', "Made a subtask ↳") : L('Üst seviyeye alındı ✔', "Moved to top level ✔"));

      // Odak ve imleç yeni satıra taşınır (Tab'a basıp basmaya devam edilebilsin)
      const newRow = frame.querySelector(`.mini-task[data-id="${task.id}"]`);
      const newInput = newRow && newRow.querySelector('.mini-task-input');
      if (newInput) {
        newInput.focus();
        newInput.setSelectionRange(newInput.value.length, newInput.value.length);
      }
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  // ↳ Alt görev ekle: hedefin altına geçici satır açar, Enter ile kaydeder
  function startSubTaskEdit(targetRow, frame) {
    if (!targetRow || !frame || !state.activeId) return;
    if (frame.querySelector('.mini-task.pending')) return; // zaten açık

    const block = state.blocks.find(b => b.id == frame.dataset.id);
    if (!block) return;

    const targetTask = (block.tasks || []).find(t => t.id == targetRow.dataset.id);
    // Hedef kendisi bir alt görevse yeni alt görev onun ÜSTÜNE bağlanır (tek seviye)
    const parentRef = targetTask && targetTask.parent_id ? targetTask.parent_id : String(targetRow.dataset.id);

    // Hedef alt görev ise gerçek üst görevin satırı: DOM'da bul (filtrede gizliyse targetRow'a bağla)
    const parentRow = frame.querySelector(`.mini-task[data-id="${parentRef}"]`) || targetRow;
    if (!parentRow) return;

    // Pending satırı üst görevin GRUBUNUN sonuna koyar (üst + alt görev zincirinin ardına)
    let anchor = parentRow;
    let sib = anchor.nextElementSibling;
    while (sib && sib.classList.contains('mini-task') && sib.classList.contains('subtask')) {
      anchor = sib;
      sib = sib.nextElementSibling;
    }

    // Kolon seçicileriyle aynı kategori/öncelik
    const catSel = frame.querySelector('.add-cat-select');
    const prioSel = frame.querySelector('.add-prio-select');
    const category = (catSel && catSel.value) || 'Genel';
    const priority = (prioSel && prioSel.value) || 'medium';

    const pending = document.createElement('div');
    pending.className = 'mini-task subtask pending';
    pending.innerHTML = `
      <span class="pending-arrow">↳</span>
      <textarea class="mini-task-input pending-input" rows="1" maxlength="2000" placeholder="${L("Alt görev yaz, Enter'a basın (Esc: vazgeç)", "Type a subtask, press Enter (Esc: cancel)")}"></textarea>
      <button type="button" class="mini-delete-btn" data-action="cancel-subtask" title="${L("Vazgeç", "Cancel")}">×</button>
    `;
    anchor.insertAdjacentElement('afterend', pending);

    const inputEl = pending.querySelector('textarea');
    autoGrowTaskInput(inputEl);
    inputEl.focus();

    let closed = false;
    const finish = async (commit) => {
      if (closed) return;
      closed = true;
      const title = inputEl.value.trim();
      pending.remove();

      if (!commit || !title) {
        setSaveHint(frame, '');
        return;
      }

      try {
        const parsed = extractInlineTags(title);
        const res = await API.createTask({
          title: parsed.title,
          block_id: frame.dataset.id,
          parent_id: parentRef,
          category,
          priority,
          tags: parsed.tags
        });
        if (res.task) block.tasks.push(res.task);
        if (parsed.tags.length) await loadUserTags();
        renderTagFilterBar();
        renderBlockTasksForFrame(frame, block);
        setSaveHint(frame, L('Alt görev eklendi ↳', "Subtask added ↳"));
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    };

    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        finish(true);
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        finish(false);
      }
    });
    inputEl.addEventListener('input', () => autoGrowTaskInput(inputEl));

    // Düzenleme bitince boşsa vazgeç; yazılıysa kaydet
    inputEl.addEventListener('blur', () => {
      setTimeout(() => { if (!closed) finish(true); }, 60);
    });
  }

  // Çerçeveye bir veya birden çok görevi (ayrı satırlar / virgüller) ekler
  // Kategori ve öncelik, çerçevenin hızlı ekleme çubuğundaki seçimlerden alınır
  async function createTasksInFrame(frame, titles) {
    if (!frame || !titles.length) return;
    const catSel = frame.querySelector('.add-cat-select');
    const prioSel = frame.querySelector('.add-prio-select');
    const category = (catSel && catSel.value) || 'Genel';
    const priority = (prioSel && prioSel.value) || 'medium';
    const block = state.blocks.find(b => b.id == frame.dataset.id);

    try {
      let hadTags = false;
      const selectedFilterTags = getSelectedTagNames();
      // Sondan başa ekleyerek çoklu yapıştırmada da üstte orijinal sırasını (A, B, C) koru
      for (let i = titles.length - 1; i >= 0; i--) {
        const parsed = extractInlineTags(titles[i]);
        if (parsed.tags.length) hadTags = true;
        const mergedTags = mergeUniqueTags(selectedFilterTags, parsed.tags);
        const res = await API.createTask({
          title: parsed.title,
          block_id: frame.dataset.id,
          category,
          priority,
          tags: mergedTags
        });
        if (block && res && res.task) {
          if (!Array.isArray(block.tasks)) block.tasks = [];
          block.tasks.unshift(res.task);
        }
      }

      if (hadTags) await loadUserTags();
      renderTagFilterBar();
      updateGlobalSearchCounter();
      if (block) {
        renderBlockTasksForFrame(frame, block);
      } else {
        await selectPage(state.activeId);
      }
      if (titles.length > 1) {
        UI.showToast(L(`${titles.length} görev listeye eklendi! ✨`, `${P(titles.length, 'task')} added! ✨`), 'success');
      } else {
        UI.showToast(L('Görev listeye eklendi! ✨', "Task added! ✨"), 'success');
      }
    } catch (err) {
      UI.showToast(err.message, 'error');
      await selectPage(state.activeId);
    }
  }

  // Paylaşılan detaylı görev modalını BU çerçeveye hedefleyerek açar.
  // Gönderi app.js'deki form submit'i yapar; hedef çerçeve form.dataset.blockId'den okunur.
  function openDetailAddModal(frame) {
    const modal = document.getElementById('task-modal');
    const form = document.getElementById('task-modal-form');
    if (!modal || !form) return;

    form.reset();
    form.dataset.blockId = frame ? frame.dataset.id : '';

    const modalTitleEl = document.getElementById('modal-title');
    const idInput = document.getElementById('modal-task-id');
    const titleInput = document.getElementById('modal-task-title');
    const catSel = document.getElementById('modal-task-category');
    const prioSel = document.getElementById('modal-task-priority');
    const frameCat = frame && frame.querySelector('.add-cat-select');
    const framePrio = frame && frame.querySelector('.add-prio-select');

    if (modalTitleEl) modalTitleEl.textContent = L('Detaylı Görev Ekle', "Add Detailed Task");
    if (idInput) idInput.value = '';
    if (catSel && frameCat) catSel.value = frameCat.value || 'Genel';
    if (prioSel && framePrio) prioSel.value = framePrio.value || 'medium';

    window.dispatchEvent(new CustomEvent('taskmodal:opened'));
    modal.classList.remove('hidden');
    if (titleInput) titleInput.focus();
  }

  async function addFrame(type) {
    if (!state.activeId) {
      UI.showToast(L('Önce bir sayfa seçin veya oluşturun.', "First select or create a page."), 'error');
      return;
    }
    try {
      computeGrid();
      const res = await API.createBlock(state.activeId, type);
      const pos = defaultPos(state.blocks.length);
      state.blocks.push({ ...res.block, pos_x: pos.x, pos_y: pos.y, tasks: [] });

      // Yeni tuval yüksekliğini hesaplayıp render et
      const previousMin = els.blocksList.style.minHeight;
      els.blocksList.querySelector('.blocks-empty')?.remove();
      els.blocksList.style.minHeight = `${pos.y + 340}px`;
      els.blocksList.appendChild(createBlockFrame(state.blocks[state.blocks.length - 1], state.blocks.length - 1));
      els.blocksList.style.minHeight = previousMin;
      updateCanvasHeight();

      const frame = els.blocksList.querySelector(`.block-frame[data-id="${res.block.id}"]`);
      if (frame) {
        frame.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const focusEl = type === 'list'
          ? frame.querySelector('.add-task-input')
          : frame.querySelector('.block-note-input');
        if (focusEl) focusEl.focus();
      }
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  return {};
})();
