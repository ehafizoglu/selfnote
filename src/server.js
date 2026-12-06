// Auto-check for node:sqlite support and re-spawn if flag is missing
try {
  require('node:sqlite');
} catch (e) {
  const { spawn } = require('child_process');
  console.log('[SelfNote] node:sqlite etkinleştiriliyor (--experimental-sqlite)...');
  const child = spawn(process.execPath, ['--experimental-sqlite', ...process.argv.slice(1)], {
    stdio: 'inherit'
  });
  child.on('exit', (code) => process.exit(code || 0));
  return;
}

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const os = require('os');

const authRoutes = require('./routes/authRoutes');
const taskRoutes = require('./routes/taskRoutes');
const tagRoutes = require('./routes/tagRoutes');
const { pagesRouter, blocksRouter } = require('./routes/pageRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Standard HTTP security headers (production & enterprise proxy hygiene)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Middleware (15mb limit: büyük yedek JSON içe aktarmaları için)
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Serve static frontend assets (no-cache so updates always load immediately on refresh)
app.use(express.static(path.join(__dirname, '..', 'public'), {
  etag: true,
  maxAge: 0,
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// Dil (EN varsayılan, TR seçilebilir)
app.use(require('./middleware/lang'));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/tags', tagRoutes);
app.use('/api/pages', pagesRouter);
app.use('/api/blocks', blocksRouter);

// Dynamic sitemap.xml (uses active host & HTTPS protocol behind reverse proxy)
app.get('/sitemap.xml', (req, res) => {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('host') || 'localhost:3000';
  const baseUrl = `${proto}://${host}`;
  const today = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${baseUrl}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`);
});

// Healthcheck (bootVersion: süreç sürümünü doğrulamak için)
const BOOT_VERSION = 'seo-ready-v16-20261205';
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    version: BOOT_VERSION,
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Single Page Application (SPA) routing fallback
app.use((req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ success: false, error: 'Endpoint bulunamadı' });
  }
  const indexPath = path.join(__dirname, '..', 'public', 'index.html');
  if (require('fs').existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(200).send('SelfNote Backend çalışıyor. Frontend hazırlanıyor...');
  }
});

// Start Server
app.listen(PORT, '0.0.0.0', () => {
  console.log('\n==================================================');
  console.log('   🚀 SelfNote Sunucusu Başarıyla Başlatıldı!     ');
  console.log('==================================================');
  console.log(` > Yerel Adres:          http://localhost:${PORT}`);

  // Find local IP address so user can test on phone in same Wi-Fi
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(` > Ağ / Telefon Adresi:  http://${net.address}:${PORT}`);
      }
    }
  }
  console.log('==================================================\n');
});
