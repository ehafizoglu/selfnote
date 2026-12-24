const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { queryOne, queryAll, execute } = require('../db');
const { authenticateToken, isAdminUsername, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

// Generate JWT token helper (valid for 30 days)
function generateToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      displayName: user.display_name || user.username
    },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { username, password, displayName } = req.body;

    if (!username || typeof username !== 'string' || username.trim().length < 3) {
      return res.status(400).json({ success: false, error: 'Kullanıcı adı en az 3 karakter olmalıdır.' });
    }

    if (!password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ success: false, error: 'Şifre en az 6 karakter olmalıdır.' });
    }

    const cleanUsername = username.trim().toLowerCase();

    // Check if username already exists
    const existing = queryOne('SELECT id FROM users WHERE LOWER(username) = ?', cleanUsername);
    if (existing) {
      return res.status(400).json({ success: false, error: 'Bu kullanıcı adı zaten kullanılıyor.' });
    }

    // Hash password
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const result = execute(
      'INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)',
      cleanUsername,
      passwordHash,
      displayName ? displayName.trim() : cleanUsername
    );

    const newUserId = result.lastInsertRowid;
    execute("UPDATE users SET last_login_at = datetime('now'), last_seen_at = datetime('now'), login_count = 1 WHERE id = ?", newUserId);

    // Create default categories
    const defaultCategories = [
      { name: req.t('Kişisel', 'Personal'), color: '#10b981' },
      { name: req.t('İş', 'Work'), color: '#3b82f6' },
      { name: req.t('Çalışma', 'Study'), color: '#8b5cf6' },
      { name: req.t('Alışveriş', 'Shopping'), color: '#f59e0b' }
    ];

    for (const cat of defaultCategories) {
      execute(
        'INSERT INTO categories (user_id, name, color) VALUES (?, ?, ?)',
        newUserId,
        cat.name,
        cat.color
      );
    }

    // Create a welcoming first task
    const nowIso = new Date().toISOString();
    execute(
      `INSERT INTO tasks (user_id, title, description, category, priority, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      newUserId,
      req.t('SelfNote\'a Hoş Geldiniz! 🎉', 'Welcome to SelfNote! 🎉'),
      req.t('Bu örnek bir görevdir. Görevi tamamlamak için solundaki daireye tıklayıp tik atabilirsiniz. Tamamladığınız an saati kaydedilecektir!', 'This is a sample task. Click the circle to complete it; the time is recorded!'),
      req.t('Kişisel', 'Personal'),
      'high',
      nowIso
    );

    const user = {
      id: newUserId,
      username: cleanUsername,
      display_name: displayName ? displayName.trim() : cleanUsername,
      is_admin: isAdminUsername(cleanUsername)
    };

    const token = generateToken(user);

    return res.status(201).json({
      success: true,
      message: 'Kayıt başarılı!',
      token,
      user
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ success: false, error: 'Sunucu hatası: Kayıt oluşturulamadı.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ success: false, error: 'Kullanıcı adı ve şifre gereklidir.' });
    }

    const cleanUsername = username.trim().toLowerCase();
    const user = queryOne('SELECT * FROM users WHERE LOWER(username) = ?', cleanUsername);

    if (!user) {
      return res.status(401).json({ success: false, error: 'Kullanıcı adı veya şifre hatalı.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ success: false, error: 'Kullanıcı adı veya şifre hatalı.' });
    }

    execute("UPDATE users SET last_login_at = datetime('now'), last_seen_at = datetime('now'), login_count = COALESCE(login_count, 0) + 1 WHERE id = ?", user.id);

    const userData = {
      id: user.id,
      username: user.username,
      display_name: user.display_name || user.username,
      is_admin: isAdminUsername(user.username)
    };

    const token = generateToken(userData);

    return res.json({
      success: true,
      message: 'Giriş başarılı!',
      token,
      user: userData
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, error: 'Sunucu hatası: Giriş yapılamadı.' });
  }
});

// GET /api/auth/me
router.get('/me', authenticateToken, (req, res) => {
  try {
    const user = queryOne(
      'SELECT id, username, display_name, created_at FROM users WHERE id = ?',
      req.user.id
    );

    if (!user) {
      return res.status(404).json({ success: false, error: 'Kullanıcı bulunamadı.' });
    }

    user.is_admin = isAdminUsername(user.username);
    return res.json({ success: true, user });
  } catch (err) {
    console.error('Me error:', err);
    return res.status(500).json({ success: false, error: 'Kullanıcı bilgisi alınamadı.' });
  }
});

// PUT /api/auth/change-password
router.put('/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
      return res.status(400).json({
        success: false,
        error: req.t('Mevcut şifrenizi girmelisiniz.', 'Please enter your current password.')
      });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        error: req.t('Yeni şifre en az 6 karakter olmalıdır.', 'New password must be at least 6 characters.')
      });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({
        success: false,
        error: req.t('Yeni şifre mevcut şifrenizden farklı olmalıdır.', 'New password must be different from your current password.')
      });
    }

    const user = queryOne(
      'SELECT id, username, display_name, password_hash FROM users WHERE id = ?',
      req.user.id
    );
    if (!user) {
      return res.status(404).json({ success: false, error: req.t('Kullanıcı bulunamadı.', 'User not found.') });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        error: req.t('Mevcut şifreniz hatalı.', 'Current password is incorrect.')
      });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    const pwdChangedAt = Math.floor(Date.now() / 1000);
    execute(
      'UPDATE users SET password_hash = ?, pwd_changed_at = ? WHERE id = ?',
      newHash,
      pwdChangedAt,
      req.user.id
    );

    const userData = {
      id: user.id,
      username: user.username,
      display_name: user.display_name || user.username,
      is_admin: isAdminUsername(user.username)
    };
    const token = generateToken(userData);

    return res.json({
      success: true,
      message: req.t('Şifreniz başarıyla güncellendi.', 'Your password has been updated.'),
      token,
      user: userData
    });
  } catch (err) {
    console.error('Change password error:', err);
    return res.status(500).json({ success: false, error: req.t('Şifre güncellenemedi.', 'Could not update password.') });
  }
});

// POST /api/auth/heartbeat — tracks cumulative active time & visit sessions with multi-tab dedup
router.post('/heartbeat', authenticateToken, (req, res) => {
  try {
    const rawDelta = Math.max(0, Math.min(120, Math.round(Number(req.body && req.body.deltaSec) || 0)));
    const isNewSession = Boolean(req.body && req.body.isNewSession);

    const user = queryOne(
      'SELECT id, total_active_seconds, session_count, last_heartbeat_at FROM users WHERE id = ?',
      req.user.id
    );
    if (!user) {
      return res.status(404).json({ success: false, error: req.t('Kullanıcı bulunamadı.', 'User not found.') });
    }

    const curTotal = Number(user.total_active_seconds || 0);
    const curSessions = Number(user.session_count || 0);
    const prevHb = Number(user.last_heartbeat_at || 0);

    if (rawDelta === 0) {
      execute("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?", req.user.id);
      return res.json({
        success: true,
        added_seconds: 0,
        total_active_seconds: curTotal,
        session_count: curSessions
      });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const SESSION_GAP_SEC = 300;
    const elapsed = prevHb > 0 ? Math.max(0, nowSec - prevHb) : rawDelta;
    const startNewSession = prevHb === 0 || elapsed >= SESSION_GAP_SEC || (isNewSession && elapsed >= 60);
    const addedSec = startNewSession ? Math.min(rawDelta, 90) : Math.min(rawDelta, elapsed, 90);
    const sessionInc = startNewSession && addedSec > 0 ? 1 : 0;

    if (addedSec > 0) {
      execute(
        `UPDATE users
         SET total_active_seconds = COALESCE(total_active_seconds, 0) + ?,
             session_count = COALESCE(session_count, 0) + ?,
             last_heartbeat_at = ?,
             last_seen_at = datetime('now')
         WHERE id = ?`,
        addedSec,
        sessionInc,
        nowSec,
        req.user.id
      );
    } else {
      execute("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?", req.user.id);
    }

    return res.json({
      success: true,
      added_seconds: addedSec,
      total_active_seconds: curTotal + addedSec,
      session_count: curSessions + sessionInc
    });
  } catch (err) {
    console.error('Heartbeat error:', err);
    return res.status(500).json({ success: false, error: 'Failed to record heartbeat.' });
  }
});

module.exports = router;
