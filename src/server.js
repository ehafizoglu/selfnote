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
const zlib = require('zlib');

const authRoutes = require('./routes/authRoutes');
const taskRoutes = require('./routes/taskRoutes');
const tagRoutes = require('./routes/tagRoutes');
const { pagesRouter, blocksRouter } = require('./routes/pageRoutes');
const adminRoutes = require('./routes/adminRoutes');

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

// Zero-dependency Gzip compression for HTML, CSS, JS, SVG & JSON API payloads
app.use((req, res, next) => {
  const accept = String(req.headers['accept-encoding'] || '');
  if (req.method === 'HEAD' || !/\bgzip\b/i.test(accept)) {
    return next();
  }

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const origWriteHead = res.writeHead.bind(res);

  let mode = null; // null | 'passthrough' | 'gzip'
  let gzip = null;
  let endCb = null;

  const isCompressible = () => {
    if (res.statusCode === 204 || res.statusCode === 206 || res.statusCode === 304) return false;
    if (res.getHeader('content-encoding') || res.getHeader('content-range')) return false;
    const ct = String(res.getHeader('content-type') || '');
    return /^(text\/|application\/(?:json|javascript|ecmascript|xml)|image\/svg\+xml)/i.test(ct);
  };

  const toBuffer = (chunk, encoding) => {
    if (chunk === undefined || chunk === null) return Buffer.alloc(0);
    return Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), encoding || 'utf8');
  };

  const initGzipStream = () => {
    mode = 'gzip';
    res.removeHeader('Content-Length');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.writeHead = origWriteHead;

    gzip = zlib.createGzip({ level: 6 });
    gzip.on('data', (d) => {
      if (!origWrite(d) && gzip && !gzip.destroyed) {
        gzip.pause();
        res.once('drain', () => {
          if (gzip && !gzip.destroyed) gzip.resume();
        });
      }
    });
    gzip.on('drain', () => {
      res.emit('drain');
    });
    gzip.on('end', () => {
      if (!res.writableEnded) {
        origEnd(endCb || undefined);
      }
    });
    gzip.on('error', () => {
      if (!res.writableEnded) origEnd();
    });
    res.on('close', () => {
      if (gzip && !gzip.destroyed) gzip.destroy();
    });
  };

  // Defer writeHead until body starts so compression headers can still be adjusted
  res.writeHead = function patchedWriteHead(statusCode, statusMessage, headers) {
    res.statusCode = statusCode;
    const hdrObj = typeof statusMessage === 'object' && statusMessage !== null ? statusMessage : headers;
    if (typeof statusMessage === 'string') {
      res.statusMessage = statusMessage;
    }
    if (hdrObj && typeof hdrObj === 'object') {
      for (const [k, v] of Object.entries(hdrObj)) {
        res.setHeader(k, v);
      }
    }
    return res;
  };

  res.write = function patchedWrite(chunk, encoding, cb) {
    if (mode === null) {
      if (isCompressible()) {
        initGzipStream();
      } else {
        mode = 'passthrough';
        res.writeHead = origWriteHead;
      }
    }
    if (mode === 'gzip') {
      return gzip.write(toBuffer(chunk, encoding), cb);
    }
    return origWrite(chunk, encoding, cb);
  };

  res.end = function patchedEnd(chunk, encoding, cb) {
    if (typeof chunk === 'function') {
      cb = chunk;
      chunk = undefined;
    } else if (typeof encoding === 'function') {
      cb = encoding;
      encoding = undefined;
    }

    if (mode === null) {
      res.writeHead = origWriteHead;
      const buf = toBuffer(chunk, encoding);
      if (buf.length >= 1024 && isCompressible()) {
        mode = 'gzip';
        const gz = zlib.gzipSync(buf, { level: 6 });
        res.removeHeader('Content-Length');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', gz.length);
        return origEnd(gz, cb);
      }
      mode = 'passthrough';
      return origEnd(chunk, encoding, cb);
    }

    if (mode === 'gzip') {
      endCb = cb || null;
      if (chunk !== undefined && chunk !== null) {
        gzip.end(toBuffer(chunk, encoding));
      } else {
        gzip.end();
      }
      return res;
    }

    return origEnd(chunk, encoding, cb);
  };

  next();
});

// Middleware (15mb limit: büyük yedek JSON içe aktarmaları için)
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Serve static frontend assets: HTML always revalidates; ?v=... versioned JS/CSS are cached aggressively
app.use(express.static(path.join(__dirname, '..', 'public'), {
  etag: true,
  maxAge: 0,
  setHeaders(res, filePath) {
    const req = res.req;
    if (/\.html$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (/\.(js|css)$/i.test(filePath) && req && req.query && req.query.v) {
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    } else if (/\.(js|css)$/i.test(filePath)) {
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
app.use('/api/admin', adminRoutes);

// Yönetim paneli (sayfa herkese açık HTML; veriler /api/admin ile korunur)
app.get('/admin', (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});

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
