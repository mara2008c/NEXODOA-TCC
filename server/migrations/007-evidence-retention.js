const id = '007-evidence-retention';

function up(db) {
  const colunas = new Set(
    db.prepare('PRAGMA table_info(denuncias_evidencias)').all().map(({ name }) => name),
  );
  if (!colunas.has('retencao_ate')) {
    db.exec('ALTER TABLE denuncias_evidencias ADD COLUMN retencao_ate TEXT');
  }
  if (!colunas.has('preservacao_legal')) {
    db.exec('ALTER TABLE denuncias_evidencias ADD COLUMN preservacao_legal INTEGER NOT NULL DEFAULT 0');
  }
  if (!colunas.has('motivo_preservacao')) {
    db.exec('ALTER TABLE denuncias_evidencias ADD COLUMN motivo_preservacao TEXT');
  }
  if (!colunas.has('preservada_por')) {
    db.exec('ALTER TABLE denuncias_evidencias ADD COLUMN preservada_por TEXT');
  }
}

module.exports = {
  id,
  up,
};
