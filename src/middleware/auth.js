const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'selfnote_super_secret_jwt_key_2026';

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

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded; // { id, username, displayName }
    next();
  } catch (err) {
    return res.status(401).json({ success: false, error: 'Oturum süresi doldu veya geçersiz. Lütfen tekrar giriş yapın.' });
  }
}

module.exports = {
  authenticateToken,
  JWT_SECRET
};
