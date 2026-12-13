const id = '004-solicitacoes-ciclo';

function colunaExiste(db, tabela, nome) {
  return db.prepare(`PRAGMA table_info(${tabela})`).all().some((coluna) => coluna.name === nome);
}

function up(db) {
  if (!colunaExiste(db, 'solicitacoes', 'quantidade_solicitada')) {
    db.exec('ALTER TABLE solicitacoes ADD COLUMN quantidade_solicitada INTEGER NOT NULL DEFAULT 0');
  }
  if (!colunaExiste(db, 'solicitacoes', 'atualizada_em')) {
    db.exec('ALTER TABLE solicitacoes ADD COLUMN atualizada_em TEXT');
  }
  if (!colunaExiste(db, 'solicitacoes', 'confirmada_recebimento_em')) {
    db.exec('ALTER TABLE solicitacoes ADD COLUMN confirmada_recebimento_em TEXT');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS mensagens_solicitacao (
      id TEXT PRIMARY KEY,
      solicitacao_id TEXT NOT NULL,
      autor_usuario_id TEXT NOT NULL,
      mensagem TEXT NOT NULL,
      criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(solicitacao_id) REFERENCES solicitacoes(id) ON DELETE CASCADE,
      FOREIGN KEY(autor_usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    )
  `);

  db.exec(`
    UPDATE solicitacoes
    SET quantidade_solicitada = CASE
      WHEN quantidade_solicitada > 0 THEN quantidade_solicitada
      WHEN CAST(TRIM(quantidade) AS INTEGER) > 0 THEN CAST(TRIM(quantidade) AS INTEGER)
      ELSE 1
    END,
    atualizada_em = COALESCE(atualizada_em, criada_em)
  `);
}

module.exports = { id, up };
