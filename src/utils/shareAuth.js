const { queryOne } = require('../db');

const VALID_SHARE_PERMISSIONS = ['read', 'comment', 'edit', 'full'];

function normalizeSharePermission(raw, fallback = 'read') {
  if (typeof raw !== 'string') return fallback;
  const p = raw.trim().toLowerCase();
  return VALID_SHARE_PERMISSIONS.includes(p) ? p : fallback;
}

function buildRoleCaps(role) {
  const isOwner = role === 'owner';
  const p = isOwner ? 'owner' : normalizeSharePermission(role, 'read');
  return {
    role: p,
    isOwner,
    canRead: true,
    canComment: isOwner || p === 'comment' || p === 'edit' || p === 'full',
    canEdit: isOwner || p === 'edit' || p === 'full',
    canFullTasks: isOwner || p === 'full',
    canDeleteFrame: isOwner,
    canManageShares: isOwner
  };
}

/**
 * Returns access info for a block and user, or null if the user has no access.
 */
function getBlockAccess(blockId, userId) {
  if (blockId === undefined || blockId === null || blockId === '') return null;
  const block = queryOne('SELECT * FROM blocks WHERE id = ?', blockId);
  if (!block) return null;

  if (Number(block.user_id) === Number(userId)) {
    return {
      block,
      ownerUserId: block.user_id,
      ...buildRoleCaps('owner')
    };
  }

  const share = queryOne(
    'SELECT permission FROM block_shares WHERE block_id = ? AND shared_with_user_id = ?',
    block.id,
    userId
  );
  if (!share) return null;

  return {
    block,
    ownerUserId: block.user_id,
    ...buildRoleCaps(share.permission)
  };
}

/**
 * Returns access info for a task and user (via ownership or shared parent block), or null.
 */
function getTaskAccess(taskId, userId) {
  if (taskId === undefined || taskId === null || taskId === '') return null;
  const task = queryOne('SELECT * FROM tasks WHERE id = ?', taskId);
  if (!task) return null;

  if (Number(task.user_id) === Number(userId)) {
    return {
      task,
      ownerUserId: task.user_id,
      ...buildRoleCaps('owner')
    };
  }

  if (task.block_id !== null && task.block_id !== undefined) {
    const blockAccess = getBlockAccess(task.block_id, userId);
    if (blockAccess) {
      return {
        task,
        ...blockAccess
      };
    }
  }

  return null;
}

module.exports = {
  VALID_SHARE_PERMISSIONS,
  normalizeSharePermission,
  getBlockAccess,
  getTaskAccess
};
