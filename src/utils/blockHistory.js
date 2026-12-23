const { queryOne, queryAll, execute } = require('../db');

const MAX_HISTORY_PER_BLOCK = 250;
const MAX_TITLE_LEN = 240;
const MAX_VALUE_LEN = 1500;

function isBlockShared(blockId) {
  if (blockId === undefined || blockId === null || blockId === '') return false;
  return !!queryOne('SELECT 1 FROM block_shares WHERE block_id = ? LIMIT 1', blockId);
}

function describeTextFormat(fontSize, isBold, isItalic) {
  const parts = [];
  if (fontSize) parts.push(`${fontSize}px`);
  if (isBold) parts.push('Bold');
  if (isItalic) parts.push('Italic');
  return parts.length > 0 ? parts.join(', ') : 'Default';
}

function truncateStr(val, maxLen) {
  if (val === undefined || val === null) return null;
  const s = String(val);
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function logBlockHistory({
  blockId,
  userId,
  action,
  targetId = null,
  targetTitle = null,
  oldValue = null,
  newValue = null,
  coalesceSec = 0,
  force = false
}) {
  try {
    if (!blockId || !userId || !action) return;
    if (!force && !isBlockShared(blockId)) return;

    const cleanTargetId = targetId === undefined || targetId === null || targetId === '' ? null : Number(targetId);
    const cleanTitle = truncateStr(targetTitle, MAX_TITLE_LEN);
    const cleanOld = truncateStr(oldValue, MAX_VALUE_LEN);
    const cleanNew = truncateStr(newValue, MAX_VALUE_LEN);
    const nowIso = new Date().toISOString();

    if (coalesceSec > 0) {
      const latest = queryOne(
        `SELECT id, user_id, action, target_id, old_value, created_at
         FROM block_history
         WHERE block_id = ?
         ORDER BY id DESC
         LIMIT 1`,
        blockId
      );
      if (latest) {
        const sameActor = Number(latest.user_id) === Number(userId);
        const sameAction = latest.action === action;
        const latestTarget = latest.target_id === null || latest.target_id === undefined ? null : Number(latest.target_id);
        const sameTarget = latestTarget === cleanTargetId;
        const prevMs = Date.parse(latest.created_at);
        const nowMs = Date.parse(nowIso);
        const withinWindow = Number.isFinite(prevMs) && Number.isFinite(nowMs) && (nowMs - prevMs) <= coalesceSec * 1000 && (nowMs - prevMs) >= 0;

        if (sameActor && sameAction && sameTarget && withinWindow) {
          execute(
            `UPDATE block_history
             SET target_title = ?, new_value = ?, created_at = ?
             WHERE id = ?`,
            cleanTitle,
            cleanNew,
            nowIso,
            latest.id
          );
          return;
        }
      }
    }

    execute(
      `INSERT INTO block_history (block_id, user_id, action, target_id, target_title, old_value, new_value, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      blockId,
      userId,
      action,
      cleanTargetId,
      cleanTitle,
      cleanOld,
      cleanNew,
      nowIso
    );

    execute(
      `DELETE FROM block_history
       WHERE block_id = ? AND id NOT IN (
         SELECT id FROM block_history WHERE block_id = ? ORDER BY id DESC LIMIT ?
       )`,
      blockId,
      blockId,
      MAX_HISTORY_PER_BLOCK
    );
  } catch (err) {
    console.error('[History] Failed to log block history:', err.message);
  }
}

function getBlockHistory(blockId, { limit = 80, offset = 0 } = {}) {
  const safeLimit = Math.max(1, Math.min(200, Math.round(Number(limit) || 80)));
  const safeOffset = Math.max(0, Math.round(Number(offset) || 0));

  const history = queryAll(
    `SELECT h.id, h.block_id, h.user_id, h.action, h.target_id, h.target_title,
            h.old_value, h.new_value, h.created_at,
            u.username AS actor_username, u.display_name AS actor_display_name
     FROM block_history h
     LEFT JOIN users u ON u.id = h.user_id
     WHERE h.block_id = ?
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT ? OFFSET ?`,
    blockId,
    safeLimit,
    safeOffset
  );

  const countRow = queryOne('SELECT COUNT(*) AS cnt FROM block_history WHERE block_id = ?', blockId);
  return {
    history,
    total: countRow ? Number(countRow.cnt) : 0
  };
}

module.exports = {
  isBlockShared,
  describeTextFormat,
  logBlockHistory,
  getBlockHistory
};
