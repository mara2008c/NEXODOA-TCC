const id = '011-saved-items';

function up(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS itens_salvos (
      usuario_id TEXT NOT NULL,
      doacao_id TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(usuario_id, doacao_id),
      FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE,
      FOREIGN KEY(doacao_id) REFERENCES doacoes(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_itens_salvos_usuario_data
      ON itens_salvos(usuario_id, criado_em DESC);
  `);
}

module.exports = {
  id,
  up,
};