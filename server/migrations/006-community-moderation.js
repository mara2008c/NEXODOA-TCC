const id = '006-community-moderation';

function up(db) {
  const colunasUsuario = new Set(
    db.prepare('PRAGMA table_info(usuarios)').all().map(({ name }) => name),
  );
  if (!colunasUsuario.has('excluido_em')) {
    db.exec('ALTER TABLE usuarios ADD COLUMN excluido_em TEXT');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS denuncias_usuarios (
      id TEXT PRIMARY KEY,
      denunciante_id TEXT,
      denunciado_id TEXT NOT NULL,
      doacao_id TEXT,
      categoria TEXT NOT NULL CHECK(categoria IN (
        'VIOLENCIA_SEXUAL',
        'ASSEDIO_SEXUAL',
        'IMPORTUNACAO_SEXUAL',
        'PERSEGUICAO_STALKING',
        'AMEACAS_INTIMIDACAO',
        'VIOLENCIA_FISICA',
        'DISCURSO_DE_ODIO_DISCRIMINACAO',
        'EXPLORACAO_ABUSO_MENORES',
        'EXTORSAO_CHANTAGEM',
        'DIVULGACAO_INTIMA_NAO_CONSENTIDA',
        'FRAUDE_GOLPES',
        'ASSEDIO_PERSISTENTE',
        'OUTRAS_VIOLACOES_GRAVES'
      )),
      descricao TEXT NOT NULL,
      ocorrido_em TEXT,
      referencia_tipo TEXT NOT NULL DEFAULT 'DOACAO',
      referencia_id TEXT,
      situacao TEXT NOT NULL DEFAULT 'ABERTA' CHECK(situacao IN (
        'ABERTA','EM_INVESTIGACAO','CONFIRMADA','IMPROCEDENTE','ARQUIVADA'
      )),
      decisao TEXT,
      decisao_admin_id TEXT,
      criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(denunciante_id) REFERENCES usuarios(id) ON DELETE SET NULL,
      FOREIGN KEY(denunciado_id) REFERENCES usuarios(id),
      FOREIGN KEY(doacao_id) REFERENCES doacoes(id) ON DELETE SET NULL,
      FOREIGN KEY(decisao_admin_id) REFERENCES usuarios(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_denuncias_usuarios_denunciado
      ON denuncias_usuarios(denunciado_id, criada_em DESC);
    CREATE INDEX IF NOT EXISTS idx_denuncias_usuarios_status
      ON denuncias_usuarios(situacao, criada_em DESC);

    CREATE TABLE IF NOT EXISTS denuncias_evidencias (
      id TEXT PRIMARY KEY,
      denuncia_id TEXT NOT NULL,
      arquivo_nome TEXT NOT NULL UNIQUE,
      nome_original TEXT NOT NULL,
      tipo_mime TEXT NOT NULL CHECK(tipo_mime IN (
        'image/jpeg','image/png','image/webp','application/pdf','text/plain'
      )),
      tamanho_bytes INTEGER NOT NULL CHECK(tamanho_bytes > 0),
      sha256 TEXT NOT NULL,
      enviada_por TEXT,
      criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(denuncia_id) REFERENCES denuncias_usuarios(id) ON DELETE CASCADE,
      FOREIGN KEY(enviada_por) REFERENCES usuarios(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS moderacao_penalidades (
      id TEXT PRIMARY KEY,
      usuario_id TEXT NOT NULL,
      administrador_id TEXT NOT NULL,
      denuncia_id TEXT,
      tipo TEXT NOT NULL CHECK(tipo IN (
        'ADVERTENCIA','RESTRICAO_TEMPORARIA','SUSPENSAO_TEMPORARIA','BANIMENTO_DEFINITIVO'
      )),
      categoria TEXT NOT NULL,
      motivo TEXT NOT NULL,
      observacoes TEXT,
      criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expira_em TEXT,
      situacao TEXT NOT NULL DEFAULT 'ATIVA' CHECK(situacao IN ('ATIVA','REMOVIDA','EXPIRADA')),
      removida_em TEXT,
      removida_por TEXT,
      motivo_remocao TEXT,
      FOREIGN KEY(usuario_id) REFERENCES usuarios(id),
      FOREIGN KEY(administrador_id) REFERENCES usuarios(id),
      FOREIGN KEY(denuncia_id) REFERENCES denuncias_usuarios(id) ON DELETE SET NULL,
      FOREIGN KEY(removida_por) REFERENCES usuarios(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_moderacao_penalidades_usuario
      ON moderacao_penalidades(usuario_id, criada_em DESC);
    CREATE INDEX IF NOT EXISTS idx_moderacao_penalidades_ativas
      ON moderacao_penalidades(usuario_id, situacao, expira_em);

    CREATE TABLE IF NOT EXISTS moderacao_recursos (
      id TEXT PRIMARY KEY,
      penalidade_id TEXT NOT NULL,
      usuario_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      informacao_adicional TEXT NOT NULL,
      situacao TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(situacao IN (
        'PENDENTE','MANTIDA','REMOVIDA'
      )),
      decisao TEXT,
      revisor_admin_id TEXT,
      criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expira_em TEXT NOT NULL,
      decidida_em TEXT,
      FOREIGN KEY(penalidade_id) REFERENCES moderacao_penalidades(id),
      FOREIGN KEY(usuario_id) REFERENCES usuarios(id),
      FOREIGN KEY(revisor_admin_id) REFERENCES usuarios(id) ON DELETE SET NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_moderacao_recurso_pendente
      ON moderacao_recursos(penalidade_id) WHERE situacao='PENDENTE';

    CREATE TABLE IF NOT EXISTS moderacao_auditoria (
      id TEXT PRIMARY KEY,
      ator_id TEXT,
      alvo_id TEXT,
      denuncia_id TEXT,
      penalidade_id TEXT,
      recurso_id TEXT,
      acao TEXT NOT NULL,
      detalhes TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(ator_id) REFERENCES usuarios(id) ON DELETE SET NULL,
      FOREIGN KEY(alvo_id) REFERENCES usuarios(id) ON DELETE SET NULL,
      FOREIGN KEY(denuncia_id) REFERENCES denuncias_usuarios(id) ON DELETE SET NULL,
      FOREIGN KEY(penalidade_id) REFERENCES moderacao_penalidades(id) ON DELETE SET NULL,
      FOREIGN KEY(recurso_id) REFERENCES moderacao_recursos(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_moderacao_auditoria_criada
      ON moderacao_auditoria(criado_em DESC);
  `);
}

module.exports = {
  id,
  up,
};
