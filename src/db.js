const fs = require('fs');
const path = require('path');

// Ensure data directory exists
const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'selfnote.db');
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (err) {
  console.error('[DB] node:sqlite bulunamadı. Lütfen Node.js v22+ ve --experimental-sqlite bayrağı ile çalıştırın.');
  throw err;
}

const db = new DatabaseSync(dbPath);

// Enable WAL mode, faster safe sync & memory cache
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -16000;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
`);

// Initialize Database Tables
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    display_name TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    color TEXT DEFAULT '#3b82f6',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT DEFAULT 'Genel',
    priority TEXT DEFAULT 'medium', -- low, medium, high, urgent
    due_date DATETIME,
    is_completed INTEGER DEFAULT 0,
    completed_at DATETIME,
    is_starred INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT 'Yeni Sayfa',
    position INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    page_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('note', 'list')),
    title TEXT DEFAULT '',
    content TEXT DEFAULT '',
    position INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL COLLATE NOCASE,
    color TEXT DEFAULT '#6366f1',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, name),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS task_tags (
    task_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    PRIMARY KEY (task_id, tag_id),
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS task_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS block_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id INTEGER NOT NULL,
    owner_user_id INTEGER NOT NULL,
    shared_with_user_id INTEGER NOT NULL,
    permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'comment', 'edit', 'full')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(block_id, shared_with_user_id),
    FOREIGN KEY (block_id) REFERENCES blocks(id) ON DELETE CASCADE,
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (shared_with_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS block_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    target_id INTEGER,
    target_title TEXT,
    old_value TEXT,
    new_value TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (block_id) REFERENCES blocks(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON tasks(user_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_is_completed ON tasks(is_completed);
  CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at);
  CREATE INDEX IF NOT EXISTS idx_pages_user_id ON pages(user_id);
  CREATE INDEX IF NOT EXISTS idx_blocks_page_id ON blocks(page_id);
  CREATE INDEX IF NOT EXISTS idx_tags_user_id ON tags(user_id);
  CREATE INDEX IF NOT EXISTS idx_task_tags_task_id ON task_tags(task_id);
  CREATE INDEX IF NOT EXISTS idx_task_tags_tag_id ON task_tags(tag_id);
  CREATE INDEX IF NOT EXISTS idx_task_notes_task_id ON task_notes(task_id);
  CREATE INDEX IF NOT EXISTS idx_task_notes_user_id ON task_notes(user_id);
  CREATE INDEX IF NOT EXISTS idx_task_notes_task_created ON task_notes(task_id, created_at DESC, id DESC);
  CREATE INDEX IF NOT EXISTS idx_block_shares_block_id ON block_shares(block_id);
  CREATE INDEX IF NOT EXISTS idx_block_shares_recipient ON block_shares(shared_with_user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_block_history_block_created ON block_history(block_id, created_at DESC, id DESC);
`);

// Migration for older databases: link tasks to page blocks (nullable)
try {
  const tableInfo = db.prepare(`PRAGMA table_info(tasks)`).all();
  if (!tableInfo.some(col => col.name === 'block_id')) {
    db.exec(`ALTER TABLE tasks ADD COLUMN block_id INTEGER REFERENCES blocks(id) ON DELETE CASCADE`);
    console.log('[DB] Migration: tasks.block_id kolonu eklendi.');
  }
} catch (err) {
  console.error('[DB] Migration hatası:', err.message);
}

// Migration: free placement coordinates for frames (desktop-like drag & drop)
try {
  const blockInfo = db.prepare(`PRAGMA table_info(blocks)`).all();
  if (!blockInfo.some(col => col.name === 'pos_x')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN pos_x INTEGER`);
    console.log('[DB] Migration: blocks.pos_x kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'pos_y')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN pos_y INTEGER`);
    console.log('[DB] Migration: blocks.pos_y kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'color')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN color TEXT`);
    console.log('[DB] Migration: blocks.color kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'font_size')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN font_size INTEGER`);
    console.log('[DB] Migration: blocks.font_size kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'is_bold')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN is_bold INTEGER DEFAULT 0`);
    console.log('[DB] Migration: blocks.is_bold kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'is_italic')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN is_italic INTEGER DEFAULT 0`);
    console.log('[DB] Migration: blocks.is_italic kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'width')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN width INTEGER`);
    console.log('[DB] Migration: blocks.width kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'height')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN height INTEGER`);
    console.log('[DB] Migration: blocks.height kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'columns')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN columns INTEGER DEFAULT 1`);
    console.log('[DB] Migration: blocks.columns kolonu eklendi.');
  }
  if (!blockInfo.some(col => col.name === 'is_completed')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN is_completed INTEGER DEFAULT 0`);
    console.log('[DB] Migration: added blocks.is_completed column.');
  }
  if (!blockInfo.some(col => col.name === 'completed_at')) {
    db.exec(`ALTER TABLE blocks ADD COLUMN completed_at DATETIME`);
    console.log('[DB] Migration: added blocks.completed_at column.');
  }
} catch (err) {
  console.error('[DB] Migration hatası:', err.message);
}

// Migration: per-task text formatting (size / bold / italic)
try {
  const taskInfo = db.prepare(`PRAGMA table_info(tasks)`).all();
  if (!taskInfo.some(col => col.name === 'font_size')) {
    db.exec(`ALTER TABLE tasks ADD COLUMN font_size INTEGER`);
    console.log('[DB] Migration: tasks.font_size kolonu eklendi.');
  }
  if (!taskInfo.some(col => col.name === 'is_bold')) {
    db.exec(`ALTER TABLE tasks ADD COLUMN is_bold INTEGER DEFAULT 0`);
    console.log('[DB] Migration: tasks.is_bold kolonu eklendi.');
  }
  if (!taskInfo.some(col => col.name === 'is_italic')) {
    db.exec(`ALTER TABLE tasks ADD COLUMN is_italic INTEGER DEFAULT 0`);
    console.log('[DB] Migration: tasks.is_italic kolonu eklendi.');
  }
  if (!taskInfo.some(col => col.name === 'parent_id')) {
    db.exec(`ALTER TABLE tasks ADD COLUMN parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE`);
    console.log('[DB] Migration: tasks.parent_id kolonu eklendi (alt görevler).');
  }
  if (!taskInfo.some(col => col.name === 'position')) {
    db.exec(`ALTER TABLE tasks ADD COLUMN position INTEGER DEFAULT 0`);
    // Mevcut görevlere oluşturma sırasına göre başlangıç position değeri ata
    const existingTasks = db.prepare(
      `SELECT id, block_id FROM tasks ORDER BY block_id ASC, is_completed ASC, created_at ASC, id ASC`
    ).all();
    const counters = new Map();
    const updStmt = db.prepare(`UPDATE tasks SET position = ? WHERE id = ?`);
    for (const row of existingTasks) {
      const key = row.block_id === null ? 'null' : String(row.block_id);
      const nextPos = counters.get(key) || 0;
      updStmt.run(nextPos, row.id);
      counters.set(key, nextPos + 1);
    }
    console.log('[DB] Migration: tasks.position kolonu eklendi (görev sıralama).');
  }
} catch (err) {
  console.error('[DB] Migration hatası:', err.message);
}

// Migration: tag ordering position (tags.position)
try {
  const tagInfo = db.prepare(`PRAGMA table_info(tags)`).all();
  if (!tagInfo.some(col => col.name === 'position')) {
    db.exec(`ALTER TABLE tags ADD COLUMN position INTEGER DEFAULT 0`);
    const existingTags = db.prepare(
      `SELECT id, user_id FROM tags ORDER BY user_id ASC, name COLLATE NOCASE ASC, id ASC`
    ).all();
    const counters = new Map();
    const updStmt = db.prepare(`UPDATE tags SET position = ? WHERE id = ?`);
    for (const row of existingTags) {
      const nextPos = counters.get(row.user_id) || 0;
      updStmt.run(nextPos, row.id);
      counters.set(row.user_id, nextPos + 1);
    }
    console.log('[DB] Migration: tags.position kolonu eklendi (etiket sıralama).');
  }
} catch (err) {
  console.error('[DB] Migration hatası:', err.message);
}

// Composite indexes created after all column migrations
try {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_tasks_block_user ON tasks(block_id, user_id, is_completed, position);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_block ON tasks(user_id, block_id);
    CREATE INDEX IF NOT EXISTS idx_blocks_page_user ON blocks(page_id, user_id, position);
  `);
} catch (err) {
  console.error('[DB] Index oluşturma hatası:', err.message);
}

// Migration: user activity tracking columns for the admin panel
try {
  const userInfo = db.prepare(`PRAGMA table_info(users)`).all();
  if (!userInfo.some(col => col.name === 'last_seen_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN last_seen_at DATETIME`);
    console.log('[DB] Migration: added users.last_seen_at column.');
  }
  if (!userInfo.some(col => col.name === 'last_login_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN last_login_at DATETIME`);
    console.log('[DB] Migration: added users.last_login_at column.');
  }
  if (!userInfo.some(col => col.name === 'login_count')) {
    db.exec(`ALTER TABLE users ADD COLUMN login_count INTEGER DEFAULT 0`);
    console.log('[DB] Migration: added users.login_count column.');
  }
  if (!userInfo.some(col => col.name === 'pwd_changed_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN pwd_changed_at INTEGER DEFAULT 0`);
    console.log('[DB] Migration: added users.pwd_changed_at column.');
  }
  if (!userInfo.some(col => col.name === 'total_active_seconds')) {
    db.exec(`ALTER TABLE users ADD COLUMN total_active_seconds INTEGER DEFAULT 0`);
    console.log('[DB] Migration: added users.total_active_seconds column.');
  }
  if (!userInfo.some(col => col.name === 'session_count')) {
    db.exec(`ALTER TABLE users ADD COLUMN session_count INTEGER DEFAULT 0`);
    console.log('[DB] Migration: added users.session_count column.');
  }
  if (!userInfo.some(col => col.name === 'last_heartbeat_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN last_heartbeat_at INTEGER DEFAULT 0`);
    console.log('[DB] Migration: added users.last_heartbeat_at column.');
  }
} catch (err) {
  console.error('[DB] Migration error:', err.message);
}

// Migration: expand block_shares permission CHECK constraint to ('read', 'comment', 'edit', 'full')
try {
  const bsRow = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'block_shares'`).get();
  if (bsRow && bsRow.sql && !bsRow.sql.includes("'full'")) {
    db.exec(`PRAGMA foreign_keys = OFF;`);
    try {
      db.exec(`BEGIN`);
      db.exec(`
        CREATE TABLE block_shares_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          block_id INTEGER NOT NULL,
          owner_user_id INTEGER NOT NULL,
          shared_with_user_id INTEGER NOT NULL,
          permission TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'comment', 'edit', 'full')),
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(block_id, shared_with_user_id),
          FOREIGN KEY (block_id) REFERENCES blocks(id) ON DELETE CASCADE,
          FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (shared_with_user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        INSERT INTO block_shares_new (id, block_id, owner_user_id, shared_with_user_id, permission, created_at)
        SELECT id, block_id, owner_user_id, shared_with_user_id,
               CASE WHEN permission IN ('read', 'comment', 'edit', 'full') THEN permission ELSE 'read' END,
               created_at
        FROM block_shares;
        DROP TABLE block_shares;
        ALTER TABLE block_shares_new RENAME TO block_shares;
        CREATE INDEX IF NOT EXISTS idx_block_shares_block_id ON block_shares(block_id);
        CREATE INDEX IF NOT EXISTS idx_block_shares_recipient ON block_shares(shared_with_user_id, created_at DESC);
      `);
      db.exec(`COMMIT`);
      console.log('[DB] Migration: expanded block_shares permission constraint (read, comment, edit, full).');
    } catch (innerErr) {
      try { db.exec(`ROLLBACK`); } catch (_) {}
      throw innerErr;
    } finally {
      db.exec(`PRAGMA foreign_keys = ON;`);
    }
  }
} catch (err) {
  console.error('[DB] Migration error (block_shares):', err.message);
}

const stmtCache = new Map();

function prepareCached(sql) {
  let stmt = stmtCache.get(sql);
  if (!stmt) {
    if (stmtCache.size > 400) stmtCache.clear();
    stmt = db.prepare(sql);
    stmtCache.set(sql, stmt);
  }
  return stmt;
}

module.exports = {
  db,
  // Helper wrappers (prepared statement cached)
  queryOne(sql, ...params) {
    return prepareCached(sql).get(...params);
  },
  queryAll(sql, ...params) {
    return prepareCached(sql).all(...params);
  },
  execute(sql, ...params) {
    const result = prepareCached(sql).run(...params);
    return {
      changes: result.changes,
      lastInsertRowid: Number(result.lastInsertRowid)
    };
  }
};
