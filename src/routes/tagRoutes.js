const express = require('express');
const { db, queryOne, queryAll, execute } = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { ensureTag, normalizeTagNames, normalizeTagColor } = require('../utils/tags');

const router = express.Router();
router.use(authenticateToken);

// GET /api/tags — Kullanıcının tüm etiketlerini (görev sayılarıyla) listele
router.get('/', (req, res) => {
  try {
    const userId = req.user.id;
    const tags = queryAll(
      `SELECT tg.id, tg.name, tg.color, tg.position, tg.created_at,
              COUNT(tt.task_id) AS task_count
       FROM tags tg
       LEFT JOIN task_tags tt ON tt.tag_id = tg.id
       WHERE tg.user_id = ?
       GROUP BY tg.id
       ORDER BY tg.position ASC, tg.name COLLATE NOCASE ASC`,
      userId
    );
    return res.json({ success: true, tags });
  } catch (err) {
    console.error('Get tags error:', err);
    return res.status(500).json({ success: false, error: 'Etiketler yüklenemedi.' });
  }
});

// POST /api/tags — Yeni etiket oluştur (varsa mevcudu döner)
router.post('/', (req, res) => {
  try {
    const userId = req.user.id;
    const { name, color } = req.body;
    const normalized = normalizeTagNames([name]);
    if (!normalized.length) {
      return res.status(400).json({ success: false, error: 'Etiket adı boş bırakılamaz.' });
    }

    const tag = ensureTag(userId, normalized[0], color);
    return res.status(201).json({ success: true, tag });
  } catch (err) {
    console.error('Create tag error:', err);
    return res.status(500).json({ success: false, error: 'Etiket oluşturulamadı.' });
  }
});

// PATCH /api/tags/reorder — Etiketlerin görünüm sırasını kalıcı olarak günceller ({ order: [tagId, ...] })
router.patch('/reorder', (req, res) => {
  try {
    const userId = req.user.id;
    const rawOrder = Array.isArray(req.body.order) ? req.body.order : [];
    const orderIds = [...new Set(rawOrder.map(Number).filter(n => Number.isInteger(n) && n > 0))];

    db.exec('BEGIN');
    for (let i = 0; i < orderIds.length; i++) {
      execute(
        'UPDATE tags SET position = ? WHERE id = ? AND user_id = ?',
        i,
        orderIds[i],
        userId
      );
    }
    db.exec('COMMIT');

    return res.json({ success: true, count: orderIds.length });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    console.error('Reorder tags error:', err);
    return res.status(500).json({ success: false, error: 'Etiket sırası güncellenemedi.' });
  }
});

// PUT /api/tags/:id — Etiket adı veya rengini güncelle
router.put('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const tagId = req.params.id;
    const existing = queryOne('SELECT * FROM tags WHERE id = ? AND user_id = ?', tagId, userId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Etiket bulunamadı.' });
    }

    let nextName = existing.name;
    if (req.body.name !== undefined) {
      const normalized = normalizeTagNames([req.body.name]);
      if (!normalized.length) {
        return res.status(400).json({ success: false, error: 'Etiket adı boş olamaz.' });
      }
      nextName = normalized[0];
      const dup = queryOne(
        'SELECT id FROM tags WHERE user_id = ? AND LOWER(name) = LOWER(?) AND id != ?',
        userId,
        nextName,
        tagId
      );
      if (dup) {
        return res.status(400).json({ success: false, error: 'Bu isimde başka bir etiket zaten var.' });
      }
    }

    const nextColor = req.body.color !== undefined
      ? (normalizeTagColor(req.body.color) || existing.color)
      : existing.color;

    execute(
      'UPDATE tags SET name = ?, color = ? WHERE id = ? AND user_id = ?',
      nextName,
      nextColor,
      tagId,
      userId
    );

    const updated = queryOne('SELECT id, name, color, created_at FROM tags WHERE id = ?', tagId);
    return res.json({ success: true, tag: updated });
  } catch (err) {
    console.error('Update tag error:', err);
    return res.status(500).json({ success: false, error: 'Etiket güncellenemedi.' });
  }
});

// DELETE /api/tags/:id — Etiketi tamamen sil (görevlerden de kalkar)
router.delete('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const tagId = req.params.id;
    const existing = queryOne('SELECT id FROM tags WHERE id = ? AND user_id = ?', tagId, userId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Etiket bulunamadı.' });
    }

    execute('DELETE FROM tags WHERE id = ? AND user_id = ?', tagId, userId);
    return res.json({ success: true, message: 'Etiket silindi.' });
  } catch (err) {
    console.error('Delete tag error:', err);
    return res.status(500).json({ success: false, error: 'Etiket silinemedi.' });
  }
});

module.exports = router;
