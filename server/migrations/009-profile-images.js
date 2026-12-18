const id = '009-profile-images';

function up(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(usuarios)').all().map(({ name }) => name));
  if (!columns.has('avatar_id')) db.exec('ALTER TABLE usuarios ADD COLUMN avatar_id TEXT');
  if (!columns.has('foto_url')) db.exec('ALTER TABLE usuarios ADD COLUMN foto_url TEXT');

  db.exec(`
    UPDATE usuarios
    SET avatar_id = CASE
      WHEN foto LIKE 'animal:%' OR foto LIKE 'human:%' THEN substr(foto, instr(foto, ':') + 1)
      ELSE COALESCE(avatar_id, 'cat')
    END,
    foto_url = CASE
      WHEN foto IS NOT NULL AND foto NOT LIKE 'animal:%' AND foto NOT LIKE 'human:%'
        THEN COALESCE(foto_url, foto)
      ELSE foto_url
    END,
    foto = NULL
  `);
}

module.exports = {
  id,
  up,
};