const jwt = require('jsonwebtoken');
const { queryOne, execute } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'selfnote_super_secret_jwt_key_2026';

// Yönetici kullanıcılar .env içindeki ADMIN_USERNAMES (virgülle ayrılmış) ile belirlenir.
// Tanımlı değilse kimse yönetici değildir.
function isAdminUsername(username) {
  const list = String(process.env.ADMIN_USERNAMES || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(String(username || '').toLowerCase());
}

// "Son görülme" zamanını en fazla 45 saniyede bir yazar (veritabanını yormamak için)
const lastTouch = new Map();
function touchLastSeen(userId) {
  const now = Date.now();
  if (now - (lastTouch.get(userId) || 0) < 45000) return;
  lastTouch.set(userId, now);
  try {
    execute("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?", userId);
  } catch (e) { /* kritik değil */ }
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  let token = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else if (req.query && req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({ success: false, error: 'Oturum açmanız gerekiyor (Token bulunamadı).' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ success: false, error: 'Oturum süresi doldu veya geçersiz. Lütfen tekrar giriş yapın.' });
  }

  // Kullanıcı hâlâ var mı, şifresi oturumdan sonra değiştirildi mi?
  const row = queryOne('SELECT id, username, pwd_changed_at FROM users WHERE id = ?', decoded.id);
  if (!row) {
    return res.status(401).json({ success: false, error: 'Oturum süresi doldu veya geçersiz. Lütfen tekrar giriş yapın.' });
  }
  if (Number(row.pwd_changed_at || 0) > Number(decoded.iat || 0)) {
    return res.status(401).json({ success: false, error: 'Şifreniz değiştirildi. Lütfen tekrar giriş yapın.' });
  }

  touchLastSeen(row.id);
  req.user = decoded; // { id, username, displayName }
  req.user.isAdmin = isAdminUsername(row.username);
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin) {
    return res.status(403).json({ success: false, error: 'Bu sayfa için yönetici yetkisi gerekiyor.' });
  }
  next();
}

module.exports = {
  authenticateToken,
  requireAdmin,
  isAdminUsername,
  JWT_SECRET
};
