const id = '003-notification-channels';

function colunaExiste(db, tabela, nome) {
  return db.prepare(`PRAGMA table_info(${tabela})`).all().some((coluna) => coluna.name === nome);
}

function up(db) {
  if (!colunaExiste(db, 'preferencias_notificacao', 'email_ativo')) {
    db.exec('ALTER TABLE preferencias_notificacao ADD COLUMN email_ativo INTEGER NOT NULL DEFAULT 1');
  }
  if (!colunaExiste(db, 'preferencias_notificacao', 'interna_ativa')) {
    db.exec('ALTER TABLE preferencias_notificacao ADD COLUMN interna_ativa INTEGER NOT NULL DEFAULT 1');
  }
  if (!colunaExiste(db, 'preferencias_notificacao', 'whatsapp_ativo')) {
    db.exec('ALTER TABLE preferencias_notificacao ADD COLUMN whatsapp_ativo INTEGER NOT NULL DEFAULT 0');
  }
  if (!colunaExiste(db, 'preferencias_notificacao', 'whatsapp_consentimento')) {
    db.exec('ALTER TABLE preferencias_notificacao ADD COLUMN whatsapp_consentimento INTEGER NOT NULL DEFAULT 0');
  }
  if (!colunaExiste(db, 'preferencias_notificacao', 'whatsapp_numero')) {
    db.exec('ALTER TABLE preferencias_notificacao ADD COLUMN whatsapp_numero TEXT NOT NULL DEFAULT \'\'');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS notificacoes_internas (
      id TEXT PRIMARY KEY,
      organizacao_id TEXT NOT NULL,
      doacao_id TEXT,
      titulo TEXT NOT NULL,
      mensagem TEXT NOT NULL,
      lida INTEGER NOT NULL DEFAULT 0,
      criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(organizacao_id) REFERENCES organizacoes(id) ON DELETE CASCADE,
      FOREIGN KEY(doacao_id) REFERENCES doacoes(id) ON DELETE CASCADE
    )
  `);

  db.exec(`
    UPDATE preferencias_notificacao
    SET email_ativo = ativo
  `);

  if (!colunaExiste(db, 'notificacoes', 'canal')) {
    db.exec("ALTER TABLE notificacoes ADD COLUMN canal TEXT NOT NULL DEFAULT 'EMAIL'");
  }
}

module.exports = { id, up };
