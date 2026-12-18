const migrationPerfis = require('./001-separate-perfis');
const migrationAuthTokens = require('./002-auth-tokens');
const migrationNotificationChannels = require('./003-notification-channels');
const migrationSolicitacoesCiclo = require('./004-solicitacoes-ciclo');
const migrationRateLimitBuckets = require('./005-rate-limit-buckets');
const migrationCommunityModeration = require('./006-community-moderation');
const migrationEvidenceRetention = require('./007-evidence-retention');
const migrationUserSettings = require('./008-user-settings');
const migrationProfileImages = require('./009-profile-images');
const migrationDemoAccounts = require('./010-demo-accounts');
const migrationSavedItems = require('./011-saved-items');

const migrations = [
  migrationPerfis,
  migrationAuthTokens,
  migrationNotificationChannels,
  migrationSolicitacoesCiclo,
  migrationRateLimitBuckets,
  migrationCommunityModeration,
  migrationEvidenceRetention,
  migrationUserSettings,
  migrationProfileImages,
  migrationDemoAccounts,
  migrationSavedItems,
];

function executarMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      aplicado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const aplicada = db.prepare('SELECT id FROM schema_migrations').all();
  const idsAplicados = new Set(aplicada.map(({ id }) => id));

  for (const migration of migrations) {
    if (idsAplicados.has(migration.id)) continue;

    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        migration.up(db);
        db.prepare('INSERT INTO schema_migrations(id) VALUES(?)').run(migration.id);
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }

    const problemas = db.prepare('PRAGMA foreign_key_check').all();
    if (problemas.length > 0) {
      throw new Error(`Falha na integridade referencial após ${migration.id}.`);
    }
  }
}

module.exports = {
  executarMigrations,
};
