const express = require('express');
const bcrypt = require('bcryptjs');
const { queryOne, queryAll, execute } = require('../db');
const { authenticateToken, requireAdmin, isAdminUsername } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireAdmin);

const ONLINE_MINUTES = 5;
// Günlük kayıt grafiği için saat dilimi farkı (Türkiye = +3). .env: ADMIN_TZ_OFFSET=3
const TZ_OFFSET = Number.isFinite(Number(process.env.ADMIN_TZ_OFFSET)) && process.env.ADMIN_TZ_OFFSET !== undefined && process.env.ADMIN_TZ_OFFSET !== ''
  ? Number(process.env.ADMIN_TZ_OFFSET) : 3;

function offsetModifier() {
  const n = Math.trunc(TZ_OFFSET);
  return `${n >= 0 ? '+' : ''}${n} hours`;
}

// GET /api/admin/overview  -> özet kartlar + son 30 günlük kayıt grafiği
router.get('/overview', (req, res) => {
  try {
    const mod = offsetModifier();
    const one = (sql, ...p) => Number((queryOne(sql, ...p) || {}).n || 0);

    const totals = {
      users: one('SELECT COUNT(*) AS n FROM users'),
      online_now: one(`SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= datetime('now', '-${ONLINE_MINUTES} minutes')`),
      active_24h: one(`SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= datetime('now', '-1 day')`),
      active_7d: one(`SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= datetime('now', '-7 days')`),
      new_today: one(`SELECT COUNT(*) AS n FROM users WHERE date(created_at, ?) = date('now', ?)`, mod, mod),
      new_7d: one(`SELECT COUNT(*) AS n FROM users WHERE created_at >= datetime('now', '-7 days')`),
      new_30d: one(`SELECT COUNT(*) AS n FROM users WHERE created_at >= datetime('now', '-30 days')`),
      pages: one('SELECT COUNT(*) AS n FROM pages'),
      note_frames: one(`SELECT COUNT(*) AS n FROM blocks WHERE type = 'note'`),
      list_frames: one(`SELECT COUNT(*) AS n FROM blocks WHERE type = 'list'`),
      tasks: one('SELECT COUNT(*) AS n FROM tasks'),
      tasks_completed: one('SELECT COUNT(*) AS n FROM tasks WHERE is_completed = 1')
    };

    const rows = queryAll(
      `SELECT date(created_at, ?) AS d, COUNT(*) AS n
         FROM users
        WHERE created_at >= datetime('now', '-32 days')
        GROUP BY d`,
      mod
    );
    const byDay = new Map(rows.map((r) => [r.d, Number(r.n)]));
    const registrations = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.now() + TZ_OFFSET * 3600 * 1000 - i * 86400 * 1000).toISOString().slice(0, 10);
      registrations.push({ date: d, count: byDay.get(d) || 0 });
    }

    return res.json({ success: true, online_window_minutes: ONLINE_MINUTES, totals, registrations });
  } catch (err) {
    console.error('Admin overview error:', err);
    return res.status(500).json({ success: false, error: 'Özet alınamadı.' });
  }
});

// GET /api/admin/users  -> kullanıcı bazında rapor
router.get('/users', (req, res) => {
  try {
    const rows = queryAll(
      `SELECT u.id, u.username, u.display_name, u.created_at, u.last_login_at, u.last_seen_at,
              COALESCE(u.login_count, 0) AS login_count,
              (u.last_seen_at >= datetime('now', '-${ONLINE_MINUTES} minutes')) AS online,
              (SELECT COUNT(*) FROM pages p WHERE p.user_id = u.id) AS pages,
              (SELECT COUNT(*) FROM blocks b WHERE b.user_id = u.id AND b.type = 'note') AS note_frames,
              (SELECT COUNT(*) FROM blocks b WHERE b.user_id = u.id AND b.type = 'list') AS list_frames,
              (SELECT COUNT(*) FROM tasks t WHERE t.user_id = u.id) AS tasks,
              (SELECT COUNT(*) FROM tasks t WHERE t.user_id = u.id AND t.is_completed = 1) AS tasks_completed,
              (SELECT COUNT(*) FROM tags g WHERE g.user_id = u.id) AS tags
         FROM users u
        ORDER BY (u.last_seen_at IS NULL), u.last_seen_at DESC, u.id DESC`
    );
    const users = rows.map((r) => ({
      ...r,
      online: Boolean(r.online),
      is_admin: isAdminUsername(r.username)
    }));
    return res.json({ success: true, users });
  } catch (err) {
    console.error('Admin users error:', err);
    return res.status(500).json({ success: false, error: 'Kullanıcı listesi alınamadı.' });
  }
});

// PUT /api/admin/users/:id/password  -> yönetici yeni şifre belirler, kullanıcının açık oturumları kapanır
router.put('/users/:id/password', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { newPassword } = req.body || {};
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Geçersiz kullanıcı.' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'Yeni şifre en az 6 karakter olmalıdır.' });
    }
    if (newPassword.length > 200) {
      return res.status(400).json({ success: false, error: 'Şifre çok uzun.' });
    }
    const user = queryOne('SELECT id, username FROM users WHERE id = ?', id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Kullanıcı bulunamadı.' });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    execute('UPDATE users SET password_hash = ?, pwd_changed_at = ? WHERE id = ?', hash, Math.floor(Date.now() / 1000), id);
    console.log(`[ADMIN] ${req.user.username} -> "${user.username}" kullanıcısının şifresini değiştirdi.`);
    return res.json({ success: true, message: `"${user.username}" için yeni şifre belirlendi.`, username: user.username });
  } catch (err) {
    console.error('Admin set password error:', err);
    return res.status(500).json({ success: false, error: 'Şifre güncellenemedi.' });
  }
});

// DELETE /api/admin/users/:id  -> kullanıcıyı ve ona bağlı HER ŞEYİ kalıcı olarak siler
// (sayfalar, çerçeveler, görevler, görev notları, etiketler, kategoriler; veritabanı CASCADE ile temizler)
router.delete('/users/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const { confirmUsername } = req.body || {};
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Geçersiz kullanıcı.' });
    }
    const user = queryOne('SELECT id, username FROM users WHERE id = ?', id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Kullanıcı bulunamadı.' });
    }
    if (user.id === req.user.id) {
      return res.status(400).json({ success: false, error: 'Kendi hesabınızı silemezsiniz.' });
    }
    if (isAdminUsername(user.username)) {
      return res.status(400).json({ success: false, error: 'Yönetici hesapları panelden silinemez.' });
    }
    if (typeof confirmUsername !== 'string' || confirmUsername.trim().toLowerCase() !== String(user.username).toLowerCase()) {
      return res.status(400).json({ success: false, error: 'Onay için kullanıcı adı doğru yazılmalıdır.' });
    }

    const n = (sql) => Number((queryOne(sql, id) || {}).n || 0);
    const removed = {
      pages: n('SELECT COUNT(*) AS n FROM pages WHERE user_id = ?'),
      frames: n('SELECT COUNT(*) AS n FROM blocks WHERE user_id = ?'),
      tasks: n('SELECT COUNT(*) AS n FROM tasks WHERE user_id = ?'),
      task_notes: n('SELECT COUNT(*) AS n FROM task_notes WHERE user_id = ?'),
      tags: n('SELECT COUNT(*) AS n FROM tags WHERE user_id = ?')
    };

    const result = execute('DELETE FROM users WHERE id = ?', id);
    if (!result.changes) {
      return res.status(500).json({ success: false, error: 'Kullanıcı silinemedi.' });
    }
    console.log(`[ADMIN] ${req.user.username} -> "${user.username}" kullanıcısını ve tüm verisini sildi:`, JSON.stringify(removed));
    return res.json({ success: true, message: `"${user.username}" ve bağlı tüm verisi silindi.`, username: user.username, removed });
  } catch (err) {
    console.error('Admin delete user error:', err);
    return res.status(500).json({ success: false, error: 'Kullanıcı silinemedi.' });
  }
});

module.exports = router;
