const { queryOne, queryAll, execute } = require('../db');

const TAG_PALETTE = [
  '#6366f1', // indigo
  '#3b82f6', // blue
  '#06b6d4', // cyan
  '#10b981', // emerald
  '#84cc16', // lime
  '#f59e0b', // amber
  '#f97316', // orange
  '#ef4444', // red
  '#ec4899', // pink
  '#8b5cf6'  // violet
];

function pickColorForTag(name) {
  let hash = 0;
  const s = String(name || '').toLowerCase();
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash) + s.charCodeAt(i);
    hash |= 0;
  }
  return TAG_PALETTE[Math.abs(hash) % TAG_PALETTE.length];
}

function normalizeTagColor(color) {
  if (typeof color !== 'string') return null;
  const c = color.trim();
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : null;
}

/**
 * Normalizes raw tags input (array of strings/objects or comma-separated string)
 * into a deduplicated array of clean tag names.
 */
function normalizeTagNames(rawTags) {
  let items = [];
  if (Array.isArray(rawTags)) {
    items = rawTags;
  } else if (typeof rawTags === 'string') {
    items = rawTags.split(',');
  } else {
    return [];
  }

  const seen = new Set();
  const result = [];
  for (const item of items) {
    const raw = typeof item === 'string' ? item : (item && typeof item.name === 'string' ? item.name : '');
    const cleaned = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, 40).trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

/**
 * Find or create a tag for the given user.
 */
function ensureTag(userId, rawName, preferredColor = null) {
  const names = normalizeTagNames([rawName]);
  if (!names.length) return null;
  const cleanName = names[0];

  const existing = queryOne(
    'SELECT id, name, color, position FROM tags WHERE user_id = ? AND LOWER(name) = LOWER(?)',
    userId,
    cleanName
  );
  if (existing) return existing;

  const color = normalizeTagColor(preferredColor) || pickColorForTag(cleanName);
  const posRow = queryOne('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM tags WHERE user_id = ?', userId);
  const nextPos = posRow ? Number(posRow.next) : 0;
  const res = execute(
    'INSERT INTO tags (user_id, name, color, position) VALUES (?, ?, ?, ?)',
    userId,
    cleanName,
    color,
    nextPos
  );
  return {
    id: res.lastInsertRowid,
    name: cleanName,
    color,
    position: nextPos
  };
}

/**
 * Replaces the tags on a task with the given tag names list.
 */
function syncTaskTags(userId, taskId, rawTags) {
  const names = normalizeTagNames(rawTags);
  execute('DELETE FROM task_tags WHERE task_id = ?', taskId);

  const attached = [];
  for (const name of names) {
    const tag = ensureTag(userId, name);
    if (!tag) continue;
    execute(
      'INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)',
      taskId,
      tag.id
    );
    attached.push(tag);
  }
  return attached;
}

/**
 * Attaches `.tags = [{ id, name, color }, ...]` to an array of task objects in one query.
 */
function attachTagsToTasks(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return tasks;

  const ids = tasks.map(t => t.id).filter(Boolean);
  if (ids.length === 0) {
    tasks.forEach(t => { t.tags = []; });
    return tasks;
  }

  const placeholders = ids.map(() => '?').join(',');
  const rows = queryAll(
    `SELECT tt.task_id, tg.id, tg.name, tg.color, tg.position
     FROM task_tags tt
     INNER JOIN tags tg ON tg.id = tt.tag_id
     WHERE tt.task_id IN (${placeholders})
     ORDER BY tg.position ASC, tg.name COLLATE NOCASE ASC`,
    ...ids
  );

  const byTask = new Map();
  for (const row of rows) {
    let list = byTask.get(row.task_id);
    if (!list) {
      list = [];
      byTask.set(row.task_id, list);
    }
    list.push({ id: row.id, name: row.name, color: row.color, position: row.position });
  }

  for (const task of tasks) {
    task.tags = byTask.get(task.id) || [];
  }
  return tasks;
}

function attachTagsToTask(task) {
  if (!task) return task;
  attachTagsToTasks([task]);
  return task;
}

module.exports = {
  TAG_PALETTE,
  pickColorForTag,
  normalizeTagColor,
  normalizeTagNames,
  ensureTag,
  syncTaskTags,
  attachTagsToTasks,
  attachTagsToTask
};
