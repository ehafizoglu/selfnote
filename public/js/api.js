/**
 * SelfNote API Client
 */
const API = (() => {
  const TOKEN_KEY = 'selfnote_token';
  const USER_KEY = 'selfnote_user';

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function setSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  function getUser() {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  }

  async function request(endpoint, options = {}) {
    const token = getToken();
    const headers = {
      'Content-Type': 'application/json',
      'X-Lang': LANG,
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };

    const config = {
      ...options,
      headers
    };

    try {
      const response = await fetch(endpoint, config);
      const data = await response.json();

      if (response.status === 401 && token) {
        clearSession();
        window.dispatchEvent(new CustomEvent('auth:expired'));
        throw new Error(data.error || L('Oturum süresi doldu.', "Session expired."));
      }

      if (!response.ok) {
        throw new Error(data.error || L('İşlem sırasında bir hata oluştu.', "Something went wrong."));
      }

      return data;
    } catch (err) {
      throw err;
    }
  }

  return {
    getToken,
    getUser,
    setSession,
    clearSession,

    // Auth
    async login(username, password) {
      const data = await request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      if (data.token && data.user) {
        setSession(data.token, data.user);
      }
      return data;
    },

    async register(username, password, displayName) {
      const data = await request('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username, password, displayName })
      });
      if (data.token && data.user) {
        setSession(data.token, data.user);
      }
      return data;
    },

    async getMe() {
      return request('/api/auth/me');
    },

    async changePassword(currentPassword, newPassword) {
      const data = await request('/api/auth/change-password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      if (data.token && data.user) {
        setSession(data.token, data.user);
      }
      return data;
    },

    // Tasks
    async getTasks(params = {}) {
      const query = new URLSearchParams();
      if (params.status) query.append('status', params.status);
      if (params.category && params.category !== 'all') query.append('category', params.category);
      if (params.priority && params.priority !== 'all') query.append('priority', params.priority);
      if (params.starred) query.append('starred', params.starred);
      if (params.search) query.append('search', params.search);
      if (params.sort) query.append('sort', params.sort);
      if (params.tags && params.tags.length) {
        query.append('tags', Array.isArray(params.tags) ? params.tags.join(',') : params.tags);
      }
      if (params.tag_mode) query.append('tag_mode', params.tag_mode);

      const qs = query.toString();
      return request(`/api/tasks${qs ? `?${qs}` : ''}`);
    },

    async getStats() {
      return request('/api/tasks/stats');
    },

    async createTask(taskData) {
      return request('/api/tasks', {
        method: 'POST',
        body: JSON.stringify(taskData)
      });
    },

    async updateTask(id, taskData) {
      return request(`/api/tasks/${id}`, {
        method: 'PUT',
        body: JSON.stringify(taskData)
      });
    },

    // Tik at / geri al (Tamamlanma zamanını kaydeder!)
    async toggleTask(id) {
      return request(`/api/tasks/${id}/toggle`, {
        method: 'PATCH'
      });
    },

    async starTask(id) {
      return request(`/api/tasks/${id}/star`, {
        method: 'PATCH'
      });
    },

    async deleteTask(id) {
      return request(`/api/tasks/${id}`, {
        method: 'DELETE'
      });
    },

    async reorderTasks(payload) {
      return request('/api/tasks/reorder', {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
    },

    // Task Notes (Görev Takip Notları)
    async getTaskNotes(taskId) {
      return request(`/api/tasks/${taskId}/notes`);
    },

    async addTaskNote(taskId, content) {
      return request(`/api/tasks/${taskId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content })
      });
    },

    async updateTaskNote(taskId, noteId, content) {
      return request(`/api/tasks/${taskId}/notes/${noteId}`, {
        method: 'PUT',
        body: JSON.stringify({ content })
      });
    },

    async deleteTaskNote(taskId, noteId) {
      return request(`/api/tasks/${taskId}/notes/${noteId}`, {
        method: 'DELETE'
      });
    },

    // Categories
    async getCategories() {
      return request('/api/tasks/categories/list');
    },

    async addCategory(name, color) {
      return request('/api/tasks/categories/add', {
        method: 'POST',
        body: JSON.stringify({ name, color })
      });
    },

    // Tags (Etiketler)
    async getTags() {
      return request('/api/tags');
    },

    async createTag(name, color) {
      return request('/api/tags', {
        method: 'POST',
        body: JSON.stringify({ name, color })
      });
    },

    async updateTag(id, data) {
      return request(`/api/tags/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },

    async deleteTag(id) {
      return request(`/api/tags/${id}`, {
        method: 'DELETE'
      });
    },

    async reorderTags(order) {
      return request('/api/tags/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ order })
      });
    },

    // ==========================================
    // Pages (Sayfalar) & Blocks (Çerçeveler)
    // ==========================================
    async getPages() {
      return request('/api/pages');
    },

    async getPage(id) {
      return request(`/api/pages/${id}`);
    },

    async createPage(title) {
      return request('/api/pages', {
        method: 'POST',
        body: JSON.stringify({ title })
      });
    },

    async updatePage(id, data) {
      return request(`/api/pages/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },

    async deletePage(id) {
      return request(`/api/pages/${id}`, { method: 'DELETE' });
    },

    async reorderPages(order) {
      return request('/api/pages/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ order })
      });
    },

    async createBlock(pageId, type, title) {
      return request(`/api/pages/${pageId}/blocks`, {
        method: 'POST',
        body: JSON.stringify({ type, title })
      });
    },

    async updateBlock(id, data) {
      return request(`/api/blocks/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },

    async deleteBlock(id) {
      return request(`/api/blocks/${id}`, { method: 'DELETE' });
    },

    async reorderBlocks(order) {
      return request('/api/blocks/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ order })
      });
    },

    // Geri alma (undo) restoresi
    async restoreBlock(payload) {
      return request('/api/blocks/restore', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    async restorePage(payload) {
      return request('/api/pages/restore', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    // Etiketle filtrelenen görevleri ayrı bir görev listesi çerçevesine kopar & geri al
    async splitTasksToNewBlock(pageId, payload) {
      return request(`/api/pages/${pageId}/split-tasks`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    async unsplitBlock(payload) {
      return request('/api/blocks/unsplit', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    // Frame Sharing (Çerçeve Bazında Salt Okunur Paylaşım)
    async getSharedBlocks() {
      return request('/api/blocks/shared-with-me');
    },

    async getBlockShares(blockId) {
      return request(`/api/blocks/${encodeURIComponent(blockId)}/shares`);
    },

    async shareBlock(blockId, target) {
      const payload = Array.isArray(target)
        ? { user_ids: target }
        : (target && typeof target === 'object' ? target : { username: target });
      return request(`/api/blocks/${encodeURIComponent(blockId)}/shares`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    async updateBlockShare(blockId, targetUserId, permission) {
      return request(`/api/blocks/${encodeURIComponent(blockId)}/shares/${encodeURIComponent(targetUserId)}`, {
        method: 'PUT',
        body: JSON.stringify({ permission })
      });
    },

    async unshareBlock(blockId, targetUserId) {
      return request(`/api/blocks/${encodeURIComponent(blockId)}/shares/${encodeURIComponent(targetUserId)}`, {
        method: 'DELETE'
      });
    },

    async getBlockHistory(blockId, limit = 100) {
      return request(`/api/blocks/${encodeURIComponent(blockId)}/history?limit=${encodeURIComponent(limit)}`);
    },

    // Export & Import (Yedek İndir / Yükle & Excel Raporu)
    getExportUrl() {
      return `/api/tasks/export?token=${getToken()}`;
    },

    async downloadPageExcel(pageId, fallbackPageTitle = 'SelfNote') {
      const token = getToken();
      let tz = '';
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) {}
      const tzOffset = new Date().getTimezoneOffset();
      const qs = new URLSearchParams({
        lang: typeof LANG === 'string' ? LANG : 'tr',
        tz,
        tzOffset: String(tzOffset)
      });

      const res = await fetch(`/api/pages/${encodeURIComponent(pageId)}/export/excel?${qs.toString()}`, {
        method: 'GET',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'X-Lang': typeof LANG === 'string' ? LANG : 'tr'
        }
      });

      if (!res.ok) {
        let msg = L('Excel raporu oluşturulamadı.', 'Could not generate Excel report.');
        try {
          const errJson = await res.json();
          if (errJson && errJson.error) msg = errJson.error;
        } catch (_) {}
        if (res.status === 401) {
          clearSession();
          window.dispatchEvent(new CustomEvent('auth:expired'));
        }
        throw new Error(msg);
      }

      const blob = await res.blob();
      let filename = `SelfNote_${String(fallbackPageTitle || 'Report').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Report'}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      const disp = res.headers.get('Content-Disposition') || '';
      const utf8Match = disp.match(/filename\*=UTF-8''([^;]+)/i);
      const plainMatch = disp.match(/filename="([^"]+)"/i);
      if (utf8Match && utf8Match[1]) {
        try { filename = decodeURIComponent(utf8Match[1]); } catch (_) {}
      } else if (plainMatch && plainMatch[1]) {
        filename = plainMatch[1];
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      return filename;
    },

    async importBackup(data, mode = 'merge') {
      return request('/api/tasks/import', {
        method: 'POST',
        body: JSON.stringify({ data, mode })
      });
    }
  };
})();
