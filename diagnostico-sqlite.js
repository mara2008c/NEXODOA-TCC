const D = require('better-sqlite3');
const db = new D('nexodoa.db', { readonly: true, fileMustExist: true });
console.log('integridade=' + db.prepare('PRAGMA integrity_check').pluck().get());
const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((linha) => linha.name);
console.log('tabelas=' + tabelas.length);
for (const tabela of tabelas) {
  const nome = tabela.replaceAll('"', '""');
  console.log(tabela + '=' + db.prepare('SELECT COUNT(*) c FROM "' + nome + '"').get().c);
}
db.close();
