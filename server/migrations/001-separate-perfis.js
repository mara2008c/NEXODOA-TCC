const id = '001-separate-perfis';

function sqlUsuarios() {
  return `
    CREATE TABLE usuarios_nova (
      id TEXT PRIMARY KEY,
      nome TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      senha_hash TEXT NOT NULL,
      perfil TEXT NOT NULL CHECK(perfil IN (
        'EMPRESA_DOADORA',
        'ORGANIZACAO_RECEPTORA',
        'ADMIN'
      )),
      telefone TEXT NOT NULL DEFAULT '',
      foto TEXT,
      email_verificado INTEGER NOT NULL DEFAULT 0,
      bloqueado INTEGER NOT NULL DEFAULT 0,
      aceitou_termos INTEGER NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `;
}

function up(db) {
  const tabela = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='usuarios'",
  ).get();

  if (!tabela) return;

  const sqlAtual = tabela.sql || '';
  if (
    sqlAtual.includes('EMPRESA_DOADORA') &&
    sqlAtual.includes('ORGANIZACAO_RECEPTORA')
  ) {
    return;
  }

  const colunas = db.prepare('PRAGMA table_info(usuarios)').all();
  const nomes = new Set(colunas.map(({ name }) => name));
  const obrigatorias = [
    'id',
    'nome',
    'email',
    'senha_hash',
    'perfil',
    'telefone',
    'email_verificado',
    'bloqueado',
    'aceitou_termos',
    'criado_em',
  ];

  for (const coluna of obrigatorias) {
    if (!nomes.has(coluna)) {
      throw new Error(`Coluna obrigatória ausente em usuarios: ${coluna}.`);
    }
  }

  const foto = nomes.has('foto') ? 'foto' : "NULL AS foto";
  db.exec(sqlUsuarios());
  db.prepare(`
    INSERT INTO usuarios_nova (
      id,
      nome,
      email,
      senha_hash,
      perfil,
      telefone,
      foto,
      email_verificado,
      bloqueado,
      aceitou_termos,
      criado_em
    )
    SELECT
      u.id,
      u.nome,
      u.email,
      u.senha_hash,
      CASE
        WHEN u.perfil = 'ADMIN' THEN 'ADMIN'
        WHEN u.perfil = 'PESSOA' THEN 'ORGANIZACAO_RECEPTORA'
        WHEN u.perfil = 'EMPRESA' AND EXISTS (
          SELECT 1
          FROM organizacoes o
          WHERE o.usuario_id = u.id AND o.tipo = 'ONG'
        ) THEN 'ORGANIZACAO_RECEPTORA'
        WHEN u.perfil = 'EMPRESA' THEN 'EMPRESA_DOADORA'
        ELSE NULL
      END,
      u.telefone,
      ${foto},
      u.email_verificado,
      u.bloqueado,
      u.aceitou_termos,
      u.criado_em
    FROM usuarios u
  `).run();

  const invalidos = db.prepare(
    "SELECT id FROM usuarios_nova WHERE perfil IS NULL",
  ).all();
  if (invalidos.length > 0) {
    throw new Error('Existe perfil antigo sem mapeamento definido.');
  }

  db.exec(`
    DROP TABLE usuarios;
    ALTER TABLE usuarios_nova RENAME TO usuarios;
  `);
}

module.exports = {
  id,
  up,
};
