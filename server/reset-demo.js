require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { banco } = require('./config');
const {
  caminhoBancoDemonstracao,
  diretorioUploadsDemonstracao,
  diretorioEvidenciasDemonstracao,
} = require('./demo-config');

const demoPath = path.resolve(process.env.DEMO_DATABASE_PATH || caminhoBancoDemonstracao());
if (demoPath === path.resolve(banco)) {
  throw new Error('Reset recusado: o caminho demo corresponde ao banco normal.');
}
if (!fs.existsSync(demoPath)) {
  console.log('A base demonstrativa ainda não existe; nada para restaurar.');
  process.exit(0);
}

const db = new Database(demoPath, { readonly: true });
const marcador = db.prepare("SELECT id FROM demo_instancia WHERE id='nexodoa-tcc'").get();
db.close();
if (!marcador) {
  throw new Error('Reset recusado: o arquivo não está identificado como base demo do NexoDoa.');
}

for (const sufixo of ['', '-wal', '-shm']) {
  fs.rmSync(`${demoPath}${sufixo}`, { force: true });
}
fs.rmSync(diretorioUploadsDemonstracao(demoPath), { recursive: true, force: true });
fs.rmSync(diretorioEvidenciasDemonstracao(demoPath), { recursive: true, force: true });
console.log('Base demonstrativa removida. Inicie npm run demo para recriar os registros iniciais.');