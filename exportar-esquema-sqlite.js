const fs = require('node:fs');
const D = require('better-sqlite3');
const db = new D('nexodoa.db', { readonly: true, fileMustExist: true });
const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
const saida = [];
saida.push('INTEGRIDADE=' + db.prepare('PRAGMA integrity_check').pluck().get());
saida.push('TABELAS=' + tabelas.length);
for (const { name } of tabelas) {
  const segura = name.replaceAll('"', '""');
  const linhas = db.prepare('SELECT COUNT(*) c FROM "' + segura + '"').get().c;
  saida.push('\n## ' + name + ' [' + linhas + ']');
  const objeto = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(name);
  saida.push(objeto?.sql || '(sem SQL)');
  const indices = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL ORDER BY name").all(name);
  for (const indice of indices) saida.push(indice.sql + ';');
}
fs.writeFileSync('sqlite-esquema-inventario.txt', saida.join('\n') + '\n');
db.close();
