const Database = require('better-sqlite3');
const { banco } = require('./config');

function criarBanco(caminhoBanco = banco) {
  const db = new Database(caminhoBanco);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

module.exports = {
  criarBanco,
};
