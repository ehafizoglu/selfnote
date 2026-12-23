const express = require('express');
const { queryOne, queryAll, execute } = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { attachTagsToTasks, syncTaskTags } = require('../utils/tags');
const { attachNotesToTasks, insertRestoredTaskNotes } = require('../utils/taskNotes');
const { computePagePerformance } = require('../utils/performance');
const { buildWorkbookXlsx } = require('../utils/xlsxBuilder');
const { VALID_SHARE_PERMISSIONS, normalizeSharePermission, getBlockAccess } = require('../utils/shareAuth');
const { logBlockHistory, getBlockHistory, describeTextFormat } = require('../utils/blockHistory');

const pagesRouter = express.Router();
pagesRouter.use(authenticateToken);

const blocksRouter = express.Router();
blocksRouter.use(authenticateToken);

// Helper: mark page as updated
function touchPage(pageId, userId) {
  execute(
    'UPDATE pages SET updated_at = ? WHERE id = ? AND user_id = ?',
    new Date().toISOString(),
    pageId,
    userId
  );
}

// ==========================================
// PAGES
// ==========================================

// GET / (list all pages of user, ordered, plus shared frame count)
pagesRouter.get('/', (req, res) => {
  try {
    const userId = req.user.id;
    const pages = queryAll(
      `SELECT p.*, (SELECT COUNT(*) FROM blocks b WHERE b.page_id = p.id) AS block_count
       FROM pages p WHERE p.user_id = ? ORDER BY p.position ASC, p.id ASC`,
      userId
    );
    const sharedRow = queryOne(
      'SELECT COUNT(*) AS cnt FROM block_shares WHERE shared_with_user_id = ?',
      userId
    );
    const shared_count = sharedRow ? Number(sharedRow.cnt) : 0;
    return res.json({ success: true, pages, shared_count });
  } catch (err) {
    console.error('List pages error:', err);
    return res.status(500).json({ success: false, error: 'Sayfalar yüklenemedi.' });
  }
});

// POST / (create page)
pagesRouter.post('/', (req, res) => {
  try {
    const userId = req.user.id;
    const title = req.body.title && typeof req.body.title === 'string' && req.body.title.trim()
      ? req.body.title.trim()
      : req.t('Yeni Sayfa', 'New Page');

    const orderRow = queryOne(
      'SELECT COALESCE(MAX(position), 0) + 1 AS next FROM pages WHERE user_id = ?',
      userId
    );

    const result = execute(
      'INSERT INTO pages (user_id, title, position) VALUES (?, ?, ?)',
      userId,
      title,
      orderRow.next
    );

    const page = queryOne('SELECT * FROM pages WHERE id = ?', result.lastInsertRowid);
    return res.status(201).json({ success: true, page });
  } catch (err) {
    console.error('Create page error:', err);
    return res.status(500).json({ success: false, error: 'Sayfa oluşturulamadı.' });
  }
});

// Helper: load all tasks for list blocks in a single SQL query (eliminates N+1)
function attachTasksToBlocks(blocks, userId, { includeNotes = true, ignoreUserFilter = false } = {}) {
  const byBlock = new Map();
  const listIds = [];
  for (const b of blocks) {
    b.tasks = [];
    if (b.type === 'list') {
      listIds.push(b.id);
      byBlock.set(b.id, b.tasks);
    }
  }
  if (listIds.length === 0) return blocks;

  const placeholders = listIds.map(() => '?').join(',');
  const allTasks = ignoreUserFilter
    ? queryAll(
        `SELECT * FROM tasks
         WHERE block_id IN (${placeholders})
         ORDER BY is_completed ASC, position ASC, created_at ASC, id ASC`,
        ...listIds
      )
    : queryAll(
        `SELECT * FROM tasks
         WHERE user_id = ? AND block_id IN (${placeholders})
         ORDER BY is_completed ASC, position ASC, created_at ASC, id ASC`,
        userId,
        ...listIds
      );
  for (const t of allTasks) {
    const arr = byBlock.get(t.block_id);
    if (arr) arr.push(t);
  }
  attachTagsToTasks(allTasks);
  if (includeNotes) attachNotesToTasks(allTasks);
  return blocks;
}

// GET /:id (page detail + ordered blocks with tasks)
pagesRouter.get('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const page = queryOne('SELECT * FROM pages WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: 'Sayfa bulunamadı.' });
    }

    const blocks = queryAll(
      `SELECT b.*, (SELECT COUNT(*) FROM block_shares bs WHERE bs.block_id = b.id) AS share_count
       FROM blocks b
       WHERE b.page_id = ? AND b.user_id = ?
       ORDER BY b.position ASC, b.id ASC`,
      page.id,
      userId
    );

    attachTasksToBlocks(blocks, userId, { includeNotes: true });

    return res.json({ success: true, page, blocks });
  } catch (err) {
    console.error('Get page error:', err);
    return res.status(500).json({ success: false, error: 'Sayfa yüklenemedi.' });
  }
});

// Yardımcılar: Excel raporu tarih, süre ve alt görev ağaç sırası
function parseUtcDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)
    ? `${s.replace(' ', 'T')}Z`
    : s;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatReportDate(raw, tz, tzOffsetMin, lang) {
  const d = parseUtcDate(raw);
  if (!d) return '';
  if (tz && typeof tz === 'string') {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(d);
      const get = (type) => (parts.find(p => p.type === type) || {}).value || '00';
      return lang === 'en'
        ? `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
        : `${get('day')}.${get('month')}.${get('year')} ${get('hour')}:${get('minute')}`;
    } catch (_) {
      // Geçersiz IANA saat dilimi adı gelirse offset yedeğine düş
    }
  }
  const shifted = new Date(d.getTime() - (Number.isFinite(tzOffsetMin) ? tzOffsetMin : 0) * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  const Y = shifted.getUTCFullYear();
  const M = pad(shifted.getUTCMonth() + 1);
  const D = pad(shifted.getUTCDate());
  const h = pad(shifted.getUTCHours());
  const m = pad(shifted.getUTCMinutes());
  return lang === 'en' ? `${Y}-${M}-${D} ${h}:${m}` : `${D}.${M}.${Y} ${h}:${m}`;
}

function formatReportDuration(startRaw, endRaw, lang) {
  const start = parseUtcDate(startRaw);
  const end = parseUtcDate(endRaw);
  if (!start || !end) return '';
  const diffMin = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
  if (diffMin < 1) return lang === 'en' ? '< 1 min' : '< 1 dk';
  const days = Math.floor(diffMin / 1440);
  const hours = Math.floor((diffMin % 1440) / 60);
  const mins = diffMin % 60;
  const parts = [];
  if (days > 0) parts.push(lang === 'en' ? `${days}d` : `${days} gün`);
  if (hours > 0) parts.push(lang === 'en' ? `${hours}h` : `${hours} sa`);
  if (mins > 0 && days === 0) parts.push(lang === 'en' ? `${mins}m` : `${mins} dk`);
  return parts.join(' ');
}

function orderBlockTasksTree(tasks) {
  const presentIds = new Set(tasks.map(t => t.id));
  const childrenOf = {};
  const orphanSubs = [];
  for (const t of tasks) {
    if (t.parent_id) {
      if (presentIds.has(t.parent_id)) {
        (childrenOf[t.parent_id] = childrenOf[t.parent_id] || []).push(t);
      } else {
        orphanSubs.push(t);
      }
    }
  }
  const out = [];
  for (const t of tasks) {
    if (t.parent_id) continue;
    out.push({ task: t, isSub: false });
    for (const ch of (childrenOf[t.id] || [])) {
      out.push({ task: ch, isSub: true });
    }
  }
  for (const orphan of orphanSubs) {
    out.push({ task: orphan, isSub: true });
  }
  return out;
}

function buildPerformanceSheet(pageTitle, nowFormatted, perf, lang) {
  const tr = (trText, enText) => (lang === 'en' ? enText : trText);
  const s = perf.summary;

  const emptyCells = (count, style = 0) => Array.from({ length: count }, () => ({ v: '', s: style }));
  const bannerSubtitle = tr(
    `Rapor Tarihi: ${nowFormatted}   •   Toplam: ${s.total} görev   •   Tamamlanan: ${s.completed}   •   Tamamlanma Oranı: %${s.completionRate}   •   Ort. Süre: ${s.avgText}`,
    `Exported: ${nowFormatted}   •   Total: ${s.total} tasks   •   Completed: ${s.completed}   •   Completion Rate: ${s.completionRate}%   •   Avg Time: ${s.avgText}`
  );

  const rows = [];
  const merges = ['A1:O1', 'A2:O2'];

  // Row 1-3: Title & Spacer
  rows.push({
    height: 28,
    cells: [{ v: tr(`📊 Performans Raporu — ${pageTitle}`, `📊 Performance Report — ${pageTitle}`), s: 1 }, ...emptyCells(14, 1)]
  });
  rows.push({
    height: 20,
    cells: [{ v: bannerSubtitle, s: 2 }, ...emptyCells(14, 2)]
  });
  rows.push({ height: 8, cells: [] });

  // Row 4-13: KPI Summary Table (A4:C13)
  rows.push({
    height: 24,
    cells: [
      { v: tr('Özet Performans Göstergesi', 'Performance KPI'), s: 3 },
      { v: tr('Değer', 'Value'), s: 3 },
      { v: tr('Detay / Not', 'Detail'), s: 3 }
    ]
  });

  const kpiRows = [
    { label: tr('Toplam Görev', 'Total Tasks'), val: s.total, detail: tr(`${s.open} açık / ${s.completed} tamamlandı`, `${s.open} open / ${s.completed} completed`), valStyle: 13 },
    { label: tr('Tamamlanan Görev', 'Completed Tasks'), val: s.completed, detail: tr(`Oran: %${s.completionRate}`, `Rate: ${s.completionRate}%`), valStyle: 7 },
    { label: tr('Açık Görev', 'Open Tasks'), val: s.open, detail: tr('Devam eden görevler', 'Active tasks'), valStyle: 6 },
    { label: tr('Tamamlanma Oranı (%)', 'Completion Rate (%)'), val: s.completionRate, detail: '%', valStyle: 13 },
    { label: tr('Son 7 Günde Tamamlanan', 'Completed (Last 7d)'), val: s.completedLast7d, detail: tr(`Son 7 günde açılan: ${s.createdLast7d}`, `Created (Last 7d): ${s.createdLast7d}`), valStyle: 6 },
    { label: tr('Bugün Tamamlanan', 'Completed Today'), val: s.completedToday, detail: tr(`Bugün açılan: ${s.createdToday}`, `Created today: ${s.createdToday}`), valStyle: 6 },
    { label: tr('Ort. Tamamlanma Süresi (saat)', 'Avg Completion (hours)'), val: s.avgHours !== null ? s.avgHours : 0, detail: s.avgText, valStyle: 6 },
    { label: tr('Medyan Tamamlanma Süresi (saat)', 'Median Completion (hours)'), val: s.medianHours !== null ? s.medianHours : 0, detail: s.medianText, valStyle: 6 },
    { label: tr('24 Saat İçinde Tamamlanan', 'Completed Within 24h'), val: s.sameDayCount, detail: `%${s.sameDayRate}`, valStyle: 6 }
  ];

  kpiRows.forEach(k => {
    rows.push({
      height: 21,
      cells: [
        { v: k.label, s: 0 },
        { v: k.val, t: 'n', s: k.valStyle },
        { v: k.detail, s: 11 }
      ]
    });
  });

  // Row 14: Spacer
  rows.push({ height: 10, cells: [] });

  // Row 15: Daily Performance Table Header (A15:D15)
  const dailyHeaderRow = rows.length + 1;
  rows.push({
    height: 24,
    cells: [
      { v: tr('Tarih (Son 14 Gün)', 'Date (Last 14d)'), s: 3 },
      { v: tr('Açılan', 'Created'), s: 3 },
      { v: tr('Tamamlanan', 'Completed'), s: 3 },
      { v: tr('Net Değişim', 'Net'), s: 3 }
    ]
  });

  const dailyStartRow = rows.length + 1;
  perf.dailySeries.forEach(d => {
    rows.push({
      height: 20,
      cells: [
        { v: d.label, s: 6 },
        { v: d.created, t: 'n', s: 6 },
        { v: d.completed, t: 'n', s: d.completed > 0 ? 7 : 6 },
        { v: d.net, t: 'n', s: d.net > 0 ? 7 : 6 }
      ]
    });
  });
  const dailyEndRow = rows.length;

  // Spacer
  rows.push({ height: 10, cells: [] });

  // Speed Distribution Table
  rows.push({
    height: 24,
    cells: [
      { v: tr('Tamamlanma Hızı Aralığı', 'Turnaround Time Bucket'), s: 3 },
      { v: tr('Görev Sayısı', 'Task Count'), s: 3 }
    ]
  });
  const speedStartRow = rows.length + 1;
  perf.speedBuckets.forEach(b => {
    rows.push({
      height: 20,
      cells: [
        { v: b.label, s: 0 },
        { v: b.count, t: 'n', s: 6 }
      ]
    });
  });
  const speedEndRow = rows.length;

  // Spacer
  rows.push({ height: 10, cells: [] });

  // Frame Breakdown Table
  const frameHeaderRow = rows.length + 1;
  rows.push({
    height: 24,
    cells: [
      { v: tr('Görev Listesi Bazlı Performans', 'List Frame'), s: 3 },
      { v: tr('Açık', 'Open'), s: 3 },
      { v: tr('Tamamlanan', 'Completed'), s: 3 },
      { v: tr('Tamamlanma %', 'Rate %'), s: 3 },
      { v: tr('Ort. Süre', 'Avg Time'), s: 3 }
    ]
  });
  const frameStartRow = rows.length + 1;
  if (perf.byFrame.length === 0) {
    rows.push({
      height: 22,
      cells: [
        { v: tr('Görev listesi bulunmuyor.', 'No task lists.'), s: 11 },
        { v: '', s: 11 }, { v: '', s: 11 }, { v: '', s: 11 }, { v: '', s: 11 }
      ]
    });
  } else {
    perf.byFrame.forEach(f => {
      rows.push({
        height: 21,
        cells: [
          { v: f.title, s: 0 },
          { v: f.open, t: 'n', s: 6 },
          { v: f.completed, t: 'n', s: 7 },
          { v: f.completionRate, t: 'n', s: 6 },
          { v: f.avgText, s: 6 }
        ]
      });
    });
  }
  const frameEndRow = rows.length;

  // Tag Breakdown Table (if tags exist)
  if (perf.byTag.length > 0) {
    rows.push({ height: 10, cells: [] });
    rows.push({
      height: 24,
      cells: [
        { v: tr('Etiket Bazlı Performans', 'Tag'), s: 3 },
        { v: tr('Açık', 'Open'), s: 3 },
        { v: tr('Tamamlanan', 'Completed'), s: 3 },
        { v: tr('Tamamlanma %', 'Rate %'), s: 3 },
        { v: tr('Ort. Süre', 'Avg Time'), s: 3 }
      ]
    });
    perf.byTag.forEach(tg => {
      rows.push({
        height: 21,
        cells: [
          { v: tg.name, s: 0 },
          { v: tg.open, t: 'n', s: 6 },
          { v: tg.completed, t: 'n', s: 7 },
          { v: tg.completionRate, t: 'n', s: 6 },
          { v: tg.avgText, s: 6 }
        ]
      });
    });
  }

  // Native Excel Charts placed neatly on Columns G..O (indices 6..14)
  const charts = [
    {
      type: 'column',
      title: tr('Son 14 Günlük Performans (Açılan vs Tamamlanan)', 'Last 14 Days Performance (Created vs Completed)'),
      fromCol: 6,
      fromRow: 3,
      toCol: 15,
      toRow: 17,
      showValues: true,
      categoriesRange: `$A$${dailyStartRow}:$A$${dailyEndRow}`,
      categories: perf.dailySeries.map(d => d.label),
      series: [
        {
          name: tr('Açılan', 'Created'),
          nameRange: `$B$${dailyHeaderRow}`,
          range: `$B$${dailyStartRow}:$B$${dailyEndRow}`,
          values: perf.dailySeries.map(d => d.created),
          color: '6366F1'
        },
        {
          name: tr('Tamamlanan', 'Completed'),
          nameRange: `$C$${dailyHeaderRow}`,
          range: `$C$${dailyStartRow}:$C$${dailyEndRow}`,
          values: perf.dailySeries.map(d => d.completed),
          color: '10B981'
        }
      ]
    },
    {
      type: 'doughnut',
      title: tr('Genel Tamamlanma Durumu', 'Overall Completion Status'),
      fromCol: 6,
      fromRow: 18,
      toCol: 10,
      toRow: 31,
      categoriesRange: '$A$6:$A$7',
      categories: [tr('Tamamlanan Görev', 'Completed Tasks'), tr('Açık Görev', 'Open Tasks')],
      series: [
        {
          name: tr('Durum', 'Status'),
          range: '$B$6:$B$7',
          values: [s.completed, s.open],
          colors: ['10B981', 'F59E0B']
        }
      ]
    },
    {
      type: 'column',
      title: tr('Tamamlanma Hızı Dağılımı', 'Completion Turnaround Speed'),
      fromCol: 10,
      fromRow: 18,
      toCol: 15,
      toRow: 31,
      showValues: true,
      categoriesRange: `$A$${speedStartRow}:$A$${speedEndRow}`,
      categories: perf.speedBuckets.map(b => b.label),
      series: [
        {
          name: tr('Tamamlanan Görev Sayısı', 'Completed Count'),
          range: `$B$${speedStartRow}:$B$${speedEndRow}`,
          values: perf.speedBuckets.map(b => b.count),
          color: '06B6D4'
        }
      ]
    }
  ];

  if (perf.byFrame.length > 0) {
    charts.push({
      type: 'bar',
      stacked: true,
      title: tr('Liste Bazlı Performans (Tamamlanan vs Açık)', 'Performance by Task List (Completed vs Open)'),
      fromCol: 6,
      fromRow: 32,
      toCol: 15,
      toRow: 47,
      showValues: true,
      categoriesRange: `$A$${frameStartRow}:$A$${frameEndRow}`,
      categories: perf.byFrame.map(f => f.title),
      series: [
        {
          name: tr('Tamamlanan', 'Completed'),
          nameRange: `$C$${frameHeaderRow}`,
          range: `$C$${frameStartRow}:$C$${frameEndRow}`,
          values: perf.byFrame.map(f => f.completed),
          color: '10B981'
        },
        {
          name: tr('Açık', 'Open'),
          nameRange: `$B$${frameHeaderRow}`,
          range: `$B$${frameStartRow}:$B$${frameEndRow}`,
          values: perf.byFrame.map(f => f.open),
          color: 'F59E0B'
        }
      ]
    });
  }

  return {
    name: tr('Performans', 'Performance'),
    columns: [
      { width: 32 }, // A
      { width: 13 }, // B
      { width: 18 }, // C
      { width: 15 }, // D
      { width: 15 }, // E
      { width: 3 },  // F (spacer)
      { width: 11 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 11 },
      { width: 11 }, { width: 11 }, { width: 11 }, { width: 11 } // G..O chart canvas
    ],
    rows,
    merges,
    freezeRow: 2,
    charts
  };
}

// GET /:id/performance — Aktif sayfanın görev tamamlama performans metriklerini JSON döner
pagesRouter.get('/:id/performance', (req, res) => {
  try {
    const userId = req.user.id;
    const lang = req.query.lang === 'tr'
      ? 'tr'
      : (req.query.lang === 'en' ? 'en' : (req.lang === 'en' ? 'en' : 'tr'));
    const tz = typeof req.query.tz === 'string' ? req.query.tz.trim() : '';
    const tzOffsetMin = Number.isFinite(Number(req.query.tzOffset)) ? Number(req.query.tzOffset) : 0;
    const days = Number(req.query.days) || 14;

    const page = queryOne('SELECT * FROM pages WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: req.t('Sayfa bulunamadı.', 'Page not found.') });
    }

    const blocks = queryAll(
      'SELECT * FROM blocks WHERE page_id = ? AND user_id = ? ORDER BY position ASC, id ASC',
      page.id,
      userId
    );
    attachTasksToBlocks(blocks, userId, { includeNotes: false });

    const performance = computePagePerformance(blocks, { tz, tzOffsetMin, lang, days });
    return res.json({ success: true, page: { id: page.id, title: page.title }, performance });
  } catch (err) {
    console.error('Page performance error:', err);
    return res.status(500).json({ success: false, error: req.t('Performans raporu hesaplanamadı.', 'Could not compute page performance.') });
  }
});

// GET /:id/export/excel — Aktif sayfanın Performans + tüm çerçevelerini ayrı Excel sekmeleri olarak .xlsx raporu üretir
pagesRouter.get('/:id/export/excel', (req, res) => {
  try {
    const userId = req.user.id;
    const lang = req.query.lang === 'tr'
      ? 'tr'
      : (req.query.lang === 'en' ? 'en' : (req.lang === 'en' ? 'en' : 'tr'));
    const tz = typeof req.query.tz === 'string' ? req.query.tz.trim() : '';
    const tzOffsetMin = Number.isFinite(Number(req.query.tzOffset)) ? Number(req.query.tzOffset) : 0;
    const tr = (trText, enText) => (lang === 'en' ? enText : trText);

    const page = queryOne('SELECT * FROM pages WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: tr('Sayfa bulunamadı.', 'Page not found.') });
    }

    const blocks = queryAll(
      'SELECT * FROM blocks WHERE page_id = ? AND user_id = ? ORDER BY position ASC, id ASC',
      page.id,
      userId
    );

    if (blocks.length === 0) {
      return res.status(400).json({
        success: false,
        error: tr('Bu sayfada Excel raporuna aktarılacak çerçeve bulunmuyor.', 'There are no frames to export on this page.')
      });
    }

    attachTasksToBlocks(blocks, userId, { includeNotes: true });

    const nowFormatted = formatReportDate(new Date().toISOString(), tz, tzOffsetMin, lang);
    const pageTitle = (page.title || '').trim() || tr('Adsız Sayfa', 'Untitled Page');

    const sheets = blocks.map((block, bIdx) => {
      if (block.type === 'list') {
        const frameTitle = (block.title || '').trim() || tr(`Görev Listesi ${bIdx + 1}`, `Task List ${bIdx + 1}`);
        const tasks = block.tasks || [];
        const ordered = orderBlockTasksTree(tasks);
        const taskById = new Map(tasks.map(t => [t.id, t]));
        const doneCount = tasks.filter(t => t.is_completed).length;
        const openCount = tasks.length - doneCount;

        const summaryText = tr(
          `Sayfa: ${pageTitle}   •   Rapor Tarihi: ${nowFormatted}   •   Toplam: ${tasks.length} görev (${openCount} açık, ${doneCount} tamamlandı)`,
          `Page: ${pageTitle}   •   Exported: ${nowFormatted}   •   Total: ${tasks.length} tasks (${openCount} open, ${doneCount} completed)`
        );

        const rows = [
          {
            height: 28,
            cells: [
              { v: frameTitle, s: 1 },
              { v: '', s: 1 }, { v: '', s: 1 }, { v: '', s: 1 }, { v: '', s: 1 },
              { v: '', s: 1 }, { v: '', s: 1 }, { v: '', s: 1 }, { v: '', s: 1 }
            ]
          },
          {
            height: 20,
            cells: [
              { v: summaryText, s: 2 },
              { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 },
              { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }
            ]
          },
          { height: 8, cells: [] },
          {
            height: 25,
            cells: [
              { v: '#', s: 3 },
              { v: tr('Tür', 'Type'), s: 3 },
              { v: tr('Görev', 'Task'), s: 3 },
              { v: tr('Takip Notları', 'Follow-up Notes'), s: 3 },
              { v: tr('Durum', 'Status'), s: 3 },
              { v: tr('Etiketler', 'Tags'), s: 3 },
              { v: tr('Oluşturulma Tarihi', 'Created At'), s: 3 },
              { v: tr('Tamamlanma Tarihi', 'Completed At'), s: 3 },
              { v: tr('Geçen Süre', 'Duration'), s: 3 }
            ]
          }
        ];

        if (ordered.length === 0) {
          rows.push({
            height: 24,
            cells: [
              { v: '', s: 11 },
              { v: '', s: 11 },
              { v: tr('Bu görev listesinde henüz kayıt yok.', 'No tasks in this list yet.'), s: 11 },
              { v: '', s: 11 }, { v: '', s: 11 }, { v: '', s: 11 },
              { v: '', s: 11 }, { v: '', s: 11 }, { v: '', s: 11 }
            ]
          });
        } else {
          ordered.forEach((item, idx) => {
            const t = item.task;
            const isSub = item.isSub;
            const isDone = !!t.is_completed;
            const sLeft = isDone ? 4 : (isSub ? 5 : 0);
            const sCenter = isDone ? 7 : (isSub ? 8 : 6);

            // Alt görevin kendi etiketi yoksa üst görev etiketlerini de raporda göster
            const directTags = Array.isArray(t.tags) ? t.tags : [];
            let effectiveTags = directTags;
            if (isSub && directTags.length === 0 && t.parent_id) {
              const parent = taskById.get(t.parent_id);
              if (parent && Array.isArray(parent.tags) && parent.tags.length > 0) {
                effectiveTags = parent.tags;
              }
            }
            const tagsStr = effectiveTags.map(tg => `#${tg.name}`).join(', ');
            const displayTitle = isSub ? `↳ ${t.title || ''}` : (t.title || '');
            const createdStr = formatReportDate(t.created_at, tz, tzOffsetMin, lang);
            const completedStr = isDone ? formatReportDate(t.completed_at, tz, tzOffsetMin, lang) : '—';
            const durationStr = isDone ? formatReportDuration(t.created_at, t.completed_at, lang) : '';
            const noteEntries = Array.isArray(t.notes) && t.notes.length > 0
              ? t.notes.map(n => {
                  const ts = formatReportDate(n.created_at, tz, tzOffsetMin, lang);
                  return ts ? `• [${ts}] ${n.content}` : `• ${n.content}`;
                })
              : [];
            const rawDesc = (t.description || '').trim();
            if (rawDesc) noteEntries.push(rawDesc);
            const notesStr = noteEntries.join('\n').slice(0, 32767);

            const notesVisualLines = notesStr
              ? notesStr.split('\n').reduce((acc, ln) => acc + Math.max(1, Math.ceil(ln.length / 46)), 0)
              : 1;
            const estLines = Math.max(
              Math.ceil(displayTitle.length / 42),
              notesVisualLines,
              1
            );
            const rowHeight = Math.max(22, Math.min(409, estLines * 16 + 10));

            rows.push({
              height: rowHeight,
              cells: [
                { v: idx + 1, t: 'n', s: sCenter },
                { v: isSub ? tr('↳ Alt Görev', '↳ Subtask') : tr('Görev', 'Task'), s: sCenter },
                { v: displayTitle, s: sLeft },
                { v: notesStr, s: sLeft },
                { v: isDone ? tr('Tamamlandı ✔', 'Completed ✔') : tr('Açık', 'Open'), s: sCenter },
                { v: tagsStr, s: sLeft },
                { v: createdStr, s: sCenter },
                { v: completedStr, s: sCenter },
                { v: durationStr, s: sCenter }
              ]
            });
          });
        }

        return {
          name: frameTitle,
          columns: [
            { width: 5 },
            { width: 13 },
            { width: 46 },
            { width: 52 },
            { width: 15 },
            { width: 22 },
            { width: 19 },
            { width: 19 },
            { width: 14 }
          ],
          rows,
          merges: ['A1:I1', 'A2:I2'],
          freezeRow: 4,
          autoFilter: `A4:I${rows.length}`
        };
      }

      // Not çerçevesi sekmesi (tüm not içeriği tek hücrede, satır sonları korunarak)
      const noteTitle = (block.title || '').trim() || tr(`Not ${bIdx + 1}`, `Note ${bIdx + 1}`);
      const noteCreated = formatReportDate(block.created_at, tz, tzOffsetMin, lang);
      const noteUpdated = formatReportDate(block.updated_at, tz, tzOffsetMin, lang);
      const noteCompleted = block.is_completed
        ? formatReportDate(block.completed_at || block.updated_at, tz, tzOffsetMin, lang)
        : '';
      const noteStatusPart = block.is_completed
        ? tr(`   •   Durum: Tamamlandı ✔ (${noteCompleted || '—'})`, `   •   Status: Completed ✔ (${noteCompleted || '—'})`)
        : '';
      const noteMeta = tr(
        `Sayfa: ${pageTitle}   •   Oluşturulma: ${noteCreated || '—'}   •   Son Güncelleme: ${noteUpdated || '—'}${noteStatusPart}`,
        `Page: ${pageTitle}   •   Created: ${noteCreated || '—'}   •   Updated: ${noteUpdated || '—'}${noteStatusPart}`
      );

      const rows = [
        { height: 28, cells: [{ v: noteTitle, s: 1 }] },
        { height: 20, cells: [{ v: noteMeta, s: 2 }] },
        { height: 8, cells: [] },
        { height: 25, cells: [{ v: tr('Not İçeriği', 'Note Content'), s: 9 }] }
      ];

      const rawContent = String(block.content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      if (rawContent.trim().length === 0) {
        rows.push({
          height: 28,
          cells: [{ v: tr('Bu not çerçevesi boş.', 'This note frame is empty.'), s: 11 }]
        });
      } else {
        const safeText = rawContent.slice(0, 32767); // Excel tek hücre karakter üst sınırı
        const totalVisualLines = safeText
          .split('\n')
          .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / 100)), 0);
        const noteRowHeight = Math.max(40, Math.min(409, totalVisualLines * 16 + 16));
        rows.push({
          height: noteRowHeight,
          cells: [{ v: safeText, s: 10 }]
        });
      }

      return {
        name: noteTitle,
        columns: [{ width: 110 }],
        rows,
        freezeRow: 4
      };
    });

    const performance = computePagePerformance(blocks, { tz, tzOffsetMin, lang, days: 14 });
    const performanceSheet = buildPerformanceSheet(pageTitle, nowFormatted, performance, lang);
    const xlsxBuffer = buildWorkbookXlsx([performanceSheet, ...sheets]);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const safeSlug = pageTitle
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 48) || 'SelfNote';
    const asciiFallback = safeSlug
      .replace(/ç/g, 'c').replace(/Ç/g, 'C')
      .replace(/ğ/g, 'g').replace(/Ğ/g, 'G')
      .replace(/ı/g, 'i').replace(/İ/g, 'I')
      .replace(/ö/g, 'o').replace(/Ö/g, 'O')
      .replace(/ş/g, 's').replace(/Ş/g, 'S')
      .replace(/ü/g, 'u').replace(/Ü/g, 'U')
      .replace(/[^a-zA-Z0-9_-]/g, '_') || 'SelfNote';
    const utf8Name = `SelfNote_${safeSlug}_${dateStamp}.xlsx`;
    const asciiName = `SelfNote_${asciiFallback}_${dateStamp}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(xlsxBuffer);
  } catch (err) {
    console.error('Excel export error:', err);
    return res.status(500).json({ success: false, error: req.t('Excel raporu oluşturulamadı.', 'Could not generate Excel report.') });
  }
});

// PUT /:id (rename page)
pagesRouter.put('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const page = queryOne('SELECT id FROM pages WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: 'Sayfa bulunamadı.' });
    }

    const title = req.body.title && typeof req.body.title === 'string' && req.body.title.trim()
      ? req.body.title.trim()
      : req.t('Yeni Sayfa', 'New Page');

    execute(
      'UPDATE pages SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      title,
      new Date().toISOString(),
      page.id,
      userId
    );

    const updated = queryOne('SELECT * FROM pages WHERE id = ?', page.id);
    return res.json({ success: true, page: updated });
  } catch (err) {
    console.error('Update page error:', err);
    return res.status(500).json({ success: false, error: 'Sayfa güncellenemedi.' });
  }
});

// DELETE /:id
pagesRouter.delete('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const page = queryOne('SELECT id FROM pages WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: 'Sayfa bulunamadı.' });
    }

    execute('DELETE FROM pages WHERE id = ? AND user_id = ?', page.id, userId);
    return res.json({ success: true, message: 'Sayfa silindi.' });
  } catch (err) {
    console.error('Delete page error:', err);
    return res.status(500).json({ success: false, error: 'Sayfa silinemedi.' });
  }
});

// PATCH /reorder ({ order: [id, id, ...] })
pagesRouter.patch('/reorder', (req, res) => {
  try {
    const userId = req.user.id;
    const order = Array.isArray(req.body.order) ? req.body.order : [];
    const nowIso = new Date().toISOString();

    for (let i = 0; i < order.length; i++) {
      execute(
        'UPDATE pages SET position = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        i,
        nowIso,
        order[i],
        userId
      );
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('Reorder pages error:', err);
    return res.status(500).json({ success: false, error: 'Sayfa sırası güncellenemedi.' });
  }
});

// Sadece geçerli hex formatındaki renkler kabul edilir, aksi halde null (tipin varsayılan rengi)
function normalizeColor(color) {
  if (typeof color !== 'string') return null;
  const c = color.trim();
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : null;
}

// Zaman damgalarını güvenle ISO'ya çevir
function safeIso(value, fallback = null) {
  const t = value ? Date.parse(value) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : fallback;
}

// Geri yükleme yardımıcıları
// RESTORE edilecek görev listesi: parent bağlarını YENİ id'lere
// remap ederek ekler. Dönüş: { lastRow[id]: yeniId } haritası.
function insertRestoredTasksList(blockId, userId, tasks) {
  const idMap = {};
  const list = Array.isArray(tasks) ? tasks : [];
  // 1) Öncelik: parent olmayan (üst seviye) görevler
  for (const t of list.filter(x => !x || !x.parent_id)) {
    const tId = insertRestoredTask(blockId, userId, t);
    if (tId && t) idMap[t.id] = tId;
  }
  // 2) Sonra alt görevler — parent'ı yeni id'ye bağla
  for (const t of list.filter(x => x && x.parent_id)) {
    const tId = insertRestoredTask(blockId, userId, t, idMap[t.parent_id] || null);
    if (tId && t) idMap[t.id] = tId;
  }
  return idMap;
}

// Tek görev geri yükle; dönen değer: yeni görev id (veya null). parentId: remap edilmiş üst görev
function insertRestoredTask(blockId, userId, t, parentId = null) {
  if (!t || typeof t.title !== 'string' || !t.title.trim()) return null;
  const prio = ['low', 'medium', 'high', 'urgent'].includes(t.priority) ? t.priority : 'medium';
  const cat = typeof t.category === 'string' && t.category.trim() ? t.category.trim() : 'Genel';

  // Yazı biçimi (boyut 12–22 px aralığına sabitlenir, geçersizse varsayılan)
  let fs = null;
  if (t.font_size !== undefined && t.font_size !== null) {
    const n = Math.round(Number(t.font_size));
    fs = Number.isFinite(n) ? Math.max(12, Math.min(22, n)) : null;
  }

  const posVal = t.position !== undefined && t.position !== null && Number.isFinite(Number(t.position))
    ? Math.round(Number(t.position))
    : 0;

  const result = execute(
    `INSERT INTO tasks
       (user_id, title, description, category, priority, due_date, is_completed, completed_at, is_starred, block_id, created_at, updated_at, font_size, is_bold, is_italic, parent_id, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId,
    t.title.trim(),
    t.description ? String(t.description) : null,
    cat,
    prio,
    safeIso(t.due_date),
    t.is_completed ? 1 : 0,
    t.is_completed ? (safeIso(t.completed_at, new Date().toISOString())) : null,
    t.is_starred ? 1 : 0,
    blockId,
    safeIso(t.created_at, new Date().toISOString()),
    new Date().toISOString(),
    fs,
    t.is_bold ? 1 : 0,
    t.is_italic ? 1 : 0,
    parentId || null,
    posVal
  );
  const newTaskId = result.lastInsertRowid;
  if (Array.isArray(t.tags) && t.tags.length > 0) {
    syncTaskTags(userId, newTaskId, t.tags);
  }
  if (Array.isArray(t.notes) && t.notes.length > 0) {
    insertRestoredTaskNotes(userId, newTaskId, t.notes);
  }
  return newTaskId;
}

function insertRestoredBlock(pageId, userId, b) {
  if (!b) return;
  const type = ['note', 'list'].includes(b.type) ? b.type : 'note';
  const posX = Number.isFinite(Number(b.pos_x)) ? Number(b.pos_x) : null;
  const posY = Number.isFinite(Number(b.pos_y)) ? Number(b.pos_y) : null;

  const posRow = queryOne(
    'SELECT COALESCE(MAX(position), 0) + 1 AS next FROM blocks WHERE page_id = ?',
    pageId
  );

  const blockCompleted = b.is_completed ? 1 : 0;
  const blockCompletedAt = blockCompleted ? safeIso(b.completed_at, new Date().toISOString()) : null;

  const result = execute(
    `INSERT INTO blocks (user_id, page_id, type, title, content, position, color, pos_x, pos_y, font_size, is_bold, is_italic, width, height, columns, is_completed, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId,
    pageId,
    type,
    b.title ? String(b.title) : '',
    b.content ? String(b.content) : '',
    posRow.next,
    normalizeColor(b.color),
    posX,
    posY,
    normalizeFontSize(b.font_size),
    b.is_bold ? 1 : 0,
    b.is_italic ? 1 : 0,
    clampInt(b.width, 240, 2400, null),
    clampInt(b.height, 110, 3000, null),
    clampInt(b.columns !== undefined && b.columns !== null ? b.columns : 1, 1, 3, 1),
    blockCompleted,
    blockCompletedAt
  );

  const blockId = result.lastInsertRowid;
  insertRestoredTasksList(blockId, userId, Array.isArray(b.tasks) ? b.tasks : []);
  return blockId;
}

// ==========================================
// BLOCKS (Çerçeveler: not / görev listesi)
// ==========================================

// POST /:id/blocks ({ type: 'note' | 'list', title? })
pagesRouter.post('/:id/blocks', (req, res) => {
  try {
    const userId = req.user.id;
    const page = queryOne('SELECT id FROM pages WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: 'Sayfa bulunamadı.' });
    }

    const type = ['note', 'list'].includes(req.body.type) ? req.body.type : 'note';
    const title = req.body.title && typeof req.body.title === 'string' && req.body.title.trim()
      ? req.body.title.trim()
      : (type === 'list' ? req.t('Yeni Görev Listesi', 'New Task List') : '');
    const color = normalizeColor(req.body.color);

    const orderRow = queryOne(
      'SELECT COALESCE(MAX(position), 0) + 1 AS next FROM blocks WHERE page_id = ?',
      page.id
    );

    const result = execute(
      `INSERT INTO blocks (user_id, page_id, type, title, content, position, color)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      userId,
      page.id,
      type,
      title,
      '',
      orderRow.next,
      color
    );

    const block = queryOne('SELECT * FROM blocks WHERE id = ?', result.lastInsertRowid);
    block.tasks = [];
    return res.status(201).json({ success: true, block });
  } catch (err) {
    console.error('Create block error:', err);
    return res.status(500).json({ success: false, error: 'Çerçeve eklenemedi.' });
  }
});

// Yazı biçimi: font boyutu 12–22 px aralığına sabitlenir, null = varsayılan
function normalizeFontSize(value) {
  if (value === undefined || value === null) return null;
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(12, Math.min(22, n)) : null;
}

// Tamsayıyı [min, max] aralığına sabitler; boş veya geçersizse fallback döner
function clampInt(value, min, max, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

// GET /api/blocks/shared-with-me — Frames shared read-only with the current user
blocksRouter.get('/shared-with-me', (req, res) => {
  try {
    const userId = req.user.id;
    const rows = queryAll(
      `SELECT b.*,
              s.id AS share_id,
              s.permission AS share_permission,
              s.created_at AS shared_at,
              u.id AS owner_id,
              u.username AS owner_username,
              u.display_name AS owner_display_name,
              p.title AS source_page_title
       FROM block_shares s
       INNER JOIN blocks b ON b.id = s.block_id
       INNER JOIN users u ON u.id = s.owner_user_id
       LEFT JOIN pages p ON p.id = b.page_id
       WHERE s.shared_with_user_id = ?
       ORDER BY s.created_at DESC, b.id DESC`,
      userId
    );

    const blocks = rows.map(b => {
      const perm = normalizeSharePermission(b.share_permission, 'read');
      return {
        ...b,
        is_shared: true,
        share_permission: perm,
        is_shared_readonly: perm === 'read'
      };
    });
    attachTasksToBlocks(blocks, null, { includeNotes: true, ignoreUserFilter: true });
    return res.json({ success: true, blocks });
  } catch (err) {
    console.error('Shared blocks list error:', err);
    return res.status(500).json({ success: false, error: req.t('Paylaşılan notlar yüklenemedi.', 'Failed to load shared frames.') });
  }
});

// GET /api/blocks/:id/shares — Owner lists users a frame is shared with
blocksRouter.get('/:id/shares', (req, res) => {
  try {
    const userId = req.user.id;
    const block = queryOne('SELECT id FROM blocks WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!block) {
      return res.status(404).json({ success: false, error: req.t('Çerçeve bulunamadı.', 'Frame not found.') });
    }

    const shares = queryAll(
      `SELECT s.id, s.shared_with_user_id AS user_id, s.permission, s.created_at,
              u.username, u.display_name
       FROM block_shares s
       INNER JOIN users u ON u.id = s.shared_with_user_id
       WHERE s.block_id = ? AND s.owner_user_id = ?
       ORDER BY s.created_at DESC, s.id DESC`,
      block.id,
      userId
    );
    const users = queryAll(
      `SELECT id, username, display_name
       FROM users
       WHERE id != ?
       ORDER BY COALESCE(NULLIF(TRIM(display_name), ''), username) COLLATE NOCASE ASC, username COLLATE NOCASE ASC`,
      userId
    );
    return res.json({ success: true, shares, users });
  } catch (err) {
    console.error('List block shares error:', err);
    return res.status(500).json({ success: false, error: req.t('Paylaşım listesi alınamadı.', 'Failed to load shares.') });
  }
});

// POST /api/blocks/:id/shares — Owner shares a frame read-only with one or multiple users
blocksRouter.post('/:id/shares', (req, res) => {
  try {
    const userId = req.user.id;
    const block = queryOne('SELECT id FROM blocks WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!block) {
      return res.status(404).json({ success: false, error: req.t('Çerçeve bulunamadı.', 'Frame not found.') });
    }

    const body = req.body || {};
    if (body.permission !== undefined && !VALID_SHARE_PERMISSIONS.includes(String(body.permission).trim().toLowerCase())) {
      return res.status(400).json({ success: false, error: req.t('Geçersiz paylaşım yetkisi.', 'Invalid share permission.') });
    }
    const perm = normalizeSharePermission(body.permission, 'read');
    const hasBatch = Array.isArray(body.user_ids) || Array.isArray(body.usernames);

    if (hasBatch) {
      const targetIds = new Set();
      if (Array.isArray(body.user_ids)) {
        for (const rawId of body.user_ids) {
          const id = Number(rawId);
          if (Number.isInteger(id) && id > 0 && id !== Number(userId)) {
            const u = queryOne('SELECT id FROM users WHERE id = ?', id);
            if (u) targetIds.add(u.id);
          }
        }
      }
      if (Array.isArray(body.usernames)) {
        for (const rawName of body.usernames) {
          const name = typeof rawName === 'string' ? rawName.trim().replace(/^@+/, '') : '';
          if (!name) continue;
          const u = queryOne('SELECT id FROM users WHERE username = ? COLLATE NOCASE', name);
          if (u && Number(u.id) !== Number(userId)) targetIds.add(u.id);
        }
      }

      if (targetIds.size === 0) {
        return res.status(400).json({ success: false, error: req.t('Paylaşılacak geçerli kullanıcı seçilmedi.', 'No valid users selected to share with.') });
      }

      const added = [];
      for (const targetId of targetIds) {
        const existing = queryOne(
          'SELECT id FROM block_shares WHERE block_id = ? AND shared_with_user_id = ?',
          block.id,
          targetId
        );
        if (existing) continue;

        const ins = execute(
          `INSERT INTO block_shares (block_id, owner_user_id, shared_with_user_id, permission)
           VALUES (?, ?, ?, ?)`,
          block.id,
          userId,
          targetId,
          perm
        );
        const createdShare = queryOne(
          `SELECT s.id, s.shared_with_user_id AS user_id, s.permission, s.created_at,
                  u.username, u.display_name
           FROM block_shares s
           INNER JOIN users u ON u.id = s.shared_with_user_id
           WHERE s.id = ?`,
          ins.lastInsertRowid
        );
        if (createdShare) {
          added.push(createdShare);
          logBlockHistory({
            blockId: block.id,
            userId,
            action: 'share_added',
            targetTitle: '@' + createdShare.username,
            newValue: perm,
            force: true
          });
        }
      }

      const shares = queryAll(
        `SELECT s.id, s.shared_with_user_id AS user_id, s.permission, s.created_at,
                u.username, u.display_name
         FROM block_shares s
         INNER JOIN users u ON u.id = s.shared_with_user_id
         WHERE s.block_id = ? AND s.owner_user_id = ?
         ORDER BY s.created_at DESC, s.id DESC`,
        block.id,
        userId
      );
      return res.status(201).json({
        success: true,
        share: added[0] || null,
        added,
        shares,
        share_count: shares.length
      });
    }

    const rawUsername = typeof body.username === 'string' ? body.username.trim().replace(/^@+/, '') : '';
    if (!rawUsername) {
      return res.status(400).json({ success: false, error: req.t('Kullanıcı adı gereklidir.', 'Username is required.') });
    }

    const target = queryOne('SELECT id, username, display_name FROM users WHERE username = ? COLLATE NOCASE', rawUsername);
    if (!target) {
      return res.status(404).json({ success: false, error: req.t(`"${rawUsername}" kullanıcısı bulunamadı.`, `User "${rawUsername}" not found.`) });
    }
    if (Number(target.id) === Number(userId)) {
      return res.status(400).json({ success: false, error: req.t('Kendi çerçevenizi kendinizle paylaşamazsınız.', 'You cannot share a frame with yourself.') });
    }

    const existing = queryOne(
      'SELECT id FROM block_shares WHERE block_id = ? AND shared_with_user_id = ?',
      block.id,
      target.id
    );
    if (existing) {
      return res.status(400).json({ success: false, error: req.t(`Bu çerçeve zaten @${target.username} ile paylaşılmış.`, `Already shared with @${target.username}.`) });
    }

    const ins = execute(
      `INSERT INTO block_shares (block_id, owner_user_id, shared_with_user_id, permission)
       VALUES (?, ?, ?, ?)`,
      block.id,
      userId,
      target.id,
      perm
    );

    const share = queryOne(
      `SELECT s.id, s.shared_with_user_id AS user_id, s.permission, s.created_at,
              u.username, u.display_name
       FROM block_shares s
       INNER JOIN users u ON u.id = s.shared_with_user_id
       WHERE s.id = ?`,
      ins.lastInsertRowid
    );
    if (share) {
      logBlockHistory({
        blockId: block.id,
        userId,
        action: 'share_added',
        targetTitle: '@' + share.username,
        newValue: perm,
        force: true
      });
    }
    const shares = queryAll(
      `SELECT s.id, s.shared_with_user_id AS user_id, s.permission, s.created_at,
              u.username, u.display_name
       FROM block_shares s
       INNER JOIN users u ON u.id = s.shared_with_user_id
       WHERE s.block_id = ? AND s.owner_user_id = ?
       ORDER BY s.created_at DESC, s.id DESC`,
      block.id,
      userId
    );
    return res.status(201).json({ success: true, share, shares, share_count: shares.length });
  } catch (err) {
    console.error('Create block share error:', err);
    return res.status(500).json({ success: false, error: req.t('Paylaşım oluşturulamadı.', 'Failed to share frame.') });
  }
});

// PUT /api/blocks/:id/shares/:targetUserId — Owner updates a recipient's permission level
blocksRouter.put('/:id/shares/:targetUserId', (req, res) => {
  try {
    const userId = req.user.id;
    const block = queryOne('SELECT id FROM blocks WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!block) {
      return res.status(404).json({ success: false, error: req.t('Çerçeve bulunamadı.', 'Frame not found.') });
    }

    const rawPerm = req.body && typeof req.body.permission === 'string' ? req.body.permission.trim().toLowerCase() : '';
    if (!VALID_SHARE_PERMISSIONS.includes(rawPerm)) {
      return res.status(400).json({ success: false, error: req.t('Geçersiz paylaşım yetkisi.', 'Invalid share permission.') });
    }

    const prevShare = queryOne(
      'SELECT permission FROM block_shares WHERE block_id = ? AND owner_user_id = ? AND shared_with_user_id = ?',
      block.id,
      userId,
      req.params.targetUserId
    );
    const upd = execute(
      `UPDATE block_shares
       SET permission = ?
       WHERE block_id = ? AND owner_user_id = ? AND shared_with_user_id = ?`,
      rawPerm,
      block.id,
      userId,
      req.params.targetUserId
    );
    if (!upd.changes) {
      return res.status(404).json({ success: false, error: req.t('Paylaşım kaydı bulunamadı.', 'Share record not found.') });
    }

    const share = queryOne(
      `SELECT s.id, s.shared_with_user_id AS user_id, s.permission, s.created_at,
              u.username, u.display_name
       FROM block_shares s
       INNER JOIN users u ON u.id = s.shared_with_user_id
       WHERE s.block_id = ? AND s.owner_user_id = ? AND s.shared_with_user_id = ?`,
      block.id,
      userId,
      req.params.targetUserId
    );
    if (share && prevShare && prevShare.permission !== rawPerm) {
      logBlockHistory({
        blockId: block.id,
        userId,
        action: 'share_updated',
        targetTitle: '@' + share.username,
        oldValue: prevShare.permission,
        newValue: rawPerm,
        force: true
      });
    }
    return res.json({ success: true, share });
  } catch (err) {
    console.error('Update block share error:', err);
    return res.status(500).json({ success: false, error: req.t('Paylaşım yetkisi güncellenemedi.', 'Failed to update share permission.') });
  }
});

// DELETE /api/blocks/:id/shares/:targetUserId — Owner revokes share
blocksRouter.delete('/:id/shares/:targetUserId', (req, res) => {
  try {
    const userId = req.user.id;
    const block = queryOne('SELECT id FROM blocks WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!block) {
      return res.status(404).json({ success: false, error: req.t('Çerçeve bulunamadı.', 'Frame not found.') });
    }

    const prevShare = queryOne(
      `SELECT s.permission, u.username
       FROM block_shares s
       INNER JOIN users u ON u.id = s.shared_with_user_id
       WHERE s.block_id = ? AND s.owner_user_id = ? AND s.shared_with_user_id = ?`,
      block.id,
      userId,
      req.params.targetUserId
    );
    const del = execute(
      'DELETE FROM block_shares WHERE block_id = ? AND owner_user_id = ? AND shared_with_user_id = ?',
      block.id,
      userId,
      req.params.targetUserId
    );
    if (del.changes && prevShare) {
      logBlockHistory({
        blockId: block.id,
        userId,
        action: 'share_removed',
        targetTitle: '@' + prevShare.username,
        oldValue: prevShare.permission,
        force: true
      });
    }
    const countRow = queryOne('SELECT COUNT(*) AS cnt FROM block_shares WHERE block_id = ?', block.id);
    return res.json({ success: true, share_count: countRow ? Number(countRow.cnt) : 0 });
  } catch (err) {
    console.error('Delete block share error:', err);
    return res.status(500).json({ success: false, error: req.t('Paylaşım kaldırılamadı.', 'Failed to remove share.') });
  }
});

// GET /api/blocks/:id/history — Change history for a shared frame (owner + any shared recipient)
blocksRouter.get('/:id/history', (req, res) => {
  try {
    const access = getBlockAccess(req.params.id, req.user.id);
    if (!access || !access.canRead) {
      return res.status(404).json({ success: false, error: req.t('Çerçeve bulunamadı.', 'Frame not found.') });
    }
    const { history, total } = getBlockHistory(access.block.id, {
      limit: req.query.limit,
      offset: req.query.offset
    });
    return res.json({
      success: true,
      block: {
        id: access.block.id,
        title: access.block.title,
        type: access.block.type
      },
      history,
      total
    });
  } catch (err) {
    console.error('Get block history error:', err);
    return res.status(500).json({ success: false, error: req.t('Tarihçe yüklenemedi.', 'Failed to load change history.') });
  }
});

// PUT /api/blocks/:id ({ title?, content?, pos_x?, pos_y?, color?, font_size?, is_bold?, is_italic?, width?, height?, columns?, is_completed?, completed_at? })
blocksRouter.put('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const access = getBlockAccess(req.params.id, userId);
    if (!access) {
      return res.status(404).json({ success: false, error: req.t('Çerçeve bulunamadı.', 'Frame not found.') });
    }

    const block = access.block;
    if (!access.isOwner) {
      // Shared editors / full-control collaborators may only edit note content and text formatting
      if (!access.canEdit || block.type !== 'note') {
        return res.status(403).json({ success: false, error: req.t('Bu çerçeveyi düzenleme yetkiniz yok.', 'You do not have permission to edit this frame.') });
      }
      const content = req.body.content !== undefined && req.body.content !== null
        ? String(req.body.content)
        : block.content;
      const fontSize = req.body.font_size !== undefined ? normalizeFontSize(req.body.font_size) : block.font_size;
      const boldVal = req.body.is_bold !== undefined ? (req.body.is_bold ? 1 : 0) : (block.is_bold ? 1 : 0);
      const italicVal = req.body.is_italic !== undefined ? (req.body.is_italic ? 1 : 0) : (block.is_italic ? 1 : 0);

      execute(
        `UPDATE blocks
         SET content = ?, font_size = ?, is_bold = ?, is_italic = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        content,
        fontSize,
        boldVal,
        italicVal,
        new Date().toISOString(),
        block.id,
        access.ownerUserId
      );

      const prevContent = block.content || '';
      const fmtChanged = fontSize !== block.font_size || boldVal !== (block.is_bold ? 1 : 0) || italicVal !== (block.is_italic ? 1 : 0);
      if (content !== prevContent) {
        logBlockHistory({
          blockId: block.id,
          userId,
          action: 'note_edited',
          targetTitle: block.title,
          oldValue: prevContent,
          newValue: content,
          coalesceSec: 60
        });
      } else if (fmtChanged) {
        logBlockHistory({
          blockId: block.id,
          userId,
          action: 'frame_format_changed',
          targetTitle: block.title,
          oldValue: describeTextFormat(block.font_size, block.is_bold, block.is_italic),
          newValue: describeTextFormat(fontSize, boldVal, italicVal)
        });
      }

      const updated = queryOne('SELECT * FROM blocks WHERE id = ?', block.id);
      return res.json({ success: true, block: updated });
    }

    const title = req.body.title !== undefined && req.body.title !== null && req.body.title.trim()
      ? req.body.title.trim()
      : block.title;
    const content = req.body.content !== undefined && req.body.content !== null
      ? String(req.body.content)
      : block.content;
    const posX = req.body.pos_x !== undefined && req.body.pos_x !== null ? Number(req.body.pos_x) : block.pos_x;
    const posY = req.body.pos_y !== undefined && req.body.pos_y !== null ? Number(req.body.pos_y) : block.pos_y;
    const color = req.body.color !== undefined ? normalizeColor(req.body.color) : block.color;

    // Biçim alanları: verilmemişse mevcut değer korunur (kısmi güncelleme)
    const fontSize = req.body.font_size !== undefined ? normalizeFontSize(req.body.font_size) : block.font_size;
    const boldVal = req.body.is_bold !== undefined ? (req.body.is_bold ? 1 : 0) : (block.is_bold ? 1 : 0);
    const italicVal = req.body.is_italic !== undefined ? (req.body.is_italic ? 1 : 0) : (block.is_italic ? 1 : 0);

    // Boyut: null = otomatik (içeriğe göre). Görev kolon sayısı 1–3
    const width = req.body.width !== undefined ? clampInt(req.body.width, 240, 2400, null) : block.width;
    const height = req.body.height !== undefined ? clampInt(req.body.height, 110, 3000, null) : block.height;
    const columns = req.body.columns !== undefined ? clampInt(req.body.columns, 1, 3, 1) : (block.columns || 1);

    // Tamamlanma durumu (özellikle not çerçeveleri için)
    let isCompleted = block.is_completed ? 1 : 0;
    let completedAt = block.completed_at || null;
    if (req.body.is_completed !== undefined) {
      isCompleted = req.body.is_completed ? 1 : 0;
      completedAt = isCompleted
        ? safeIso(req.body.completed_at, block.completed_at || new Date().toISOString())
        : null;
    }

    execute(
      `UPDATE blocks
       SET title = ?, content = ?, pos_x = ?, pos_y = ?, color = ?,
           font_size = ?, is_bold = ?, is_italic = ?, width = ?, height = ?, columns = ?,
           is_completed = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      title,
      content,
      Number.isFinite(posX) ? posX : null,
      Number.isFinite(posY) ? posY : null,
      color,
      fontSize,
      boldVal,
      italicVal,
      width,
      height,
      columns,
      isCompleted,
      completedAt,
      new Date().toISOString(),
      block.id,
      userId
    );

    const prevTitle = block.title || '';
    const prevContent = block.content || '';
    const prevCompleted = block.is_completed ? 1 : 0;
    const fmtChanged = fontSize !== block.font_size || boldVal !== (block.is_bold ? 1 : 0) || italicVal !== (block.is_italic ? 1 : 0);

    if (title !== prevTitle) {
      logBlockHistory({
        blockId: block.id,
        userId,
        action: 'frame_renamed',
        oldValue: prevTitle,
        newValue: title
      });
    }
    if (block.type === 'note' && content !== prevContent) {
      logBlockHistory({
        blockId: block.id,
        userId,
        action: 'note_edited',
        targetTitle: title,
        oldValue: prevContent,
        newValue: content,
        coalesceSec: 60
      });
    }
    if (isCompleted !== prevCompleted) {
      logBlockHistory({
        blockId: block.id,
        userId,
        action: isCompleted ? 'note_completed' : 'note_reopened',
        targetTitle: title
      });
    }
    if (fmtChanged && content === prevContent) {
      logBlockHistory({
        blockId: block.id,
        userId,
        action: 'frame_format_changed',
        targetTitle: title,
        oldValue: describeTextFormat(block.font_size, block.is_bold, block.is_italic),
        newValue: describeTextFormat(fontSize, boldVal, italicVal)
      });
    }

    const updated = queryOne('SELECT * FROM blocks WHERE id = ?', block.id);
    return res.json({ success: true, block: updated });
  } catch (err) {
    console.error('Update block error:', err);
    return res.status(500).json({ success: false, error: 'Çerçeve güncellenemedi.' });
  }
});

// DELETE /api/blocks/:id (list tasks cascade via FK)
blocksRouter.delete('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const block = queryOne('SELECT id FROM blocks WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!block) {
      return res.status(404).json({ success: false, error: 'Çerçeve bulunamadı.' });
    }

    execute('DELETE FROM blocks WHERE id = ? AND user_id = ?', block.id, userId);
    return res.json({ success: true, message: 'Çerçeve silindi.' });
  } catch (err) {
    console.error('Delete block error:', err);
    return res.status(500).json({ success: false, error: 'Çerçeve silinemedi.' });
  }
});

// POST /restore — Silinen çerçeveyi (içindeki görevler dahil) geri getir
blocksRouter.post('/restore', (req, res) => {
  try {
    const userId = req.user.id;
    const { page_id, type, title, content, color, pos_x, pos_y, font_size, is_bold, is_italic, width, height, columns, is_completed, completed_at, tasks } = req.body;

    const page = queryOne('SELECT id FROM pages WHERE id = ? AND user_id = ?', page_id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: 'Geri alınacak sayfa bulunamadı.' });
    }

    const blockId = insertRestoredBlock(page.id, userId, { type, title, content, color, pos_x, pos_y, font_size, is_bold, is_italic, width, height, columns, is_completed, completed_at, tasks });
    const block = queryOne('SELECT * FROM blocks WHERE id = ?', blockId);
    block.tasks = [];

    return res.status(201).json({ success: true, block });
  } catch (err) {
    console.error('Restore block error:', err);
    return res.status(500).json({ success: false, error: 'Çerçeve geri alınamadı.' });
  }
});

// PATCH /api/blocks/reorder ({ order: [id...] }) — sıralama çerçevelerin konumunu belirler
blocksRouter.patch('/reorder', (req, res) => {
  try {
    const userId = req.user.id;
    const order = Array.isArray(req.body.order) ? req.body.order : [];
    const nowIso = new Date().toISOString();

    for (let i = 0; i < order.length; i++) {
      execute(
        'UPDATE blocks SET position = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        i,
        nowIso,
        order[i],
        userId
      );
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('Reorder blocks error:', err);
    return res.status(500).json({ success: false, error: 'Çerçeve sırası güncellenemedi.' });
  }
});

// POST /restore — Silinen sayfayı (çerçeveleri ve görevleriyle) geri getir
pagesRouter.post('/restore', (req, res) => {
  try {
    const userId = req.user.id;
    const title = req.body.title && typeof req.body.title === 'string' && req.body.title.trim()
      ? req.body.title.trim()
      : req.t('Yeni Sayfa', 'New Page');
    const blocks = Array.isArray(req.body.blocks) ? req.body.blocks : [];

    const orderRow = queryOne(
      'SELECT COALESCE(MAX(position), 0) + 1 AS next FROM pages WHERE user_id = ?',
      userId
    );

    const result = execute(
      'INSERT INTO pages (user_id, title, position) VALUES (?, ?, ?)',
      userId,
      title,
      orderRow.next
    );
    const pageId = result.lastInsertRowid;

    for (const b of blocks) {
      insertRestoredBlock(pageId, userId, b);
    }

    const page = queryOne('SELECT * FROM pages WHERE id = ?', pageId);
    return res.status(201).json({ success: true, page });
  } catch (err) {
    console.error('Restore page error:', err);
    return res.status(500).json({ success: false, error: 'Sayfa geri alınamadı.' });
  }
});

// POST /:id/split-tasks — Seçili (ör. etiketle filtrelenmiş) görevleri mevcut listelerinden koparıp
// aynı sayfada yeni bir Görev Listesi çerçevesine taşır. Geri alma (undo) bilgisiyle döner.
pagesRouter.post('/:id/split-tasks', (req, res) => {
  try {
    const userId = req.user.id;
    const page = queryOne('SELECT id FROM pages WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: 'Sayfa bulunamadı.' });
    }

    const rawIds = Array.isArray(req.body.task_ids) ? req.body.task_ids : [];
    const taskIds = [...new Set(rawIds.map(Number).filter(n => Number.isInteger(n) && n > 0))];
    if (taskIds.length === 0) {
      return res.status(400).json({ success: false, error: 'Taşınacak görev seçilmedi.' });
    }

    const placeholders = taskIds.map(() => '?').join(',');
    const tasksToMove = queryAll(
      `SELECT t.id, t.block_id, t.parent_id
       FROM tasks t
       INNER JOIN blocks b ON b.id = t.block_id
       WHERE t.user_id = ? AND b.page_id = ? AND t.id IN (${placeholders})`,
      userId,
      page.id,
      ...taskIds
    );

    if (tasksToMove.length === 0) {
      return res.status(400).json({ success: false, error: 'Taşınacak uygun görev bulunamadı.' });
    }

    const movingIdSet = new Set(tasksToMove.map(t => t.id));
    const movedIds = [...movingIdSet];
    const movedPlaceholders = movedIds.map(() => '?').join(',');

    // Üst görevi taşınan ama kendisi taşınmayan alt görevlerin parent bağını kopar (çerçeve dışı parent kalmasın)
    const leftBehindChildren = queryAll(
      `SELECT id, block_id, parent_id
       FROM tasks
       WHERE user_id = ? AND parent_id IN (${movedPlaceholders})`,
      userId,
      ...movedIds
    ).filter(ch => !movingIdSet.has(ch.id));

    const title = req.body.title && typeof req.body.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 120)
      : req.t('Etiketli Görevler', 'Tagged Tasks');
    const color = normalizeColor(req.body.color);
    const posX = req.body.pos_x !== undefined && req.body.pos_x !== null && Number.isFinite(Number(req.body.pos_x))
      ? Math.max(0, Math.round(Number(req.body.pos_x)))
      : null;
    const posY = req.body.pos_y !== undefined && req.body.pos_y !== null && Number.isFinite(Number(req.body.pos_y))
      ? Math.max(0, Math.round(Number(req.body.pos_y)))
      : null;

    const orderRow = queryOne(
      'SELECT COALESCE(MAX(position), 0) + 1 AS next FROM blocks WHERE page_id = ?',
      page.id
    );

    const blockResult = execute(
      `INSERT INTO blocks (user_id, page_id, type, title, content, position, color, pos_x, pos_y)
       VALUES (?, ?, 'list', ?, '', ?, ?, ?, ?)`,
      userId,
      page.id,
      title,
      orderRow.next,
      color,
      posX,
      posY
    );
    const newBlockId = blockResult.lastInsertRowid;
    const nowIso = new Date().toISOString();

    // Undo için orijinal block_id ve parent_id snapshot'ını topla
    const tasksRestore = [];
    for (const t of tasksToMove) {
      tasksRestore.push({ id: t.id, block_id: t.block_id, parent_id: t.parent_id });
      const nextParentId = t.parent_id && movingIdSet.has(t.parent_id) ? t.parent_id : null;
      execute(
        'UPDATE tasks SET block_id = ?, parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        newBlockId,
        nextParentId,
        nowIso,
        t.id,
        userId
      );
    }

    for (const ch of leftBehindChildren) {
      tasksRestore.push({ id: ch.id, block_id: ch.block_id, parent_id: ch.parent_id });
      execute(
        'UPDATE tasks SET parent_id = NULL, updated_at = ? WHERE id = ? AND user_id = ?',
        nowIso,
        ch.id,
        userId
      );
    }

    touchPage(page.id, userId);

    const newBlock = queryOne('SELECT * FROM blocks WHERE id = ?', newBlockId);
    newBlock.tasks = queryAll(
      `SELECT * FROM tasks
       WHERE block_id = ? AND user_id = ?
       ORDER BY is_completed ASC, position ASC, created_at ASC, id ASC`,
      newBlockId,
      userId
    );
    attachTagsToTasks(newBlock.tasks);

    return res.status(201).json({
      success: true,
      message: `${tasksToMove.length} görev yeni "${title}" listesine taşındı.`,
      block: newBlock,
      moved_count: tasksToMove.length,
      undo_payload: {
        new_block_id: newBlockId,
        tasks_restore: tasksRestore
      }
    });
  } catch (err) {
    console.error('Split tasks error:', err);
    return res.status(500).json({ success: false, error: 'Görevler yeni listeye taşınamadı.' });
  }
});

// POST /api/blocks/unsplit — Ayrı listeye koparma işlemini geri alır (görevleri eski yerlerine taşır, yeni çerçeveyi siler)
blocksRouter.post('/unsplit', (req, res) => {
  try {
    const userId = req.user.id;
    const newBlockId = Number(req.body.new_block_id);
    const tasksRestore = Array.isArray(req.body.tasks_restore) ? req.body.tasks_restore : [];

    const newBlock = queryOne('SELECT id, page_id FROM blocks WHERE id = ? AND user_id = ?', newBlockId, userId);
    if (!newBlock) {
      return res.status(404).json({ success: false, error: 'Geri alınacak çerçeve bulunamadı.' });
    }

    const nowIso = new Date().toISOString();

    // 1. Adım: Görevleri eski çerçevelerine geri taşı (DELETE CASCADE'den önce!)
    for (const item of tasksRestore) {
      if (!item || !item.id || !item.block_id) continue;
      const origBlock = queryOne('SELECT id FROM blocks WHERE id = ? AND user_id = ?', item.block_id, userId);
      if (!origBlock) continue;
      execute(
        'UPDATE tasks SET block_id = ?, parent_id = NULL, updated_at = ? WHERE id = ? AND user_id = ?',
        item.block_id,
        nowIso,
        item.id,
        userId
      );
    }

    // 2. Adım: Orijinal parent_id bağlarını geri yükle
    for (const item of tasksRestore) {
      if (!item || !item.id || !item.parent_id) continue;
      const parentTask = queryOne('SELECT id, block_id FROM tasks WHERE id = ? AND user_id = ?', item.parent_id, userId);
      const childTask = queryOne('SELECT id, block_id FROM tasks WHERE id = ? AND user_id = ?', item.id, userId);
      if (parentTask && childTask && parentTask.block_id === childTask.block_id) {
        execute(
          'UPDATE tasks SET parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          item.parent_id,
          nowIso,
          item.id,
          userId
        );
      }
    }

    // 3. Adım: Yeni oluşturulmuş geçici çerçeveyi sil
    execute('DELETE FROM blocks WHERE id = ? AND user_id = ?', newBlockId, userId);
    touchPage(newBlock.page_id, userId);

    return res.json({ success: true, message: 'Ayırma işlemi geri alındı.' });
  } catch (err) {
    console.error('Unsplit block error:', err);
    return res.status(500).json({ success: false, error: 'Ayırma işlemi geri alınamadı.' });
  }
});

module.exports = {
  pagesRouter,
  blocksRouter
};

