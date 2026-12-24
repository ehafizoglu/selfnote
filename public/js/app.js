/**
 * SelfNote Main Application Logic
 */
document.addEventListener('DOMContentLoaded', () => {
  // App State
  const state = {
    user: null,
    categories: [],
    tags: [],
    modalTags: [],
    theme: localStorage.getItem('selfnote_theme') || 'dark',
    density: localStorage.getItem('selfnote_density') === 'normal' ? 'normal' : 'compact',
    categoryColorMap: {}
  };

  // Elements - Screens
  const authScreen = document.getElementById('auth-screen');
  const appScreen = document.getElementById('app-screen');

  // Elements - Auth
  const tabLoginBtn = document.getElementById('tab-login-btn');
  const tabRegisterBtn = document.getElementById('tab-register-btn');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const loginUsernameInput = document.getElementById('login-username');
  const loginPasswordInput = document.getElementById('login-password');
  const regDisplayNameInput = document.getElementById('reg-displayName');
  const regUsernameInput = document.getElementById('reg-username');
  const regPasswordInput = document.getElementById('reg-password');
  const logoutBtn = document.getElementById('logout-btn');
  const userAvatar = document.getElementById('user-avatar');
  const userDisplayName = document.getElementById('user-display-name');

  // Elements - Theme & Actions
  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  const densityToggleBtn = document.getElementById('density-toggle-btn');
  const densityToggleLabel = document.getElementById('density-toggle-label');
  const exportBtn = document.getElementById('export-btn');
  const importBtn = document.getElementById('import-btn');

  // Elements - Import Modal
  const importModal = document.getElementById('import-modal');
  const importForm = document.getElementById('import-form');
  const closeImportModalBtn = document.getElementById('close-import-modal-btn');
  const cancelImportModalBtn = document.getElementById('cancel-import-modal-btn');
  const importDropzone = document.getElementById('import-dropzone');
  const importFileInput = document.getElementById('import-file-input');
  const importFileName = document.getElementById('import-file-name');
  const importPreview = document.getElementById('import-preview');
  const submitImportBtn = document.getElementById('submit-import-btn');
  let parsedImportData = null;

  // Elements - Task Modal (Sayfalar -> çerçeveye görev ekleme için paylaşılan)
  const taskModal = document.getElementById('task-modal');
  const taskModalForm = document.getElementById('task-modal-form');
  const closeModalBtn = document.getElementById('close-modal-btn');
  const cancelModalBtn = document.getElementById('cancel-modal-btn');
  const modalTaskId = document.getElementById('modal-task-id');
  const modalTaskTitle = document.getElementById('modal-task-title');
  const modalTaskDesc = document.getElementById('modal-task-desc');
  const modalTaskCategory = document.getElementById('modal-task-category');
  const modalTaskPriority = document.getElementById('modal-task-priority');
  const modalTaskDue = document.getElementById('modal-task-due');
  const modalTaskStarred = document.getElementById('modal-task-starred');
  const btnNewCategory = document.getElementById('btn-new-category');
  const modalTagBox = document.getElementById('modal-tag-box');
  const modalTagChips = document.getElementById('modal-tag-chips');
  const modalTagInput = document.getElementById('modal-task-tag-input');
  const modalTagSuggestions = document.getElementById('modal-tag-suggestions');

  // Elements - Category Modal
  const categoryModal = document.getElementById('category-modal');
  const categoryForm = document.getElementById('category-form');
  const closeCatModalBtn = document.getElementById('close-cat-modal-btn');
  const cancelCatModalBtn = document.getElementById('cancel-cat-modal-btn');
  const newCatName = document.getElementById('new-cat-name');

  // Apply Initial Theme & Density
  document.documentElement.setAttribute('data-theme', state.theme);
  document.documentElement.setAttribute('data-density', state.density);

  function syncDensityUI() {
    const isCompact = state.density === 'compact';
    document.documentElement.setAttribute('data-density', state.density);
    if (densityToggleBtn) {
      densityToggleBtn.classList.toggle('active', isCompact);
      densityToggleBtn.setAttribute('aria-pressed', String(isCompact));
    }
    if (densityToggleLabel) {
      densityToggleLabel.textContent = isCompact ? L('Kompakt', 'Compact') : L('Normal', 'Normal');
    }
  }

  // ==========================================
  // Initialization & Auth Flow
  // ==========================================
  async function switchLanguage(lang) {
    if (lang === LANG) return;
    I18N.set(lang);
    syncDensityUI();
    if (API.getToken()) {
      await loadCategories();
      renderModalTagSuggestions();
    }
    window.dispatchEvent(new CustomEvent('lang:change'));
  }

  async function init() {
    I18N.collect();
    I18N.apply();
    syncDensityUI();
    document.querySelectorAll('.lang-btn').forEach(b => b.addEventListener('click', () => switchLanguage(b.dataset.lang)));
    setupEventListeners();
    setupUserMenu();
    setupChangePasswordModal();

    const token = API.getToken();
    if (!token) {
      showAuthScreen();
      return;
    }

    try {
      const data = await API.getMe();
      if (data.user) {
        state.user = data.user;
        showAppScreen({ sharedInit: true });
        await loadInitialData();
      } else {
        showAuthScreen();
      }
    } catch (err) {
      showAuthScreen();
    }
  }

  function showAuthScreen() {
    stopHeartbeat(false);
    authScreen.classList.remove('hidden');
    appScreen.classList.add('hidden');
    loginUsernameInput.focus();
  }

  // Active time-in-app heartbeat tracker (excludes background tabs & >5 min idle time)
  const HEARTBEAT_INTERVAL_MS = 30000;
  const IDLE_LIMIT_MS = 5 * 60 * 1000;
  let heartbeatTimer = null;
  let activeTickStartMs = null;
  let pendingActiveMs = 0;
  let lastInteractionMs = Date.now();
  let lastInteractionRecordMs = 0;
  let sessionStartedSent = false;
  let activityListenersBound = false;

  function recordInteraction() {
    const now = Date.now();
    if (now - lastInteractionRecordMs < 5000) return;
    lastInteractionRecordMs = now;
    if (activeTickStartMs !== null) {
      const end = Math.min(now, lastInteractionMs + IDLE_LIMIT_MS);
      if (end > activeTickStartMs) pendingActiveMs += end - activeTickStartMs;
      activeTickStartMs = document.hidden ? null : now;
    } else if (!document.hidden && API.getToken()) {
      activeTickStartMs = now;
    }
    lastInteractionMs = now;
  }

  function collectActiveSeconds() {
    const now = Date.now();
    if (activeTickStartMs !== null) {
      const end = Math.min(now, lastInteractionMs + IDLE_LIMIT_MS);
      if (end > activeTickStartMs) pendingActiveMs += end - activeTickStartMs;
    }
    activeTickStartMs = (!document.hidden && API.getToken() && (now - lastInteractionMs) < IDLE_LIMIT_MS)
      ? now
      : null;
    const sec = Math.floor(pendingActiveMs / 1000);
    pendingActiveMs -= sec * 1000;
    return sec;
  }

  function flushHeartbeat({ keepalive = false, minSec = 1 } = {}) {
    const token = API.getToken();
    if (!token) return;
    const deltaSec = collectActiveSeconds();
    if (deltaSec < minSec) return;
    const payload = {
      deltaSec: Math.min(deltaSec, 90),
      isNewSession: !sessionStartedSent
    };
    sessionStartedSent = true;
    fetch('/api/auth/heartbeat', {
      method: 'POST',
      keepalive: Boolean(keepalive),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token
      },
      body: JSON.stringify(payload)
    }).catch(() => {});
  }

  function bindActivityListeners() {
    if (activityListenersBound) return;
    activityListenersBound = true;
    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => {
      document.addEventListener(ev, recordInteraction, { passive: true });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        flushHeartbeat({ keepalive: true, minSec: 2 });
        activeTickStartMs = null;
      } else if (API.getToken()) {
        lastInteractionMs = Date.now();
        activeTickStartMs = Date.now();
      }
    });
    window.addEventListener('pagehide', () => {
      flushHeartbeat({ keepalive: true, minSec: 2 });
    });
  }

  function startHeartbeat() {
    bindActivityListeners();
    sessionStartedSent = false;
    lastInteractionMs = Date.now();
    lastInteractionRecordMs = Date.now();
    activeTickStartMs = document.hidden ? null : Date.now();
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(() => {
      if (document.hidden || !API.getToken()) return;
      flushHeartbeat({ minSec: 5 });
    }, HEARTBEAT_INTERVAL_MS);
  }

  function stopHeartbeat(flushFirst = false) {
    if (flushFirst) flushHeartbeat({ keepalive: true, minSec: 2 });
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    activeTickStartMs = null;
    pendingActiveMs = 0;
    sessionStartedSent = false;
  }

  // Account menu: opens on hover on desktop and on click/tap on touch devices
  function setupUserMenu() {
    const menu = document.getElementById('user-menu');
    const btn = document.getElementById('user-profile-btn');
    if (!menu || !btn) return;
    const setOpen = (open) => { menu.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); setOpen(!menu.classList.contains('open')); });
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(!menu.classList.contains('open')); } });
    document.addEventListener('click', (e) => { if (!menu.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
    const changePwdBtn = document.getElementById('um-change-password');
    if (changePwdBtn) changePwdBtn.addEventListener('click', () => { setOpen(false); openChangePasswordModal(); });
    const out = document.getElementById('um-logout');
    if (out) out.addEventListener('click', () => { setOpen(false); document.getElementById('logout-btn').click(); });
  }

  function openChangePasswordModal() {
    const modal = document.getElementById('change-password-modal');
    const form = document.getElementById('change-password-form');
    const errEl = document.getElementById('cp-error');
    const curInp = document.getElementById('cp-current-password');
    if (!modal || !form) return;
    form.reset();
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    modal.classList.remove('hidden');
    if (curInp) setTimeout(() => curInp.focus(), 40);
  }

  function closeChangePasswordModal() {
    const modal = document.getElementById('change-password-modal');
    const form = document.getElementById('change-password-form');
    const errEl = document.getElementById('cp-error');
    if (modal) modal.classList.add('hidden');
    if (form) form.reset();
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  }

  function setupChangePasswordModal() {
    const modal = document.getElementById('change-password-modal');
    const form = document.getElementById('change-password-form');
    const closeBtn = document.getElementById('close-change-password-modal');
    const cancelBtn = document.getElementById('cancel-change-password-modal');
    const errEl = document.getElementById('cp-error');
    const submitBtn = document.getElementById('cp-submit-btn');
    if (!modal || !form) return;

    const showErr = (msg) => {
      if (!errEl) { UI.showToast(msg, 'error'); return; }
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    };
    const clearErr = () => {
      if (errEl) {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }
    };

    if (closeBtn) closeBtn.addEventListener('click', closeChangePasswordModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeChangePasswordModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeChangePasswordModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
        closeChangePasswordModal();
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErr();
      const currentPassword = document.getElementById('cp-current-password')?.value || '';
      const newPassword = document.getElementById('cp-new-password')?.value || '';
      const confirmPassword = document.getElementById('cp-confirm-password')?.value || '';

      if (!currentPassword) {
        showErr(L('Mevcut şifrenizi girmelisiniz.', 'Please enter your current password.'));
        return;
      }
      if (newPassword.length < 6) {
        showErr(L('Yeni şifre en az 6 karakter olmalıdır.', 'New password must be at least 6 characters.'));
        return;
      }
      if (newPassword !== confirmPassword) {
        showErr(L('Yeni şifreler birbiriyle eşleşmiyor.', 'New passwords do not match.'));
        return;
      }
      if (newPassword === currentPassword) {
        showErr(L('Yeni şifre mevcut şifrenizden farklı olmalıdır.', 'New password must be different from your current password.'));
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await API.changePassword(currentPassword, newPassword);
        if (res && res.user) state.user = res.user;
        closeChangePasswordModal();
        UI.showToast(L('Şifreniz başarıyla güncellendi. ✔', 'Your password has been updated. ✔'), 'success');
      } catch (err) {
        showErr(err.message || L('Şifre güncellenemedi.', 'Could not update password.'));
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  function showAppScreen(detail = {}) {
    authScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');

    if (state.user) {
      const name = state.user.display_name || state.user.username;
      userDisplayName.textContent = name;
      userAvatar.textContent = name.charAt(0).toUpperCase();
      const adminLink = document.getElementById('admin-link');
      if (adminLink) adminLink.classList.toggle('hidden', !state.user.is_admin);
      const umName = document.getElementById('um-display-name');
      const umUser = document.getElementById('um-username');
      if (umName) umName.textContent = name;
      if (umUser) umUser.textContent = '@' + state.user.username;
      const profileBtn = document.getElementById('user-profile-btn');
      if (profileBtn) profileBtn.title = '@' + state.user.username;
    }
    startHeartbeat();

    // Pages modülünü haberdar et (giriş başarılı)
    window.dispatchEvent(new CustomEvent('auth:success', { detail }));
  }

  // ==========================================
  // Data Loading
  // ==========================================
  async function loadInitialData() {
    await Promise.all([loadCategories(), loadModalTags()]);
  }

  async function loadModalTags() {
    try {
      const data = await API.getTags();
      state.tags = data.tags || [];
      renderModalTagSuggestions();
      window.dispatchEvent(new CustomEvent('tags:updated', { detail: { tags: state.tags } }));
    } catch (err) {
      console.error('Etiketler alınamadı:', err);
    }
  }

  function cleanTagName(raw) {
    return String(raw || '').trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, 40).trim();
  }

  function addModalTag(raw) {
    const parts = String(raw || '').split(',');
    let added = false;
    for (const part of parts) {
      const name = cleanTagName(part);
      if (!name) continue;
      if (!state.modalTags.some(t => t.toLowerCase() === name.toLowerCase())) {
        state.modalTags.push(name);
        added = true;
      }
    }
    if (added) {
      renderModalTagChips();
      renderModalTagSuggestions();
    }
  }

  function removeModalTag(name) {
    state.modalTags = state.modalTags.filter(t => t.toLowerCase() !== String(name || '').toLowerCase());
    renderModalTagChips();
    renderModalTagSuggestions();
  }

  function renderModalTagChips() {
    if (!modalTagChips) return;
    modalTagChips.innerHTML = '';
    state.modalTags.forEach(name => {
      const existing = state.tags.find(t => t.name.toLowerCase() === name.toLowerCase());
      const color = (existing && existing.color) || '#6366f1';
      const chip = document.createElement('span');
      chip.className = 'modal-tag-chip';
      chip.style.setProperty('--tag-color', color);
      chip.innerHTML = `#${UI.escapeHtml(name)} <button type="button" class="modal-tag-chip-rm" data-tag="${UI.escapeHtml(name)}" title="${L('Kaldır', 'Remove')}">×</button>`;
      modalTagChips.appendChild(chip);
    });
  }

  function renderModalTagSuggestions() {
    if (!modalTagSuggestions) return;
    modalTagSuggestions.innerHTML = '';
    const available = state.tags.filter(
      tg => !state.modalTags.some(m => m.toLowerCase() === tg.name.toLowerCase())
    );
    if (!available.length) return;

    const label = document.createElement('span');
    label.className = 'modal-tag-sug-label';
    label.textContent = L('Mevcut etiketler:', "Existing tags:");
    modalTagSuggestions.appendChild(label);

    available.forEach(tg => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'modal-tag-sug-btn';
      btn.dataset.tag = tg.name;
      btn.style.setProperty('--tag-color', tg.color || '#6366f1');
      btn.textContent = `+ #${tg.name}`;
      modalTagSuggestions.appendChild(btn);
    });
  }

  async function loadCategories() {
    try {
      const data = await API.getCategories();
      state.categories = data.categories || [];
      state.categoryColorMap = {};

      modalTaskCategory.innerHTML = '';

      state.categories.forEach(cat => {
        state.categoryColorMap[cat.name] = cat.color;

        const opt = document.createElement('option');
        opt.value = cat.name;
        opt.textContent = cat.name;
        modalTaskCategory.appendChild(opt);
      });

      // Sayfalar modülündeki çerçeve kategori seçicilerini de güncelle
      window.dispatchEvent(new CustomEvent('categories:updated', { detail: { categories: state.categories } }));
    } catch (err) {
      console.error('Kategoriler alınamadı:', err);
    }
  }

  // ==========================================
  // Event Listeners Setup
  // ==========================================
  function setupEventListeners() {
    // Auth Tabs
    tabLoginBtn.addEventListener('click', () => {
      tabLoginBtn.classList.add('active');
      tabRegisterBtn.classList.remove('active');
      loginForm.classList.remove('hidden');
      registerForm.classList.add('hidden');
    });

    tabRegisterBtn.addEventListener('click', () => {
      tabRegisterBtn.classList.add('active');
      tabLoginBtn.classList.remove('active');
      registerForm.classList.remove('hidden');
      loginForm.classList.add('hidden');
    });

    // Login Form Submit
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = loginUsernameInput.value.trim();
      const password = loginPasswordInput.value;

      try {
        const res = await API.login(username, password);
        state.user = res.user;
        showAppScreen();
        await loadInitialData();
        UI.showToast(L(`Hoş geldin, ${res.user.display_name}!`, `Welcome, ${res.user.display_name}!`), 'success');
        loginForm.reset();
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    });

    // Register Form Submit
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = regUsernameInput.value.trim();
      const password = regPasswordInput.value;
      const displayName = regDisplayNameInput.value.trim();

      try {
        const res = await API.register(username, password, displayName);
        state.user = res.user;
        showAppScreen();
        await loadInitialData();
        UI.showToast(L('Hesabınız başarıyla oluşturuldu! 🎉', "Your account was created! 🎉"), 'success');
        registerForm.reset();
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    });

    // Logout
    logoutBtn.addEventListener('click', () => {
      stopHeartbeat(true);
      API.clearSession();
      state.user = null;
      window.dispatchEvent(new CustomEvent('auth:logout'));
      showAuthScreen();
      UI.showToast(L('Başarıyla çıkış yapıldı.', "Signed out."), 'info');
    });

    // Theme Toggle
    themeToggleBtn.addEventListener('click', () => {
      const newTheme = state.theme === 'dark' ? 'light' : 'dark';
      state.theme = newTheme;
      document.documentElement.setAttribute('data-theme', newTheme);
      localStorage.setItem('selfnote_theme', newTheme);
    });

    // Density Toggle (Kompakt / Normal)
    if (densityToggleBtn) {
      densityToggleBtn.addEventListener('click', () => {
        const nextDensity = state.density === 'compact' ? 'normal' : 'compact';
        state.density = nextDensity;
        localStorage.setItem('selfnote_density', nextDensity);
        syncDensityUI();
        window.dispatchEvent(new CustomEvent('density:change', { detail: { density: nextDensity } }));
      });
    }

    // Export Data (Backup)
    exportBtn.addEventListener('click', () => {
      window.location.href = API.getExportUrl();
      UI.showToast(L('Yedekleme dosyası indiriliyor...', "Downloading backup file..."), 'info');
    });

    // Import Data (Backup Restore)
    function resetImportModal() {
      parsedImportData = null;
      if (importForm) importForm.reset();
      if (importFileInput) importFileInput.value = '';
      if (importFileName) {
        importFileName.textContent = '';
        importFileName.classList.add('hidden');
      }
      if (importPreview) {
        importPreview.innerHTML = '';
        importPreview.classList.add('hidden');
      }
      if (submitImportBtn) {
        submitImportBtn.disabled = true;
        submitImportBtn.textContent = L('İçe Aktar', "Import");
      }
      if (importModal) {
        importModal.querySelectorAll('.import-radio-opt').forEach(opt => {
          const r = opt.querySelector('input[type="radio"]');
          opt.classList.toggle('checked', !!(r && r.checked));
        });
      }
    }

    function openImportModal() {
      if (!importModal) return;
      resetImportModal();
      importModal.classList.remove('hidden');
    }

    function closeImportModal() {
      if (!importModal) return;
      importModal.classList.add('hidden');
      resetImportModal();
    }

    function handleImportFile(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const json = JSON.parse(String(reader.result || ''));
          const validKeys = ['pages', 'blocks', 'tasks', 'categories', 'tags'];
          if (!json || typeof json !== 'object' || !validKeys.some(k => Array.isArray(json[k]))) {
            throw new Error(L('Bu dosya geçerli bir SelfNote yedeği değil.', "This file is not a valid SelfNote backup."));
          }
          parsedImportData = json;

          const pCount = Array.isArray(json.pages) ? json.pages.length : 0;
          const bCount = Array.isArray(json.blocks) ? json.blocks.length : 0;
          const tCount = Array.isArray(json.tasks) ? json.tasks.length : 0;
          const nCount = Array.isArray(json.tasks)
            ? json.tasks.reduce((acc, t) => acc + (Array.isArray(t && t.notes) ? t.notes.length : 0), 0)
            : 0;
          const tgCount = Array.isArray(json.tags) ? json.tags.length : 0;
          const exportedLabel = json.exportedAt ? UI.formatDate(json.exportedAt) : L('Bilinmiyor', "Unknown");

          if (importFileName) {
            importFileName.textContent = `✔ ${file.name}`;
            importFileName.classList.remove('hidden');
          }
          if (importPreview) {
            importPreview.innerHTML = `
              <div class="import-preview-title">${L('Yedek İçeriği Önizlemesi', 'Backup Preview')}</div>
              <div class="import-preview-stats">
                <span>📄 <strong>${pCount}</strong> ${L('Sayfa', 'Pages')}</span>
                <span>🧱 <strong>${bCount}</strong> ${L('Çerçeve', 'Frames')}</span>
                <span>☑️ <strong>${tCount}</strong> ${L('Görev', 'Tasks')}</span>
                ${nCount > 0 ? `<span>📝 <strong>${nCount}</strong> ${L('Takip Notu', 'Task Notes')}</span>` : ''}
                <span>🏷️ <strong>${tgCount}</strong> ${L('Etiket', 'Tags')}</span>
              </div>
              <div class="import-preview-meta">
                ${L('Yedek tarihi', 'Backup date')}: ${UI.escapeHtml(exportedLabel)}${json.user ? ` • ${L('Kullanıcı', 'User')}: ${UI.escapeHtml(json.user)}` : ''}
              </div>
            `;
            importPreview.classList.remove('hidden');
          }
          if (submitImportBtn) submitImportBtn.disabled = false;
        } catch (err) {
          parsedImportData = null;
          if (importPreview) importPreview.classList.add('hidden');
          if (submitImportBtn) submitImportBtn.disabled = true;
          UI.showToast(err.message || L('JSON dosyası okunamadı.', "Could not read the JSON file."), 'error');
        }
      };
      reader.onerror = () => UI.showToast(L('Dosya okunurken hata oluştu.', "Error while reading the file."), 'error');
      reader.readAsText(file, 'utf-8');
    }

    if (importBtn) {
      importBtn.addEventListener('click', openImportModal);
    }
    if (closeImportModalBtn) {
      closeImportModalBtn.addEventListener('click', closeImportModal);
    }
    if (cancelImportModalBtn) {
      cancelImportModalBtn.addEventListener('click', closeImportModal);
    }
    if (importModal) {
      importModal.addEventListener('click', (e) => {
        if (e.target === importModal) closeImportModal();
      });
      importModal.addEventListener('change', (e) => {
        if (e.target && e.target.name === 'importMode') {
          importModal.querySelectorAll('.import-radio-opt').forEach(opt => {
            const r = opt.querySelector('input[type="radio"]');
            opt.classList.toggle('checked', !!(r && r.checked));
          });
        }
      });
    }
    if (importDropzone && importFileInput) {
      importDropzone.addEventListener('click', () => importFileInput.click());
      importFileInput.addEventListener('change', () => {
        if (importFileInput.files && importFileInput.files[0]) {
          handleImportFile(importFileInput.files[0]);
        }
      });
      importDropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        importDropzone.classList.add('dragover');
      });
      importDropzone.addEventListener('dragleave', () => {
        importDropzone.classList.remove('dragover');
      });
      importDropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        importDropzone.classList.remove('dragover');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) handleImportFile(file);
      });
    }
    if (importForm) {
      importForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!parsedImportData) {
          UI.showToast(L('Lütfen önce geçerli bir JSON yedek dosyası seçin.', "Please choose a valid JSON backup first."), 'error');
          return;
        }
        const selectedMode = (importForm.querySelector('input[name="importMode"]:checked') || {}).value || 'merge';
        if (selectedMode === 'replace') {
          const ok = await UI.confirmAction({
            title: L('Tüm Verileri Silip Geri Yükle', "Delete All Data and Restore"),
            message: L('Mevcut tüm sayfalarınız, çerçeveleriniz, görevleriniz ve etiketleriniz silinip yedek geri yüklenecek. Emin misiniz?', "All your pages, frames, tasks and tags will be deleted and the backup restored. Are you sure?"),
            confirmText: L('Evet, Geri Yükle', "Yes, Restore")
          });
          if (!ok) return;
        }

        if (submitImportBtn) {
          submitImportBtn.disabled = true;
          submitImportBtn.textContent = L('Yükleniyor...', "Loading...");
        }

        try {
          const res = await API.importBackup(parsedImportData, selectedMode);
          closeImportModal();
          await loadInitialData();
          window.dispatchEvent(new CustomEvent('pages:reload-all', {
            detail: { selectPageId: res.firstPageId || null }
          }));
          UI.showToast(`✅ ${res.message}`, 'success');
        } catch (err) {
          UI.showToast(err.message, 'error');
          if (submitImportBtn) {
            submitImportBtn.disabled = false;
            submitImportBtn.textContent = L('İçe Aktar', "Import");
          }
        }
      });
    }

    // Modal etiket girişi: Enter / virgül ile çip ekle, Backspace ile son çipi sil
    if (modalTagBox && modalTagInput) {
      modalTagBox.addEventListener('click', (e) => {
        const rm = e.target.closest('.modal-tag-chip-rm');
        if (rm) {
          removeModalTag(rm.dataset.tag);
          return;
        }
        modalTagInput.focus();
      });

      modalTagInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault();
          if (modalTagInput.value.trim()) {
            addModalTag(modalTagInput.value);
            modalTagInput.value = '';
          }
        } else if (e.key === 'Backspace' && !modalTagInput.value && state.modalTags.length > 0) {
          state.modalTags.pop();
          renderModalTagChips();
          renderModalTagSuggestions();
        }
      });

      modalTagInput.addEventListener('blur', () => {
        if (modalTagInput.value.trim()) {
          addModalTag(modalTagInput.value);
          modalTagInput.value = '';
        }
      });
    }

    if (modalTagSuggestions) {
      modalTagSuggestions.addEventListener('click', (e) => {
        const btn = e.target.closest('.modal-tag-sug-btn');
        if (!btn) return;
        addModalTag(btn.dataset.tag);
        if (modalTagInput) modalTagInput.focus();
      });
    }

    window.addEventListener('taskmodal:opened', async () => {
      state.modalTags = [];
      if (modalTagInput) modalTagInput.value = '';
      renderModalTagChips();
      await loadModalTags();
    });

    // Task Modal Save (Sayfalar → çerçeveye görev ekleme)
    // form.dataset.blockId set edilmişse görev o çerçeveye eklenir
    taskModalForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (modalTagInput && modalTagInput.value.trim()) {
        addModalTag(modalTagInput.value);
        modalTagInput.value = '';
      }

      const title = modalTaskTitle.value.trim();
      const description = modalTaskDesc.value.trim();
      const category = modalTaskCategory.value;
      const priority = modalTaskPriority.value;
      const due_date = modalTaskDue.value || null;
      const is_starred = modalTaskStarred.checked ? 1 : 0;
      const tags = [...state.modalTags];

      if (!title) return;

      const blockId = taskModalForm.dataset.blockId || undefined;

      try {
        await API.createTask({ title, description, category, priority, due_date, is_starred, block_id: blockId, tags });
        UI.showToast(L('Yeni görev eklendi! 🎉', "New task added! 🎉"), 'success');
        taskModalForm.dataset.blockId = '';
        state.modalTags = [];
        renderModalTagChips();
        closeTaskModal();
        // Sayfalar modülü aktif sayfayı yeniden yükler
        window.dispatchEvent(new CustomEvent('pages:refresh'));
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    });

    // Close Modal Events
    closeModalBtn.addEventListener('click', closeTaskModal);
    cancelModalBtn.addEventListener('click', closeTaskModal);
    taskModal.addEventListener('click', (e) => {
      if (e.target === taskModal) closeTaskModal();
    });

    // Category Modal Events
    btnNewCategory.addEventListener('click', () => {
      categoryModal.classList.remove('hidden');
      newCatName.value = '';
      newCatName.focus();
    });

    closeCatModalBtn.addEventListener('click', () => categoryModal.classList.add('hidden'));
    cancelCatModalBtn.addEventListener('click', () => categoryModal.classList.add('hidden'));

    categoryForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = newCatName.value.trim();
      const color = (document.querySelector('input[name="catColor"]:checked') || {}).value || '#3b82f6';

      if (!name) return;

      try {
        await API.addCategory(name, color);
        UI.showToast(L(`"${name}" kategorisi eklendi.`, `Category "${name}" added.`), 'success');
        categoryModal.classList.add('hidden');
        await loadCategories();
        modalTaskCategory.value = name;
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    });

    // Keyboard Shortcuts (Esc closes modal)
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeTaskModal();
        categoryModal.classList.add('hidden');
        if (importModal && !importModal.classList.contains('hidden')) {
          closeImportModal();
        }
      }
    });

    // Token Expired Event Handler
    window.addEventListener('auth:expired', () => {
      showAuthScreen();
      UI.showToast(L('Oturum süresi doldu, lütfen tekrar giriş yapın.', "Session expired, please sign in again."), 'error');
    });
  }

  function closeTaskModal() {
    taskModal.classList.add('hidden');
  }

  // Start the App
  init();
});
