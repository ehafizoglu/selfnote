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
    `SELECT id, task_id, content, created_at, updated_at
     FROM task_notes
     WHERE task_id IN (${placeholders})
     ORDER BY created_at DESC, id DESC`,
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

/**
 * Inserts an array of note objects onto a task (used during backup import / undo restore).
 */
function insertRestoredTaskNotes(userId, taskId, notes, fallbackIso) {
  if (!Array.isArray(notes) || notes.length === 0) return;
  const nowIso = fallbackIso || new Date().toISOString();
  for (const n of notes) {
    const text = n && typeof n.content === 'string' ? n.content.trim() : '';
    if (!text) continue;
    const cAt = n.created_at && !Number.isNaN(Date.parse(n.created_at))
      ? new Date(n.created_at).toISOString()
      : nowIso;
    const uAt = n.updated_at && !Number.isNaN(Date.parse(n.updated_at))
      ? new Date(n.updated_at).toISOString()
      : cAt;
    execute(
      `INSERT INTO task_notes (task_id, user_id, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      taskId,
      userId,
      text.slice(0, 4000),
      cAt,
      uAt
    );
  }
}

module.exports = {
  attachNotesToTasks,
  attachNotesToTask,
  insertRestoredTaskNotes
};
