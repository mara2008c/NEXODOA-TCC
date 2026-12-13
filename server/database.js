const Database = require('better-sqlite3');
const { banco } = require('./config');
const { executarMigrations } = require('./migrations');

function criarBanco(caminhoBanco = banco) {
  const db = new Database(caminhoBanco);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  executarMigrations(db);
  return db;
}

module.exports = {
  criarBanco,
};
