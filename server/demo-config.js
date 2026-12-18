const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');

const raizProjeto = path.resolve(__dirname, '..');
const identificadorProjeto = crypto
  .createHash('sha256')
  .update(raizProjeto.toLowerCase())
  .digest('hex')
  .slice(0, 12);

function caminhoBancoDemonstracao() {
  return path.join(os.tmpdir(), `nexodoa-demo-tcc-${identificadorProjeto}.db`);
}

function diretorioUploadsDemonstracao(caminhoBanco = caminhoBancoDemonstracao()) {
  return `${path.resolve(caminhoBanco)}.uploads`;
}

function diretorioEvidenciasDemonstracao(caminhoBanco = caminhoBancoDemonstracao()) {
  return `${path.resolve(caminhoBanco)}.evidencias`;
}

module.exports = {
  caminhoBancoDemonstracao,
  diretorioUploadsDemonstracao,
  diretorioEvidenciasDemonstracao,
};