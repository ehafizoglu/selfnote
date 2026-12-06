/**
 * SelfNote UI & Rendering Utilities
 */
const UI = (() => {
  // Toast notifications
  // options.action: { label, handler } verilirse bildirimde "Geri Al" gibi bir buton çıkar
  function showToast(message, type = 'info', options = {}) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    let iconSvg = '';
    if (type === 'success') {
      iconSvg = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
    } else if (type === 'error') {
      iconSvg = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
    } else {
      iconSvg = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
    }

    toast.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;

    // Geri Alma aksiyonu (varsa)
    if (options.action && options.action.label && typeof options.action.handler === 'function') {
      const actionBtn = document.createElement('button');
      actionBtn.className = 'toast-action-btn';
      actionBtn.type = 'button';
      actionBtn.textContent = options.action.label;
      actionBtn.addEventListener('click', () => {
        clearTimeout(autoHideTimer);
        toast.remove();
        options.action.handler();
      });
      toast.appendChild(actionBtn);
    }

    container.appendChild(toast);

    const autoHideTimer = setTimeout(() => {
      toast.style.animation = 'fadeOut 0.3s forwards';
      setTimeout(() => toast.remove(), 300);
    }, options.action ? 6500 : 3500);
  }

  // HTML escape to prevent XSS
  function escapeHtml(text) {
    if (!text) return '';
    return text
      .toString()
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Date formatters
  function formatDate(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '';

    return date.toLocaleString(LOC(), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatRelativeTime(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now - date;
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffSec < 45) return L('Az önce', "Just now");
    if (diffMin < 60) return L(`${diffMin} dk önce`, `${diffMin} min ago`);
    if (diffHour < 24) return L(`${diffHour} sa önce`, `${diffHour} h ago`);
    if (diffDay === 1) return L('Dün', "Yesterday");
    if (diffDay < 7) return L(`${diffDay} gün önce`, `${diffDay} days ago`);
    return formatDate(isoString);
  }

  // Priority labels & classes
  const priorityConfig = {
    low: { label: L('🌱 Düşük', '🌱 Low'), class: 'badge-priority-low' },
    medium: { label: L('⚡ Orta', '⚡ Medium'), class: 'badge-priority-medium' },
    high: { label: L('🔥 Yüksek', '🔥 High'), class: 'badge-priority-high' },
    urgent: { label: L('🚨 Acil', '🚨 Urgent'), class: 'badge-priority-urgent' }
  };

  // Render a single task card
  function createTaskCard(task, categoryColorMap = {}) {
    const card = document.createElement('div');
    card.className = `task-card ${task.is_completed ? 'completed' : ''}`;
    card.dataset.id = task.id;

    const catColor = categoryColorMap[task.category] || '#6366f1';
    const prio = priorityConfig[task.priority] || priorityConfig.medium;

    // Check if overdue
    let isOverdue = false;
    let dueBadgeHtml = '';
    if (task.due_date) {
      const dueDate = new Date(task.due_date);
      if (!task.is_completed && dueDate < new Date()) {
        isOverdue = true;
      }
      dueBadgeHtml = `
        <span class="badge badge-due ${isOverdue ? 'overdue' : ''}" title="${L("Bitiş Tarihi", "Due date")}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
          ${isOverdue ? '⚠️ Gecikti: ' : '📅 '}${formatDate(task.due_date)}
        </span>
      `;
    }

    // Tamamlanma Zamanı Rozeti (İstenilen kilit özellik!)
    let completedBadgeHtml = '';
    if (task.is_completed && task.completed_at) {
      const fullTime = formatDate(task.completed_at);
      const relativeTime = formatRelativeTime(task.completed_at);
      completedBadgeHtml = `
        <span class="badge badge-completed-time" title="${L('Tamamlanma Saati', 'Completed')}: ${fullTime}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
          ${L('Bitiş', 'Done')}: ${fullTime} (${relativeTime})
        </span>
      `;
    }

    // Oluşturulma zamanı
    const createdTimeText = formatRelativeTime(task.created_at);

    card.innerHTML = `
      <button class="task-checkbox-btn" data-action="toggle" title="${task.is_completed ? L('Geri Al', "Undo") : L('Tamamlandı Olarak İşaretle', "Mark as completed")}">
        <div class="checkbox-circle">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>
        </div>
      </button>

      <div class="task-body">
        <div class="task-title">${escapeHtml(task.title)}</div>
        ${task.description ? `<div class="task-desc">${escapeHtml(task.description)}</div>` : ''}

        <div class="task-meta">
          <span class="badge badge-category">
            <span class="badge-dot" style="background-color: ${catColor};"></span>
            ${escapeHtml(task.category)}
          </span>

          <span class="badge ${prio.class}">
            ${prio.label}
          </span>

          ${dueBadgeHtml}
          ${completedBadgeHtml}

          <span class="badge-created-time" title="${L('Oluşturulma', 'Created')}: ${formatDate(task.created_at)}">
            📅 ${createdTimeText}
          </span>
        </div>
      </div>

      <div class="task-actions">
        <button class="task-btn-action ${task.is_starred ? 'starred' : ''}" data-action="star" title="${task.is_starred ? L('Yıldızı Kaldır', "Unstar") : L('Yıldızla', "Star")}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="${task.is_starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
        </button>

        <button class="task-btn-action" data-action="edit" title="${L("Düzenle", "Edit")}">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
        </button>

        <button class="task-btn-action btn-delete" data-action="delete" title="${L("Sil", "Delete")}">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </div>
    `;

    return card;
  }

  // Çok satırlı / komalı metni ayrı görevlere böl
  // (Her satır ve virgülle ayrılmış her parça = ayrı bir görev)
  function splitTaskText(text) {
    if (!text) return [];
    return text
      .split(/\r?\n|,/)
      .map(s => s.trim())
      .filter(s => s.length > 0);
  }

  // Modern "Emin misin?" onay popup'ı (Promise<boolean> döner)
  function confirmAction({
    title = L('Silme Onayı', "Confirm Delete"),
    message = L('Bu işlemi yapmak istediğinizden emin misiniz?', "Are you sure you want to do this?"),
    confirmText = L('Evet, Sil', "Yes, Delete"),
    cancelText = L('Vazgeç', "Cancel"),
    icon = '⚠️',
    danger = true
  } = {}) {
    const modal = document.getElementById('confirm-modal');
    if (!modal) {
      return Promise.resolve(window.confirm(message));
    }

    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const iconEl = document.getElementById('confirm-modal-icon');
    const okBtn = document.getElementById('confirm-modal-ok');
    const cancelBtn = document.getElementById('confirm-modal-cancel');
    const closeBtn = document.getElementById('confirm-modal-close');

    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (iconEl) iconEl.textContent = icon;
    if (okBtn) {
      okBtn.textContent = confirmText;
      okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    }
    if (cancelBtn) cancelBtn.textContent = cancelText;

    modal.classList.remove('hidden');

    return new Promise((resolve) => {
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        modal.classList.add('hidden');
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        closeBtn.removeEventListener('click', onCancel);
        modal.removeEventListener('click', onBackdrop);
        document.removeEventListener('keydown', onKeyDown, true);
        resolve(result);
      };

      const onOk = () => done(true);
      const onCancel = () => done(false);
      const onBackdrop = (e) => {
        if (e.target === modal) done(false);
      };
      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          done(false);
        }
      };

      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      closeBtn.addEventListener('click', onCancel);
      modal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onKeyDown, true);

      // Varsayılan odak Vazgeç butonunda (kazara Enter ile silmeyi önler)
      if (cancelBtn) cancelBtn.focus();
    });
  }

  return {
    showToast,
    escapeHtml,
    formatDate,
    formatRelativeTime,
    createTaskCard,
    splitTaskText,
    confirmAction
  };
})();
