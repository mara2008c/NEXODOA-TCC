const id = '008-user-settings';

function up(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS preferencias_usuario (
      usuario_id TEXT PRIMARY KEY,
      configuracoes_json TEXT NOT NULL DEFAULT '{}',
      atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tokens_alteracao_email (
      token_hash TEXT PRIMARY KEY,
      usuario_id TEXT NOT NULL UNIQUE,
      novo_email TEXT NOT NULL,
      expira_em TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_tokens_alteracao_email_expira
      ON tokens_alteracao_email(expira_em);
  `);
}

module.exports = {
  id,
  up,
};
