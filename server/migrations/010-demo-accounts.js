const id = '010-demo-accounts';

function up(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(usuarios)').all().map(({ name }) => name));
  if (!columns.has('demonstracao')) {
    db.exec('ALTER TABLE usuarios ADD COLUMN demonstracao INTEGER NOT NULL DEFAULT 0');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS demo_instancia (
      id TEXT PRIMARY KEY,
      criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

module.exports = {
  id,
  up,
};