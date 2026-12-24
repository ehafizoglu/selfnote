const express = require('express');
const bcrypt = require('bcryptjs');
const { queryOne, queryAll, execute } = require('../db');
const { authenticateToken, requireAdmin, isAdminUsername } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireAdmin);

const ONLINE_MINUTES = 5;
// Timezone offset in hours for the daily registration chart (default +3). .env: ADMIN_TZ_OFFSET=3
const TZ_OFFSET = Number.isFinite(Number(process.env.ADMIN_TZ_OFFSET)) && process.env.ADMIN_TZ_OFFSET !== undefined && process.env.ADMIN_TZ_OFFSET !== ''
  ? Number(process.env.ADMIN_TZ_OFFSET) : 3;

function offsetModifier() {
  const n = Math.trunc(TZ_OFFSET);
  return `${n >= 0 ? '+' : ''}${n} hours`;
}

// GET /api/admin/overview -> summary KPI cards + 30-day registration chart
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
      tasks_completed: one('SELECT COUNT(*) AS n FROM tasks WHERE is_completed = 1'),
      total_active_seconds: one('SELECT COALESCE(SUM(total_active_seconds), 0) AS n FROM users'),
      total_sessions: one('SELECT COALESCE(SUM(session_count), 0) AS n FROM users'),
      tracked_users: one('SELECT COUNT(*) AS n FROM users WHERE COALESCE(total_active_seconds, 0) > 0')
    };
    totals.avg_session_seconds = totals.total_sessions > 0
      ? Math.round(totals.total_active_seconds / totals.total_sessions)
      : 0;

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
    return res.status(500).json({ success: false, error: 'Failed to load overview.' });
  }
});

// GET /api/admin/users -> per-user activity and usage report
router.get('/users', (req, res) => {
  try {
    const rows = queryAll(
      `SELECT u.id, u.username, u.display_name, u.created_at, u.last_login_at, u.last_seen_at,
              COALESCE(u.login_count, 0) AS login_count,
              COALESCE(u.total_active_seconds, 0) AS total_active_seconds,
              COALESCE(u.session_count, 0) AS session_count,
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
    const users = rows.map((r) => {
      const totalActive = Number(r.total_active_seconds || 0);
      const sessCount = Number(r.session_count || 0);
      return {
        ...r,
        total_active_seconds: totalActive,
        session_count: sessCount,
        avg_session_seconds: sessCount > 0 ? Math.round(totalActive / sessCount) : 0,
        online: Boolean(r.online),
        is_admin: isAdminUsername(r.username)
      };
    });
    return res.json({ success: true, users });
  } catch (err) {
    console.error('Admin users error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load user list.' });
  }
});

// PUT /api/admin/users/:id/password -> admin sets a new password and invalidates existing sessions
router.put('/users/:id/password', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { newPassword } = req.body || {};
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid user.' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }
    if (newPassword.length > 200) {
      return res.status(400).json({ success: false, error: 'Password is too long.' });
    }
    const user = queryOne('SELECT id, username FROM users WHERE id = ?', id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    execute('UPDATE users SET password_hash = ?, pwd_changed_at = ? WHERE id = ?', hash, Math.floor(Date.now() / 1000), id);
    console.log(`[ADMIN] ${req.user.username} changed password for "${user.username}".`);
    return res.json({ success: true, message: `New password set for "${user.username}".`, username: user.username });
  } catch (err) {
    console.error('Admin set password error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update password.' });
  }
});

// DELETE /api/admin/users/:id -> permanently deletes the user and ALL owned data
// (pages, frames, tasks, task notes, tags, categories; cleaned up via database CASCADE)
router.delete('/users/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const { confirmUsername } = req.body || {};
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid user.' });
    }
    const user = queryOne('SELECT id, username FROM users WHERE id = ?', id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    if (user.id === req.user.id) {
      return res.status(400).json({ success: false, error: 'You cannot delete your own account.' });
    }
    if (isAdminUsername(user.username)) {
      return res.status(400).json({ success: false, error: 'Admin accounts cannot be deleted from the panel.' });
    }
    if (typeof confirmUsername !== 'string' || confirmUsername.trim().toLowerCase() !== String(user.username).toLowerCase()) {
      return res.status(400).json({ success: false, error: 'Username confirmation must match.' });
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
      return res.status(500).json({ success: false, error: 'Failed to delete user.' });
    }
    console.log(`[ADMIN] ${req.user.username} deleted "${user.username}" and all data:`, JSON.stringify(removed));
    return res.json({ success: true, message: `"${user.username}" and all associated data deleted.`, username: user.username, removed });
  } catch (err) {
    console.error('Admin delete user error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete user.' });
  }
});

module.exports = router;
