const crypto = require('crypto');

const id = '002-auth-tokens';

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function up(db) {
  const tabelaRecuperacao = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='tokens_recuperacao'",
  ).get();

  if (!tabelaRecuperacao) {
    throw new Error('Tabela tokens_recuperacao não encontrada.');
  }

  const recuperacaoAtual = tabelaRecuperacao.sql || '';
  if (!recuperacaoAtual.includes('token_hash')) {
    db.exec(`
      CREATE TABLE tokens_recuperacao_nova (
        token_hash TEXT PRIMARY KEY,
        usuario_id TEXT NOT NULL,
        expira_em TEXT NOT NULL,
        usado_em TEXT,
        FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
      )
    `);

    const antigos = db.prepare(
      'SELECT token,usuario_id,expira_em FROM tokens_recuperacao',
    ).all();
    const inserir = db.prepare(`
      INSERT INTO tokens_recuperacao_nova(token_hash,usuario_id,expira_em)
      VALUES(?,?,?)
    `);

    for (const antigo of antigos) {
      inserir.run(hashToken(antigo.token), antigo.usuario_id, antigo.expira_em);
    }

    db.exec(`
      DROP TABLE tokens_recuperacao;
      ALTER TABLE tokens_recuperacao_nova RENAME TO tokens_recuperacao;
    `);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS tokens_verificacao_email (
      token_hash TEXT PRIMARY KEY,
      usuario_id TEXT UNIQUE NOT NULL,
      expira_em TEXT NOT NULL,
      usado_em TEXT,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    )
  `);
}

module.exports = {
  id,
  up,
};
