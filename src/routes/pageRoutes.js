const express = require('express');
const { queryOne, queryAll, execute } = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { attachTagsToTasks, syncTaskTags } = require('../utils/tags');
const { attachNotesToTasks, insertRestoredTaskNotes } = require('../utils/taskNotes');
const { buildWorkbookXlsx } = require('../utils/xlsxBuilder');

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

// GET / (list all pages of user, ordered)
pagesRouter.get('/', (req, res) => {
  try {
    const userId = req.user.id;
    const pages = queryAll(
      `SELECT p.*, (SELECT COUNT(*) FROM blocks b WHERE b.page_id = p.id) AS block_count
       FROM pages p WHERE p.user_id = ? ORDER BY p.position ASC, p.id ASC`,
      userId
    );
    return res.json({ success: true, pages });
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

// GET /:id (page detail + ordered blocks with tasks)
pagesRouter.get('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const page = queryOne('SELECT * FROM pages WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: 'Sayfa bulunamadı.' });
    }

    const blocks = queryAll(
      'SELECT * FROM blocks WHERE page_id = ? AND user_id = ? ORDER BY position ASC, id ASC',
      page.id,
      userId
    );

    const allBlockTasks = [];
    for (const block of blocks) {
      if (block.type === 'list') {
        block.tasks = queryAll(
          `SELECT * FROM tasks
           WHERE block_id = ? AND user_id = ?
           ORDER BY is_completed ASC, position ASC, created_at ASC, id ASC`,
          block.id,
          userId
        );
        allBlockTasks.push(...block.tasks);
      } else {
        block.tasks = [];
      }
    }
    attachTagsToTasks(allBlockTasks);
    attachNotesToTasks(allBlockTasks);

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

// GET /:id/export/excel — Aktif sayfanın tüm çerçevelerini ayrı Excel sekmeleri olarak .xlsx raporu üretir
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

    const allBlockTasks = [];
    for (const block of blocks) {
      if (block.type === 'list') {
        block.tasks = queryAll(
          `SELECT * FROM tasks
           WHERE block_id = ? AND user_id = ?
           ORDER BY is_completed ASC, position ASC, created_at ASC, id ASC`,
          block.id,
          userId
        );
        allBlockTasks.push(...block.tasks);
      } else {
        block.tasks = [];
      }
    }
    attachTagsToTasks(allBlockTasks);
    attachNotesToTasks(allBlockTasks);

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
      const noteMeta = tr(
        `Sayfa: ${pageTitle}   •   Oluşturulma: ${noteCreated || '—'}   •   Son Güncelleme: ${noteUpdated || '—'}`,
        `Page: ${pageTitle}   •   Created: ${noteCreated || '—'}   •   Updated: ${noteUpdated || '—'}`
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

    const xlsxBuffer = buildWorkbookXlsx(sheets);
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

  const result = execute(
    `INSERT INTO blocks (user_id, page_id, type, title, content, position, color, pos_x, pos_y, font_size, is_bold, is_italic, width, height, columns)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    clampInt(b.columns !== undefined && b.columns !== null ? b.columns : 1, 1, 3, 1)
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

// PUT /api/blocks/:id ({ title?, content?, pos_x?, pos_y?, color?, font_size?, is_bold?, is_italic?, width?, height?, columns? })
blocksRouter.put('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const block = queryOne('SELECT * FROM blocks WHERE id = ? AND user_id = ?', req.params.id, userId);
    if (!block) {
      return res.status(404).json({ success: false, error: 'Çerçeve bulunamadı.' });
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

    execute(
      `UPDATE blocks
       SET title = ?, content = ?, pos_x = ?, pos_y = ?, color = ?,
           font_size = ?, is_bold = ?, is_italic = ?, width = ?, height = ?, columns = ?, updated_at = ?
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
      new Date().toISOString(),
      block.id,
      userId
    );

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
    const { page_id, type, title, content, color, pos_x, pos_y, font_size, is_bold, is_italic, width, height, columns, tasks } = req.body;

    const page = queryOne('SELECT id FROM pages WHERE id = ? AND user_id = ?', page_id, userId);
    if (!page) {
      return res.status(404).json({ success: false, error: 'Geri alınacak sayfa bulunamadı.' });
    }

    const blockId = insertRestoredBlock(page.id, userId, { type, title, content, color, pos_x, pos_y, font_size, is_bold, is_italic, width, height, columns, tasks });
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

