const express = require('express');
const { db, queryOne, queryAll, execute } = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { ensureTag, syncTaskTags, attachTagsToTasks, attachTagsToTask } = require('../utils/tags');
const { attachNotesToTasks, attachNotesToTask, insertRestoredTaskNotes } = require('../utils/taskNotes');
const { computePagePerformance } = require('../utils/performance');
const { getBlockAccess, getTaskAccess } = require('../utils/shareAuth');
const { logBlockHistory, describeTextFormat } = require('../utils/blockHistory');

const router = express.Router();
router.use(authenticateToken); // Protect all task routes

// GET /api/tasks (list with filters)
router.get('/', (req, res) => {
  try {
    const userId = req.user.id;
    const { status, category, priority, starred, search, sort, block_id, tags, tag_mode } = req.query;

    let sql = 'SELECT * FROM tasks WHERE user_id = ?';
    const params = [userId];

    // Pano (Sayfalar dışı) görevler: block_id belirtilmemişse sadece serbest görevler göster
    if (block_id === 'none') {
      sql += ' AND block_id IS NULL';
    } else if (block_id) {
      sql += ' AND block_id = ?';
      params.push(block_id);
    } else {
      sql += ' AND block_id IS NULL';
    }

    if (status === 'completed') {
      sql += ' AND is_completed = 1';
    } else if (status === 'active') {
      sql += ' AND is_completed = 0';
    }

    if (category && category !== 'all') {
      sql += ' AND category = ?';
      params.push(category);
    }

    if (priority && priority !== 'all') {
      sql += ' AND priority = ?';
      params.push(priority);
    }

    if (starred === '1' || starred === 'true') {
      sql += ' AND is_starred = 1';
    }

    if (search && search.trim()) {
      sql += ' AND (title LIKE ? OR description LIKE ?)';
      const term = `%${search.trim()}%`;
      params.push(term, term);
    }

    // Etiket filtresi (tags=1,2 veya isimler; tag_mode=and|or, varsayılan: and = kesişim)
    if (tags && typeof tags === 'string' && tags.trim()) {
      const rawTokens = tags.split(',').map(s => s.trim()).filter(Boolean);
      const uniqueTokens = [...new Set(rawTokens)];
      if (uniqueTokens.length > 0) {
        const allNumeric = uniqueTokens.every(t => /^\d+$/.test(t));
        const mode = String(tag_mode || 'and').toLowerCase() === 'or' ? 'or' : 'and';
        const placeholders = uniqueTokens.map(() => '?').join(',');
        if (mode === 'or') {
          if (allNumeric) {
            sql += ` AND EXISTS (
              SELECT 1 FROM task_tags tt
              WHERE tt.task_id = tasks.id AND tt.tag_id IN (${placeholders})
            )`;
            params.push(...uniqueTokens.map(Number));
          } else {
            sql += ` AND EXISTS (
              SELECT 1 FROM task_tags tt
              INNER JOIN tags tg ON tg.id = tt.tag_id
              WHERE tt.task_id = tasks.id AND tg.user_id = ? AND LOWER(tg.name) IN (${placeholders})
            )`;
            params.push(userId, ...uniqueTokens.map(t => t.toLowerCase()));
          }
        } else {
          // AND (kesişim): seçili TÜM etiketler bu görevde olmalı
          if (allNumeric) {
            sql += ` AND (
              SELECT COUNT(DISTINCT tt.tag_id) FROM task_tags tt
              WHERE tt.task_id = tasks.id AND tt.tag_id IN (${placeholders})
            ) = ?`;
            params.push(...uniqueTokens.map(Number), uniqueTokens.length);
          } else {
            sql += ` AND (
              SELECT COUNT(DISTINCT LOWER(tg.name)) FROM task_tags tt
              INNER JOIN tags tg ON tg.id = tt.tag_id
              WHERE tt.task_id = tasks.id AND tg.user_id = ? AND LOWER(tg.name) IN (${placeholders})
            ) = ?`;
            params.push(userId, ...uniqueTokens.map(t => t.toLowerCase()), uniqueTokens.length);
          }
        }
      }
    }

    // Sorting
    if (sort === 'oldest') {
      sql += ' ORDER BY is_completed ASC, is_starred DESC, created_at ASC';
    } else if (sort === 'due_date') {
      sql += ' ORDER BY is_completed ASC, due_date IS NULL, due_date ASC, is_starred DESC';
    } else if (sort === 'priority') {
      sql += ` ORDER BY is_completed ASC, is_starred DESC,
        CASE priority
          WHEN 'urgent' THEN 1
          WHEN 'high' THEN 2
          WHEN 'medium' THEN 3
          WHEN 'low' THEN 4
          ELSE 5
        END ASC, created_at DESC`;
    } else if (sort === 'completed_at') {
      sql += ' ORDER BY completed_at DESC NULLS LAST, created_at DESC';
    } else {
      // Default: Starred first, uncompleted first, newest first
      sql += ' ORDER BY is_completed ASC, is_starred DESC, created_at DESC';
    }

    const tasks = queryAll(sql, ...params);
    attachTagsToTasks(tasks);
    return res.json({ success: true, count: tasks.length, tasks });
  } catch (err) {
    console.error('Get tasks error:', err);
    return res.status(500).json({ success: false, error: 'Görevler yüklenemedi.' });
  }
});

// GET /api/tasks/stats
router.get('/stats', (req, res) => {
  try {
    const userId = req.user.id;

    const total = queryOne('SELECT COUNT(*) as count FROM tasks WHERE user_id = ?', userId).count;
    const completed = queryOne('SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND is_completed = 1', userId).count;
    const active = total - completed;
    const starred = queryOne('SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND is_starred = 1', userId).count;

    // Completed today
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const completedToday = queryOne(
      'SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND is_completed = 1 AND completed_at >= ?',
      userId,
      todayStart.toISOString()
    ).count;

    // Overdue tasks (due_date in past and not completed)
    const nowIso = new Date().toISOString();
    const overdue = queryOne(
      'SELECT COUNT(*) as count FROM tasks WHERE user_id = ? AND is_completed = 0 AND due_date IS NOT NULL AND due_date < ?',
      userId,
      nowIso
    ).count;

    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

    return res.json({
      success: true,
      stats: {
        total,
        completed,
        active,
        starred,
        completedToday,
        overdue,
        completionRate
      }
    });
  } catch (err) {
    console.error('Stats error:', err);
    return res.status(500).json({ success: false, error: 'İstatistikler alınamadı.' });
  }
});

// GET /api/tasks/performance — Kullanıcının tüm çerçevelerindeki tamamlama performansını ölçer
router.get('/performance', (req, res) => {
  try {
    const userId = req.user.id;
    const lang = req.query.lang === 'en' ? 'en' : (req.lang === 'en' ? 'en' : 'tr');
    const tz = typeof req.query.tz === 'string' ? req.query.tz.trim() : '';
    const tzOffsetMin = Number.isFinite(Number(req.query.tzOffset)) ? Number(req.query.tzOffset) : 0;
    const days = Number(req.query.days) || 14;

    const blocks = queryAll(
      "SELECT * FROM blocks WHERE user_id = ? AND type = 'list' ORDER BY page_id ASC, position ASC, id ASC",
      userId
    );
    const allTasks = [];
    for (const block of blocks) {
      block.tasks = queryAll('SELECT * FROM tasks WHERE block_id = ? AND user_id = ?', block.id, userId);
      allTasks.push(...block.tasks);
    }
    const orphanTasks = queryAll('SELECT * FROM tasks WHERE block_id IS NULL AND user_id = ?', userId);
    if (orphanTasks.length > 0) {
      blocks.push({ id: 0, type: 'list', title: lang === 'en' ? 'General Tasks' : 'Genel Görevler', tasks: orphanTasks });
      allTasks.push(...orphanTasks);
    }
    attachTagsToTasks(allTasks);

    const performance = computePagePerformance(blocks, { tz, tzOffsetMin, lang, days });
    return res.json({ success: true, performance });
  } catch (err) {
    console.error('Tasks performance error:', err);
    return res.status(500).json({ success: false, error: req.t('Performans verileri hesaplanamadı.', 'Could not compute performance metrics.') });
  }
});

// PATCH /api/tasks/reorder — Görev sırasını (ve gerekirse çerçeve/alt görev bağını) kalıcı olarak günceller
// Body: { block_id: number, order: [taskId, ...], moved_task_id?: number, parent_id?: number | null }
router.patch('/reorder', (req, res) => {
  try {
    const userId = req.user.id;
    const blockId = req.body.block_id !== undefined && req.body.block_id !== null && req.body.block_id !== ''
      ? Number(req.body.block_id)
      : null;
    const rawOrder = Array.isArray(req.body.order) ? req.body.order : [];
    const orderIds = [...new Set(rawOrder.map(Number).filter(n => Number.isInteger(n) && n > 0))];

    let blockAccess = null;
    if (blockId !== null) {
      blockAccess = getBlockAccess(blockId, userId);
      if (!blockAccess) {
        return res.status(404).json({ success: false, error: 'Hedef çerçeve bulunamadı.' });
      }
      if (!blockAccess.canEdit) {
        return res.status(403).json({ success: false, error: req.t('Bu çerçevede sıralama yapma yetkiniz yok.', 'You do not have permission to reorder tasks in this frame.') });
      }
    }

    const targetOwnerId = blockAccess ? blockAccess.ownerUserId : userId;
    const isSharedTarget = !!(blockAccess && !blockAccess.isOwner);
    const nowIso = new Date().toISOString();
    const movedTaskId = req.body.moved_task_id ? Number(req.body.moved_task_id) : null;
    const hasParentUpdate = req.body.parent_id !== undefined;

    if (isSharedTarget && movedTaskId) {
      const movedTask = queryOne('SELECT id, block_id FROM tasks WHERE id = ? AND user_id = ?', movedTaskId, targetOwnerId);
      if (!movedTask || Number(movedTask.block_id) !== blockId) {
        return res.status(403).json({ success: false, error: req.t('Paylaşılan görevler başka çerçeveye taşınamaz.', 'Shared tasks cannot be moved to another frame.') });
      }
    }

    db.exec('BEGIN');

    // Çerçeve değişikliği varsa taşınan görevin alt görevlerini de yeni çerçeveye taşı (sadece sahip için)
    if (!isSharedTarget && movedTaskId && blockId !== null) {
      const movedTask = queryOne('SELECT id, block_id FROM tasks WHERE id = ? AND user_id = ?', movedTaskId, targetOwnerId);
      if (movedTask && Number(movedTask.block_id) !== blockId) {
        execute(
          'UPDATE tasks SET block_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          blockId,
          nowIso,
          movedTaskId,
          targetOwnerId
        );
        execute(
          'UPDATE tasks SET block_id = ?, updated_at = ? WHERE parent_id = ? AND user_id = ?',
          blockId,
          nowIso,
          movedTaskId,
          targetOwnerId
        );
      }
    }

    // Alt görev bağı güncellendiyse (ör. alt görev üst seviyeye çıkarıldıysa)
    if (movedTaskId && hasParentUpdate) {
      const nextParent = req.body.parent_id === null ? null : Number(req.body.parent_id);
      if (nextParent === null) {
        if (isSharedTarget) {
          execute(
            'UPDATE tasks SET parent_id = NULL, updated_at = ? WHERE id = ? AND user_id = ? AND block_id = ?',
            nowIso,
            movedTaskId,
            targetOwnerId,
            blockId
          );
        } else {
          execute(
            'UPDATE tasks SET parent_id = NULL, updated_at = ? WHERE id = ? AND user_id = ?',
            nowIso,
            movedTaskId,
            targetOwnerId
          );
        }
      } else if (Number.isInteger(nextParent) && nextParent !== movedTaskId) {
        const parentTask = queryOne('SELECT id, block_id, parent_id FROM tasks WHERE id = ? AND user_id = ?', nextParent, targetOwnerId);
        if (parentTask && !parentTask.parent_id && (blockId === null || Number(parentTask.block_id) === blockId)) {
          if (isSharedTarget) {
            execute(
              'UPDATE tasks SET parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ? AND block_id = ?',
              nextParent,
              nowIso,
              movedTaskId,
              targetOwnerId,
              blockId
            );
          } else {
            execute(
              'UPDATE tasks SET parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
              nextParent,
              nowIso,
              movedTaskId,
              targetOwnerId
            );
          }
        }
      }
    }

    for (let i = 0; i < orderIds.length; i++) {
      if (isSharedTarget) {
        execute(
          'UPDATE tasks SET position = ?, updated_at = ? WHERE id = ? AND user_id = ? AND block_id = ?',
          i,
          nowIso,
          orderIds[i],
          targetOwnerId,
          blockId
        );
      } else if (blockId !== null) {
        execute(
          'UPDATE tasks SET position = ?, block_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          i,
          blockId,
          nowIso,
          orderIds[i],
          targetOwnerId
        );
      } else {
        execute(
          'UPDATE tasks SET position = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          i,
          nowIso,
          orderIds[i],
          targetOwnerId
        );
      }
    }

    db.exec('COMMIT');
    if (blockId !== null) {
      let movedTitle = null;
      if (movedTaskId) {
        const mt = queryOne('SELECT title FROM tasks WHERE id = ?', movedTaskId);
        if (mt) movedTitle = mt.title;
      }
      logBlockHistory({
        blockId,
        userId,
        action: 'task_reordered',
        targetId: movedTaskId,
        targetTitle: movedTitle,
        coalesceSec: 30
      });
    }
    return res.json({ success: true, count: orderIds.length });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    console.error('Reorder tasks error:', err);
    return res.status(500).json({ success: false, error: 'Görev sırası güncellenemedi.' });
  }
});

// POST /api/tasks (Create task)
router.post('/', (req, res) => {
  try {
    const userId = req.user.id;
    const { title, description, category, priority, due_date, is_starred, block_id, is_completed, completed_at, created_at, font_size, is_bold, is_italic, parent_id, tags, notes, position } = req.body;

    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ success: false, error: 'Görev başlığı boş bırakılamaz.' });
    }

    // Görev bir sayfa çerçevesine (görev listesi bloğuna) bağlanabilir
    let blockRef = null;
    let targetOwnerId = userId;
    if (block_id !== undefined && block_id !== null && block_id !== '') {
      const access = getBlockAccess(block_id, userId);
      if (!access) {
        return res.status(400).json({ success: false, error: 'Görevin ekleneceği çerçeve bulunamadı.' });
      }
      if (!access.canFullTasks) {
        return res.status(403).json({ success: false, error: req.t('Bu çerçeveye görev ekleme yetkiniz yok (Tam Kontrol gerekir).', 'Full Control permission is required to add tasks to this frame.') });
      }
      blockRef = access.block.id;
      targetOwnerId = access.ownerUserId;
    }

    // Alt görev desteği: parent_id verildiyse geçerli bir üst görev olmalı
    // (tek seviye: üst görev bir alt görev olamaz)
    let parentRef = null;
    if (parent_id !== undefined && parent_id !== null && parent_id !== '') {
      let parentTask = null;
      if (blockRef !== null) {
        parentTask = queryOne('SELECT * FROM tasks WHERE id = ? AND user_id = ?', parent_id, targetOwnerId);
        if (!parentTask) {
          return res.status(400).json({ success: false, error: 'Alt görev bağlanacak üst görev bulunamadı.' });
        }
      } else {
        const parentAccess = getTaskAccess(parent_id, userId);
        if (!parentAccess) {
          return res.status(400).json({ success: false, error: 'Alt görev bağlanacak üst görev bulunamadı.' });
        }
        if (!parentAccess.canFullTasks) {
          return res.status(403).json({ success: false, error: req.t('Bu göreve alt görev ekleme yetkiniz yok (Tam Kontrol gerekir).', 'Full Control permission is required to add subtasks here.') });
        }
        parentTask = parentAccess.task;
        targetOwnerId = parentAccess.ownerUserId;
      }
      if (parentTask.parent_id) {
        return res.status(400).json({ success: false, error: 'Alt görevlerin altına görev eklenemez (tek seviye).' });
      }
      parentRef = parentTask.id;
      // parent bir çerçeve görevi ise, alt görevler ona aynı çerçeveye gitmeli
      if (parentTask.block_id) {
        if (blockRef && blockRef !== parentTask.block_id) {
          return res.status(400).json({ success: false, error: 'Alt görev, üst görevi ile aynı çerçeveye eklenebilir.' });
        }
        blockRef = parentTask.block_id;
      }
    }

    const cleanTitle = title.trim();
    const cleanDesc = description ? description.trim() : null;
    const cat = category && category.trim() ? category.trim() : 'Genel';
    const prio = ['low', 'medium', 'high', 'urgent'].includes(priority) ? priority : 'medium';
    const dueDate = due_date ? new Date(due_date).toISOString() : null;
    const starred = is_starred ? 1 : 0;
    const now = new Date().toISOString();

    // Geri alma (undo) destekli kayıt: orijinal zaman damgaları opsiyonel iletilebilir
    const createdAtVal = Date.parse(created_at) ? new Date(created_at).toISOString() : now;
    let completedVal = 0;
    let completedAtVal = null;
    if (is_completed) {
      completedVal = 1;
      completedAtVal = Date.parse(completed_at) ? new Date(completed_at).toISOString() : now;
    }
    let fontSizeVal = font_size === undefined || font_size === null ? null : Math.round(Number(font_size));
    if (!Number.isFinite(fontSizeVal) || fontSizeVal < 12 || fontSizeVal > 22) fontSizeVal = null;

    let posVal;
    if (position !== undefined && position !== null && Number.isFinite(Number(position))) {
      posVal = Math.round(Number(position));
    } else if (parentRef !== null) {
      // Alt görevler üst görevlerinin altına sırayla eklenir
      const posRow = queryOne(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM tasks WHERE parent_id = ? AND user_id = ?',
        parentRef,
        targetOwnerId
      );
      posVal = posRow ? Number(posRow.next) : 0;
    } else if (blockRef !== null) {
      // Yeni görev/not eklenince listenin EN ÜSTÜNE gelir
      const posRow = queryOne(
        'SELECT COALESCE(MIN(position), 1) - 1 AS next FROM tasks WHERE block_id = ? AND user_id = ?',
        blockRef,
        targetOwnerId
      );
      posVal = posRow ? Number(posRow.next) : 0;
    } else {
      const posRow = queryOne(
        'SELECT COALESCE(MIN(position), 1) - 1 AS next FROM tasks WHERE block_id IS NULL AND user_id = ?',
        targetOwnerId
      );
      posVal = posRow ? Number(posRow.next) : 0;
    }

    const result = execute(
      `INSERT INTO tasks
         (user_id, title, description, category, priority, due_date, is_starred, block_id, is_completed, completed_at, created_at, updated_at, font_size, is_bold, is_italic, parent_id, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      targetOwnerId,
      cleanTitle,
      cleanDesc,
      cat,
      prio,
      dueDate,
      starred,
      blockRef,
      completedVal,
      completedAtVal,
      createdAtVal,
      now,
      fontSizeVal,
      is_bold ? 1 : 0,
      is_italic ? 1 : 0,
      parentRef,
      posVal
    );

    const newTaskId = result.lastInsertRowid;
    if (tags !== undefined) {
      syncTaskTags(targetOwnerId, newTaskId, tags);
    }
    if (Array.isArray(notes) && notes.length > 0) {
      insertRestoredTaskNotes(userId, newTaskId, notes, now);
    }

    const createdTask = attachNotesToTask(attachTagsToTask(queryOne('SELECT * FROM tasks WHERE id = ?', newTaskId)));
    if (blockRef !== null) {
      logBlockHistory({
        blockId: blockRef,
        userId,
        action: parentRef ? 'subtask_created' : 'task_created',
        targetId: Number(newTaskId),
        targetTitle: cleanTitle,
        newValue: (createdTask.tags && createdTask.tags.length) ? createdTask.tags.map(t => '#' + t.name).join(', ') : null
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Görev başarıyla oluşturuldu.',
      task: createdTask
    });
  } catch (err) {
    console.error('Create task error:', err);
    return res.status(500).json({ success: false, error: 'Görev eklenemedi.' });
  }
});

// PATCH /api/tasks/:id/toggle (Tik at / Geri al - Bitirilme zamanını kaydeder!)
router.patch('/:id/toggle', (req, res) => {
  try {
    const userId = req.user.id;
    const taskId = req.params.id;

    const access = getTaskAccess(taskId, userId);
    if (!access) {
      return res.status(404).json({ success: false, error: 'Görev bulunamadı.' });
    }
    if (!access.canEdit) {
      return res.status(403).json({ success: false, error: req.t('Bu görevi düzenleme yetkiniz yok.', 'You do not have permission to edit this task.') });
    }
    const task = access.task;

    const newCompleted = task.is_completed === 1 ? 0 : 1;
    const nowIso = new Date().toISOString();
    const completedAt = newCompleted === 1 ? nowIso : null;

    execute(
      `UPDATE tasks
       SET is_completed = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      newCompleted,
      completedAt,
      nowIso,
      taskId,
      access.ownerUserId
    );

    const updatedTask = attachTagsToTask(queryOne('SELECT * FROM tasks WHERE id = ?', taskId));
    if (task.block_id) {
      logBlockHistory({
        blockId: task.block_id,
        userId,
        action: newCompleted === 1 ? 'task_completed' : 'task_reopened',
        targetId: task.id,
        targetTitle: task.title
      });
    }

    return res.json({
      success: true,
      message: newCompleted === 1 ? 'Görev tamamlandı olarak işaretlendi! ✔' : 'Görev tekrar aktife alındı.',
      task: updatedTask
    });
  } catch (err) {
    console.error('Toggle task error:', err);
    return res.status(500).json({ success: false, error: 'Görev durumu güncellenemedi.' });
  }
});

// PATCH /api/tasks/:id/star
router.patch('/:id/star', (req, res) => {
  try {
    const userId = req.user.id;
    const taskId = req.params.id;

    const access = getTaskAccess(taskId, userId);
    if (!access) {
      return res.status(404).json({ success: false, error: 'Görev bulunamadı.' });
    }
    if (!access.canEdit) {
      return res.status(403).json({ success: false, error: req.t('Bu görevi düzenleme yetkiniz yok.', 'You do not have permission to edit this task.') });
    }
    const task = access.task;

    const newStarred = task.is_starred === 1 ? 0 : 1;
    const nowIso = new Date().toISOString();

    execute(
      'UPDATE tasks SET is_starred = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      newStarred,
      nowIso,
      taskId,
      access.ownerUserId
    );

    const updatedTask = attachTagsToTask(queryOne('SELECT * FROM tasks WHERE id = ?', taskId));
    if (task.block_id) {
      logBlockHistory({
        blockId: task.block_id,
        userId,
        action: newStarred === 1 ? 'task_starred' : 'task_unstarred',
        targetId: task.id,
        targetTitle: task.title
      });
    }
    return res.json({ success: true, task: updatedTask });
  } catch (err) {
    console.error('Star task error:', err);
    return res.status(500).json({ success: false, error: 'Yıldız durumu güncellenemedi.' });
  }
});

// PUT /api/tasks/:id (Edit task) — title opsiyonel: verilmemişse mevcut başlık korunur
router.put('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const taskId = req.params.id;
    const { title, description, category, priority, due_date, is_starred, font_size, is_bold, is_italic, parent_id, tags } = req.body;

    const access = getTaskAccess(taskId, userId);
    if (!access) {
      return res.status(404).json({ success: false, error: 'Görev bulunamadı.' });
    }
    if (!access.canEdit) {
      return res.status(403).json({ success: false, error: req.t('Bu görevi düzenleme yetkiniz yok.', 'You do not have permission to edit this task.') });
    }
    const task = access.task;

    // title gelmediyse (yalnızca biçim/content güncellemesi) mevcut değer korunur
    let cleanTitle = task.title;
    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ success: false, error: 'Başlık boş olamaz.' });
      }
      cleanTitle = title.trim();
    }
    const cleanDesc = description !== undefined ? (description ? description.trim() : null) : task.description;
    const cat = category !== undefined ? (category ? category.trim() : 'Genel') : task.category;
    const prio = ['low', 'medium', 'high', 'urgent'].includes(priority) ? priority : task.priority;
    const dueDate = due_date !== undefined ? (due_date ? new Date(due_date).toISOString() : null) : task.due_date;
    const starred = is_starred !== undefined ? (is_starred ? 1 : 0) : task.is_starred;

    // Metin biçimi: font boyutu 12–22 px aralığına sabitlenir, null = varsayılan
    let fontSize = task.font_size;
    if (font_size !== undefined) {
      fontSize = font_size === null ? null : Math.max(12, Math.min(22, Math.round(Number(font_size))));
      if (!Number.isFinite(fontSize)) fontSize = null;
    }
    const boldVal = is_bold !== undefined ? (is_bold ? 1 : 0) : task.is_bold;
    const italicVal = is_italic !== undefined ? (is_italic ? 1 : 0) : task.is_italic;
    const nowIso = new Date().toISOString();

    // Alt görev bağlantısı: parent_id === null gönderilirse üst seviyeye yükselir.
    // Belirtilmediyse mevcut bağlantı korunur (kısmi güncelleme).
    let parentVal = task.parent_id ? task.parent_id : null;
    if (parent_id !== undefined) {
      if (parent_id === null) {
        parentVal = null;
      } else {
        const parentTask = queryOne('SELECT * FROM tasks WHERE id = ? AND user_id = ?', parent_id, access.ownerUserId);
        if (!parentTask) {
          return res.status(400).json({ success: false, error: 'Bağlanacak üst görev bulunamadı.' });
        }
        if (parentTask.parent_id) {
          return res.status(400).json({ success: false, error: 'Alt görevlerin altına görev eklenemez (tek seviye).' });
        }
        if (String(task.block_id || '') !== String(parentTask.block_id || '')) {
          return res.status(400).json({ success: false, error: 'Alt görev, üst görevi ile aynı çerçevede olmalı.' });
        }
        if (String(taskId) === String(parentTask.id)) {
          return res.status(400).json({ success: false, error: 'Görev kendisinin altına eklenemez.' });
        }
        parentVal = parentTask.id;
      }
    }

    execute(
      `UPDATE tasks
       SET title = ?, description = ?, category = ?, priority = ?, due_date = ?, is_starred = ?,
           font_size = ?, is_bold = ?, is_italic = ?, parent_id = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      cleanTitle,
      cleanDesc,
      cat,
      prio,
      dueDate,
      starred,
      fontSize,
      boldVal ? 1 : 0,
      italicVal ? 1 : 0,
      parentVal,
      nowIso,
      taskId,
      access.ownerUserId
    );

    let prevTagNames = '';
    if (task.block_id && tags !== undefined) {
      const prevTaskWithTags = attachTagsToTask({ ...task });
      prevTagNames = (prevTaskWithTags.tags || []).map(t => '#' + t.name).sort().join(', ');
    }

    if (tags !== undefined) {
      syncTaskTags(access.ownerUserId, taskId, tags);
    }

    const updatedTask = attachTagsToTask(queryOne('SELECT * FROM tasks WHERE id = ?', taskId));
    if (task.block_id) {
      if (cleanTitle !== task.title) {
        logBlockHistory({
          blockId: task.block_id,
          userId,
          action: 'task_edited',
          targetId: task.id,
          targetTitle: cleanTitle,
          oldValue: task.title,
          newValue: cleanTitle,
          coalesceSec: 60
        });
      }
      if (tags !== undefined) {
        const nextTagNames = (updatedTask.tags || []).map(t => '#' + t.name).sort().join(', ');
        if (prevTagNames !== nextTagNames) {
          logBlockHistory({
            blockId: task.block_id,
            userId,
            action: 'task_tags_changed',
            targetId: task.id,
            targetTitle: cleanTitle,
            oldValue: prevTagNames,
            newValue: nextTagNames
          });
        }
      }
      const fmtChanged = fontSize !== task.font_size || (boldVal ? 1 : 0) !== (task.is_bold ? 1 : 0) || (italicVal ? 1 : 0) !== (task.is_italic ? 1 : 0);
      if (fmtChanged && cleanTitle === task.title && tags === undefined) {
        logBlockHistory({
          blockId: task.block_id,
          userId,
          action: 'task_format_changed',
          targetId: task.id,
          targetTitle: cleanTitle,
          oldValue: describeTextFormat(task.font_size, task.is_bold, task.is_italic),
          newValue: describeTextFormat(fontSize, boldVal, italicVal)
        });
      }
    }
    return res.json({ success: true, message: 'Görev güncellendi.', task: updatedTask });
  } catch (err) {
    console.error('Update task error:', err);
    return res.status(500).json({ success: false, error: 'Görev güncellenemedi.' });
  }
});

// GET /api/tasks/:id/notes — Bir görevin tüm takip notlarını en yeniden eskiye listeler
router.get('/:id/notes', (req, res) => {
  try {
    const userId = req.user.id;
    const access = getTaskAccess(req.params.id, userId);
    if (!access || !access.canRead) {
      return res.status(404).json({ success: false, error: req.t('Görev bulunamadı.', 'Task not found.') });
    }
    const notes = queryAll(
      `SELECT tn.id, tn.task_id, tn.user_id, tn.content, tn.created_at, tn.updated_at,
              u.username AS author_username, u.display_name AS author_display_name
       FROM task_notes tn
       LEFT JOIN users u ON u.id = tn.user_id
       WHERE tn.task_id = ?
       ORDER BY tn.created_at DESC, tn.id DESC`,
      access.task.id
    );
    return res.json({ success: true, notes });
  } catch (err) {
    console.error('Get task notes error:', err);
    return res.status(500).json({ success: false, error: req.t('Görev notları yüklenemedi.', 'Could not load task notes.') });
  }
});

// POST /api/tasks/:id/notes — Göreve yeni not ekler (en üstte görünür)
router.post('/:id/notes', (req, res) => {
  try {
    const userId = req.user.id;
    const access = getTaskAccess(req.params.id, userId);
    if (!access) {
      return res.status(404).json({ success: false, error: req.t('Görev bulunamadı.', 'Task not found.') });
    }
    if (!access.canComment) {
      return res.status(403).json({ success: false, error: req.t('Bu göreve not ekleme yetkiniz yok.', 'You do not have permission to add notes to this task.') });
    }
    const content = req.body && typeof req.body.content === 'string' ? req.body.content.trim() : '';
    if (!content) {
      return res.status(400).json({ success: false, error: req.t('Not içeriği boş olamaz.', 'Note content cannot be empty.') });
    }
    const nowIso = new Date().toISOString();
    const result = execute(
      `INSERT INTO task_notes (task_id, user_id, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      access.task.id,
      userId,
      content.slice(0, 4000),
      nowIso,
      nowIso
    );
    const note = queryOne(
      `SELECT tn.id, tn.task_id, tn.user_id, tn.content, tn.created_at, tn.updated_at,
              u.username AS author_username, u.display_name AS author_display_name
       FROM task_notes tn
       LEFT JOIN users u ON u.id = tn.user_id
       WHERE tn.id = ?`,
      result.lastInsertRowid
    );
    const notes = queryAll(
      `SELECT tn.id, tn.task_id, tn.user_id, tn.content, tn.created_at, tn.updated_at,
              u.username AS author_username, u.display_name AS author_display_name
       FROM task_notes tn
       LEFT JOIN users u ON u.id = tn.user_id
       WHERE tn.task_id = ?
       ORDER BY tn.created_at DESC, tn.id DESC`,
      access.task.id
    );
    if (access.task.block_id) {
      logBlockHistory({
        blockId: access.task.block_id,
        userId,
        action: 'task_note_added',
        targetId: access.task.id,
        targetTitle: access.task.title,
        newValue: content.slice(0, 600)
      });
    }
    return res.status(201).json({ success: true, note, notes });
  } catch (err) {
    console.error('Create task note error:', err);
    return res.status(500).json({ success: false, error: req.t('Not eklenemedi.', 'Could not add note.') });
  }
});

// PUT /api/tasks/:id/notes/:noteId — Görev notunu düzenler
router.put('/:id/notes/:noteId', (req, res) => {
  try {
    const userId = req.user.id;
    const access = getTaskAccess(req.params.id, userId);
    if (!access) {
      return res.status(404).json({ success: false, error: req.t('Görev bulunamadı.', 'Task not found.') });
    }
    const existing = queryOne(
      'SELECT id, task_id, user_id, content FROM task_notes WHERE id = ? AND task_id = ?',
      req.params.noteId,
      access.task.id
    );
    if (!existing) {
      return res.status(404).json({ success: false, error: req.t('Not bulunamadı.', 'Note not found.') });
    }
    const isAuthor = Number(existing.user_id) === Number(userId);
    if (!access.canComment) {
      return res.status(403).json({ success: false, error: req.t('Bu notu düzenleme yetkiniz yok.', 'You do not have permission to edit this note.') });
    }
    if (!isAuthor) {
      return res.status(403).json({ success: false, error: req.t('Yalnızca kendi yazdığınız notları düzenleyebilirsiniz.', 'You can only edit notes that you wrote.') });
    }
    const content = req.body && typeof req.body.content === 'string' ? req.body.content.trim() : '';
    if (!content) {
      return res.status(400).json({ success: false, error: req.t('Not içeriği boş olamaz.', 'Note content cannot be empty.') });
    }
    const nowIso = new Date().toISOString();
    execute(
      'UPDATE task_notes SET content = ?, updated_at = ? WHERE id = ? AND task_id = ?',
      content.slice(0, 4000),
      nowIso,
      existing.id,
      access.task.id
    );
    const note = queryOne(
      `SELECT tn.id, tn.task_id, tn.user_id, tn.content, tn.created_at, tn.updated_at,
              u.username AS author_username, u.display_name AS author_display_name
       FROM task_notes tn
       LEFT JOIN users u ON u.id = tn.user_id
       WHERE tn.id = ?`,
      existing.id
    );
    if (access.task.block_id && existing.content !== content.slice(0, 4000)) {
      logBlockHistory({
        blockId: access.task.block_id,
        userId,
        action: 'task_note_edited',
        targetId: access.task.id,
        targetTitle: access.task.title,
        oldValue: existing.content,
        newValue: content.slice(0, 600)
      });
    }
    return res.json({ success: true, note });
  } catch (err) {
    console.error('Update task note error:', err);
    return res.status(500).json({ success: false, error: req.t('Not güncellenemedi.', 'Could not update note.') });
  }
});

// DELETE /api/tasks/:id/notes/:noteId — Görev notunu siler
router.delete('/:id/notes/:noteId', (req, res) => {
  try {
    const userId = req.user.id;
    const access = getTaskAccess(req.params.id, userId);
    if (!access) {
      return res.status(404).json({ success: false, error: req.t('Görev bulunamadı.', 'Task not found.') });
    }
    if (!access.canComment) {
      return res.status(403).json({ success: false, error: req.t('Not silme yetkiniz yok.', 'You do not have permission to delete notes.') });
    }
    const existing = queryOne(
      'SELECT id, user_id, content FROM task_notes WHERE id = ? AND task_id = ?',
      req.params.noteId,
      access.task.id
    );
    if (!existing) {
      return res.status(404).json({ success: false, error: req.t('Not bulunamadı.', 'Note not found.') });
    }
    if (Number(existing.user_id) !== Number(userId)) {
      return res.status(403).json({ success: false, error: req.t('Yalnızca kendi yazdığınız notları silebilirsiniz.', 'You can only delete notes that you wrote.') });
    }
    execute('DELETE FROM task_notes WHERE id = ? AND task_id = ?', existing.id, access.task.id);
    if (access.task.block_id) {
      logBlockHistory({
        blockId: access.task.block_id,
        userId,
        action: 'task_note_deleted',
        targetId: access.task.id,
        targetTitle: access.task.title,
        oldValue: existing.content
      });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete task note error:', err);
    return res.status(500).json({ success: false, error: req.t('Not silinemedi.', 'Could not delete note.') });
  }
});

// DELETE /api/tasks/:id
router.delete('/:id', (req, res) => {
  try {
    const userId = req.user.id;
    const taskId = req.params.id;

    const access = getTaskAccess(taskId, userId);
    if (!access) {
      return res.status(404).json({ success: false, error: 'Görev bulunamadı.' });
    }
    if (!access.canFullTasks) {
      return res.status(403).json({ success: false, error: req.t('Bu görevi silme yetkiniz yok (Tam Kontrol gerekir).', 'Full Control permission is required to delete tasks.') });
    }

    // Alt görevler üst görevle birlikte silinir (RESTORE undo'nun üstü payload'ı taşır)
    if (access.task.block_id) {
      logBlockHistory({
        blockId: access.task.block_id,
        userId,
        action: 'task_deleted',
        targetId: access.task.id,
        targetTitle: access.task.title,
        oldValue: access.task.title
      });
    }
    execute('DELETE FROM tasks WHERE id = ? AND user_id = ?', taskId, access.ownerUserId);
    execute('DELETE FROM tasks WHERE parent_id = ? AND user_id = ?', taskId, access.ownerUserId);
    return res.json({ success: true, message: 'Görev silindi.' });
  } catch (err) {
    console.error('Delete task error:', err);
    return res.status(500).json({ success: false, error: 'Görev silinemedi.' });
  }
});

// GET /api/tasks/export (Download all user data as JSON)
router.get('/export', (req, res) => {
  try {
    const userId = req.user.id;
    const tasks = queryAll('SELECT * FROM tasks WHERE user_id = ? ORDER BY created_at DESC', userId);
    attachTagsToTasks(tasks);
    attachNotesToTasks(tasks);
    const tags = queryAll('SELECT id, name, color, position FROM tags WHERE user_id = ? ORDER BY position ASC, name COLLATE NOCASE ASC', userId);
    const categories = queryAll('SELECT name, color FROM categories WHERE user_id = ?', userId);
    const pages = queryAll('SELECT * FROM pages WHERE user_id = ? ORDER BY position ASC', userId);
    const blocks = queryAll('SELECT * FROM blocks WHERE user_id = ? ORDER BY page_id ASC, position ASC', userId);

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=selfnote_backup_${new Date().toISOString().slice(0, 10)}.json`);
    return res.json({
      exportedAt: new Date().toISOString(),
      user: req.user.username,
      categories,
      tags,
      tasks,
      pages,
      blocks
    });
  } catch (err) {
    console.error('Export error:', err);
    return res.status(500).json({ success: false, error: 'Yedekleme dosyası oluşturulamadı.' });
  }
});

// POST /api/tasks/import — JSON yedek dosyasını içe aktar (mode: 'merge' | 'replace')
router.post('/import', (req, res) => {
  const userId = req.user.id;
  const payload = req.body && req.body.data ? req.body.data : req.body;
  const mode = req.body && req.body.mode === 'replace' ? 'replace' : 'merge';

  if (!payload || typeof payload !== 'object') {
    return res.status(400).json({ success: false, error: 'Geçersiz yedek dosyası formatı.' });
  }

  const hasAnyValidArray = ['pages', 'blocks', 'tasks', 'categories', 'tags'].some(k => Array.isArray(payload[k]));
  if (!hasAnyValidArray) {
    return res.status(400).json({ success: false, error: 'Bu dosya geçerli bir SelfNote yedeği değil.' });
  }

  const safeIso = (value, fallback = null) => {
    if (!value) return fallback;
    const s = String(value).trim();
    if (!s) return fallback;
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)
      ? `${s.replace(' ', 'T')}Z`
      : s;
    const t = Date.parse(normalized);
    return Number.isFinite(t) ? new Date(t).toISOString() : fallback;
  };
  const normalizeHex = (color) => {
    if (typeof color !== 'string') return null;
    const c = color.trim();
    return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : null;
  };
  const clampInt = (value, min, max, fallback = null) => {
    if (value === undefined || value === null || value === '') return fallback;
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  const nowIso = new Date().toISOString();
  const inCategories = Array.isArray(payload.categories) ? payload.categories : [];
  const inTags = Array.isArray(payload.tags) ? payload.tags : [];
  const inPages = Array.isArray(payload.pages) ? payload.pages : [];
  const inBlocks = Array.isArray(payload.blocks) ? payload.blocks : [];
  const inTasks = Array.isArray(payload.tasks) ? payload.tasks : [];

  try {
    db.exec('BEGIN');

    if (mode === 'replace') {
      execute('DELETE FROM task_notes WHERE user_id = ?', userId);
      execute('DELETE FROM tasks WHERE user_id = ?', userId);
      execute('DELETE FROM blocks WHERE user_id = ?', userId);
      execute('DELETE FROM pages WHERE user_id = ?', userId);
      execute('DELETE FROM tags WHERE user_id = ?', userId);
      execute('DELETE FROM categories WHERE user_id = ?', userId);
    }

    // 1) Kategoriler
    let importedCategories = 0;
    for (const c of inCategories) {
      if (!c || typeof c.name !== 'string' || !c.name.trim()) continue;
      const cleanName = c.name.trim().slice(0, 60);
      const exists = queryOne(
        'SELECT id FROM categories WHERE user_id = ? AND LOWER(name) = LOWER(?)',
        userId,
        cleanName
      );
      if (!exists) {
        execute(
          'INSERT INTO categories (user_id, name, color) VALUES (?, ?, ?)',
          userId,
          cleanName,
          normalizeHex(c.color) || '#3b82f6'
        );
        importedCategories++;
      }
    }

    // 2) Etiketler (renk ve sıralarını koruyarak önceden oluştur)
    let importedTags = 0;
    const sortedInTags = [...inTags].sort((a, b) => (Number(a && a.position) || 0) - (Number(b && b.position) || 0));
    for (let i = 0; i < sortedInTags.length; i++) {
      const tg = sortedInTags[i];
      const name = typeof tg === 'string' ? tg : (tg && tg.name);
      if (!name || typeof name !== 'string' || !name.trim()) continue;
      const before = queryOne(
        'SELECT id FROM tags WHERE user_id = ? AND LOWER(name) = LOWER(?)',
        userId,
        name.trim().replace(/^#+/, '')
      );
      const created = ensureTag(userId, name, tg && tg.color);
      if (created && !before) {
        importedTags++;
        if (mode === 'replace' && tg && Number.isFinite(Number(tg.position))) {
          execute('UPDATE tags SET position = ? WHERE id = ? AND user_id = ?', Math.round(Number(tg.position)), created.id, userId);
        }
      }
    }

    // 3) Sayfalar
    const pageIdMap = new Map();
    const posRow = queryOne('SELECT COALESCE(MAX(position), 0) AS maxPos FROM pages WHERE user_id = ?', userId);
    let nextPagePos = (posRow ? Number(posRow.maxPos) : 0) + 1;
    let firstImportedPageId = null;

    const sortedPages = [...inPages].sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
    for (const p of sortedPages) {
      if (!p || typeof p !== 'object') continue;
      const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 120) : 'İçe Aktarılan Sayfa';
      const resPage = execute(
        'INSERT INTO pages (user_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        userId,
        title,
        nextPagePos++,
        safeIso(p.created_at, nowIso),
        nowIso
      );
      const newPageId = resPage.lastInsertRowid;
      if (!firstImportedPageId) firstImportedPageId = newPageId;
      if (p.id !== undefined && p.id !== null) {
        pageIdMap.set(String(p.id), newPageId);
      }
    }

    // Yardımcı: yetim bloklar veya eski sürüm serbest görevler için yedek sayfa/çerçeve oluştur
    let fallbackPageId = null;
    const ensureFallbackPage = (title = 'İçe Aktarılan Görevler') => {
      if (fallbackPageId) return fallbackPageId;
      const r = execute(
        'INSERT INTO pages (user_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        userId,
        title,
        nextPagePos++,
        nowIso,
        nowIso
      );
      fallbackPageId = r.lastInsertRowid;
      if (!firstImportedPageId) firstImportedPageId = fallbackPageId;
      return fallbackPageId;
    };

    // 4) Çerçeveler (Blocks)
    const blockIdMap = new Map();
    let importedBlocks = 0;
    const sortedBlocks = [...inBlocks].sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
    for (const b of sortedBlocks) {
      if (!b || typeof b !== 'object') continue;
      const targetPageId = (b.page_id !== undefined && b.page_id !== null && pageIdMap.has(String(b.page_id)))
        ? pageIdMap.get(String(b.page_id))
        : ensureFallbackPage('İçe Aktarılan Sayfa');

      const type = ['note', 'list'].includes(b.type) ? b.type : 'note';
      const bPosRow = queryOne('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM blocks WHERE page_id = ?', targetPageId);
      const posX = b.pos_x !== undefined && b.pos_x !== null && Number.isFinite(Number(b.pos_x)) ? Number(b.pos_x) : null;
      const posY = b.pos_y !== undefined && b.pos_y !== null && Number.isFinite(Number(b.pos_y)) ? Number(b.pos_y) : null;

      const blockCompleted = b.is_completed ? 1 : 0;
      const blockCompletedAt = blockCompleted ? safeIso(b.completed_at, nowIso) : null;

      const resBlock = execute(
        `INSERT INTO blocks
           (user_id, page_id, type, title, content, position, color, pos_x, pos_y, font_size, is_bold, is_italic, width, height, columns, is_completed, completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        userId,
        targetPageId,
        type,
        b.title ? String(b.title) : '',
        b.content ? String(b.content) : '',
        bPosRow.next,
        normalizeHex(b.color),
        posX,
        posY,
        clampInt(b.font_size, 12, 22, null),
        b.is_bold ? 1 : 0,
        b.is_italic ? 1 : 0,
        clampInt(b.width, 240, 2400, null),
        clampInt(b.height, 110, 3000, null),
        clampInt(b.columns !== undefined && b.columns !== null ? b.columns : 1, 1, 3, 1),
        blockCompleted,
        blockCompletedAt,
        safeIso(b.created_at, nowIso),
        safeIso(b.updated_at, nowIso)
      );

      importedBlocks++;
      if (b.id !== undefined && b.id !== null) {
        blockIdMap.set(String(b.id), resBlock.lastInsertRowid);
      }
    }

    // Eski sürüm (block_id olmayan) görevler için tek bir liste çerçevesi hazırla
    let fallbackListBlockId = null;
    const ensureFallbackListBlock = () => {
      if (fallbackListBlockId) return fallbackListBlockId;
      const pId = ensureFallbackPage('İçe Aktarılan Görevler');
      const r = execute(
        `INSERT INTO blocks (user_id, page_id, type, title, content, position, created_at, updated_at)
         VALUES (?, ?, 'list', 'İçe Aktarılan Görevler', '', 1, ?, ?)`,
        userId,
        pId,
        nowIso,
        nowIso
      );
      fallbackListBlockId = r.lastInsertRowid;
      importedBlocks++;
      return fallbackListBlockId;
    };

    // 5) Görevler — 2 geçişli ekleme (önce üst görevler, sonra alt görevler)
    const taskIdMap = new Map();
    let importedTasks = 0;
    let importedNotes = 0;

    const insertTaskFromBackup = (t, remappedParentId) => {
      if (!t || typeof t.title !== 'string' || !t.title.trim()) return null;
      const isLegacyBackupWithoutPages = inPages.length === 0 && inBlocks.length === 0;
      let targetBlockId = null;
      if (t.block_id !== undefined && t.block_id !== null && blockIdMap.has(String(t.block_id))) {
        targetBlockId = blockIdMap.get(String(t.block_id));
      } else if (isLegacyBackupWithoutPages) {
        targetBlockId = ensureFallbackListBlock();
      }

      const prio = ['low', 'medium', 'high', 'urgent'].includes(t.priority) ? t.priority : 'medium';
      const cat = typeof t.category === 'string' && t.category.trim() ? t.category.trim() : 'Genel';
      const isCompleted = t.is_completed ? 1 : 0;

      const posVal = t.position !== undefined && t.position !== null && Number.isFinite(Number(t.position))
        ? Math.round(Number(t.position))
        : importedTasks;

      const resTask = execute(
        `INSERT INTO tasks
           (user_id, title, description, category, priority, due_date, is_completed, completed_at, is_starred, block_id, created_at, updated_at, font_size, is_bold, is_italic, parent_id, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        userId,
        t.title.trim(),
        t.description ? String(t.description) : null,
        cat,
        prio,
        safeIso(t.due_date, null),
        isCompleted,
        isCompleted ? safeIso(t.completed_at, nowIso) : null,
        t.is_starred ? 1 : 0,
        targetBlockId,
        safeIso(t.created_at, nowIso),
        safeIso(t.updated_at, nowIso),
        clampInt(t.font_size, 12, 22, null),
        t.is_bold ? 1 : 0,
        t.is_italic ? 1 : 0,
        remappedParentId || null,
        posVal
      );

      const newTaskId = resTask.lastInsertRowid;
      importedTasks++;

      if (t.id !== undefined && t.id !== null) {
        taskIdMap.set(String(t.id), { newId: newTaskId, blockId: targetBlockId });
      }

      if (Array.isArray(t.tags) && t.tags.length > 0) {
        // Etiket objeleri renk içeriyorsa renklerini de koruyarak oluştur
        for (const tg of t.tags) {
          if (tg && typeof tg === 'object' && tg.name) {
            ensureTag(userId, tg.name, tg.color);
          }
        }
        syncTaskTags(userId, newTaskId, t.tags);
      }

      if (Array.isArray(t.notes) && t.notes.length > 0) {
        importedNotes += insertRestoredTaskNotes(userId, newTaskId, t.notes, nowIso);
      }

      return newTaskId;
    };

    const sortedTasks = [...inTasks].sort((a, b) => {
      const ta = Date.parse(a && a.created_at) || 0;
      const tb = Date.parse(b && b.created_at) || 0;
      return ta - tb;
    });

    for (const t of sortedTasks.filter(x => !x || !x.parent_id)) {
      insertTaskFromBackup(t, null);
    }
    for (const t of sortedTasks.filter(x => x && x.parent_id)) {
      const parentMapped = taskIdMap.get(String(t.parent_id));
      const targetBlockId = (t.block_id !== undefined && t.block_id !== null && blockIdMap.has(String(t.block_id)))
        ? blockIdMap.get(String(t.block_id))
        : null;
      const validParentId = (parentMapped && (!targetBlockId || parentMapped.blockId === targetBlockId))
        ? parentMapped.newId
        : null;
      insertTaskFromBackup(t, validParentId);
    }

    db.exec('COMMIT');

    const totalPagesImported = pageIdMap.size + (fallbackPageId ? 1 : 0);
    return res.status(200).json({
      success: true,
      mode,
      firstPageId: firstImportedPageId,
      imported: {
        pages: totalPagesImported,
        blocks: importedBlocks,
        tasks: importedTasks,
        notes: importedNotes,
        tags: importedTags,
        categories: importedCategories
      },
      message: req.t(
        `Yedek içe aktarıldı (${totalPagesImported} sayfa, ${importedBlocks} çerçeve, ${importedTasks} görev${importedNotes ? `, ${importedNotes} takip notu` : ''}).`,
        `Backup imported (${totalPagesImported} pages, ${importedBlocks} frames, ${importedTasks} tasks${importedNotes ? `, ${importedNotes} notes` : ''}).`
      )
    });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    console.error('Import error:', err);
    return res.status(500).json({ success: false, error: 'Yedek içe aktarılamadı: ' + err.message });
  }
});

// --- Categories Endpoints ---
router.get('/categories/list', (req, res) => {
  try {
    const userId = req.user.id;
    const categories = queryAll('SELECT * FROM categories WHERE user_id = ? ORDER BY name ASC', userId);
    return res.json({ success: true, categories });
  } catch (err) {
    console.error('Categories error:', err);
    return res.status(500).json({ success: false, error: 'Kategoriler yüklenemedi.' });
  }
});

router.post('/categories/add', (req, res) => {
  try {
    const userId = req.user.id;
    const { name, color } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, error: 'Kategori adı girilmelidir.' });
    }

    const cleanName = name.trim();
    const cleanColor = color || '#3b82f6';

    const existing = queryOne('SELECT id FROM categories WHERE user_id = ? AND LOWER(name) = ?', userId, cleanName.toLowerCase());
    if (existing) {
      return res.status(400).json({ success: false, error: 'Bu kategori zaten mevcut.' });
    }

    const resDb = execute('INSERT INTO categories (user_id, name, color) VALUES (?, ?, ?)', userId, cleanName, cleanColor);
    const newCategory = queryOne('SELECT * FROM categories WHERE id = ?', resDb.lastInsertRowid);

    return res.status(201).json({ success: true, category: newCategory });
  } catch (err) {
    console.error('Add category error:', err);
    return res.status(500).json({ success: false, error: 'Kategori eklenemedi.' });
  }
});

module.exports = router;
