import mysql from 'mysql2/promise';

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || 'fileshare',
  user: process.env.DB_USER || 'fileshare_user',
  password: process.env.DB_PASSWORD || '',
  charset: 'utf8mb4',
  timezone: 'Z',
  allowPublicKeyRetrieval: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

export async function initDb() {
  const maxAttempts = 12;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const conn = await pool.getConnection();
      try {
        await conn.query(`
          CREATE TABLE IF NOT EXISTS items (
            id CHAR(36) NOT NULL PRIMARY KEY,
            title VARCHAR(200) NOT NULL,
            content LONGTEXT NULL,
            password_hash VARCHAR(255) NOT NULL,
            password_version BIGINT NOT NULL DEFAULT 1,
            has_text TINYINT(1) NOT NULL DEFAULT 0,
            file_count INT NOT NULL DEFAULT 0,
            total_size BIGINT NOT NULL DEFAULT 0,
            created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
            INDEX idx_items_updated (updated_at DESC, created_at DESC)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await conn.query(`
          CREATE TABLE IF NOT EXISTS item_files (
            id CHAR(36) NOT NULL PRIMARY KEY,
            item_id CHAR(36) NOT NULL,
            original_name VARCHAR(255) NOT NULL,
            stored_name VARCHAR(255) NOT NULL,
            mime_type VARCHAR(255) NOT NULL DEFAULT 'application/octet-stream',
            size_bytes BIGINT NOT NULL DEFAULT 0,
            created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            INDEX idx_item_files_item_id (item_id),
            CONSTRAINT fk_item_files_item
              FOREIGN KEY (item_id) REFERENCES items(id)
              ON DELETE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
      } finally {
        conn.release();
      }
      return;
    } catch (err) {
      lastError = err;
      console.error(`[db] init attempt ${attempt}/${maxAttempts} failed:`, err.message);
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }

  throw lastError;
}

export async function checkDbHealth() {
  const [rows] = await pool.query('SELECT 1 AS ok');
  return rows?.[0]?.ok === 1;
}

export default pool;
