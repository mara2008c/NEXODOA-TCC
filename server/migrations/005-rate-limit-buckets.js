const id = '005-rate-limit-buckets';

function up(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rate_limit_buckets (
      chave TEXT PRIMARY KEY,
      quantidade INTEGER NOT NULL,
      expira_em INTEGER NOT NULL
    )
  `);
}

module.exports = { id, up };
