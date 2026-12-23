const { queryAll, execute } = require('../db');

/**
 * Attaches `.notes = [{ id, task_id, content, created_at, updated_at }, ...]`
 * (ordered newest-first) to an array of task objects in a single query.
 */
function attachNotesToTasks(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return tasks;

  const ids = tasks.map(t => t.id).filter(Boolean);
  if (ids.length === 0) {
    tasks.forEach(t => { t.notes = []; });
    return tasks;
  }

  const placeholders = ids.map(() => '?').join(',');
  const rows = queryAll(
    `SELECT tn.id, tn.task_id, tn.user_id, tn.content, tn.created_at, tn.updated_at,
            u.username AS author_username, u.display_name AS author_display_name
     FROM task_notes tn
     LEFT JOIN users u ON u.id = tn.user_id
     WHERE tn.task_id IN (${placeholders})
     ORDER BY tn.created_at DESC, tn.id DESC`,
    ...ids
  );

  const byTask = new Map();
  for (const row of rows) {
    let list = byTask.get(row.task_id);
    if (!list) {
      list = [];
      byTask.set(row.task_id, list);
    }
    list.push({
      id: row.id,
      task_id: row.task_id,
      user_id: row.user_id,
      author_username: row.author_username || null,
      author_display_name: row.author_display_name || null,
      content: row.content,
      created_at: row.created_at,
      updated_at: row.updated_at
    });
  }

  for (const task of tasks) {
    task.notes = byTask.get(task.id) || [];
  }
  return tasks;
}

function attachNotesToTask(task) {
  if (!task) return task;
  attachNotesToTasks([task]);
  return task;
}

function parseTimestampIso(raw, fallbackIso) {
  if (!raw) return fallbackIso;
  const s = String(raw).trim();
  if (!s) return fallbackIso;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)
    ? `${s.replace(' ', 'T')}Z`
    : s;
  const t = Date.parse(normalized);
  return Number.isFinite(t) ? new Date(t).toISOString() : fallbackIso;
}

/**
 * Inserts an array of note objects onto a task (used during backup import / undo restore).
 * @returns {number} count of inserted notes
 */
function insertRestoredTaskNotes(userId, taskId, notes, fallbackIso) {
  if (!Array.isArray(notes) || notes.length === 0) return 0;
  const nowIso = fallbackIso || new Date().toISOString();
  let count = 0;
  for (const n of notes) {
    const text = n && typeof n.content === 'string' ? n.content.trim() : '';
    if (!text) continue;
    const cAt = parseTimestampIso(n.created_at, nowIso);
    const uAt = parseTimestampIso(n.updated_at, cAt);
    execute(
      `INSERT INTO task_notes (task_id, user_id, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      taskId,
      userId,
      text.slice(0, 4000),
      cAt,
      uAt
    );
    count++;
  }
  return count;
}

module.exports = {
  attachNotesToTasks,
  attachNotesToTask,
  insertRestoredTaskNotes
};
