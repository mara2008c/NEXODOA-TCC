const path = require('path');
const {
  caminhoBancoDemonstracao,
  diretorioUploadsDemonstracao,
  diretorioEvidenciasDemonstracao,
} = require('./demo-config');

const raizProjeto = path.join(__dirname, '..');
const demoHabilitado = process.env.DEMO_ACCESS_ENABLED === 'true';
const bancoDemo = process.env.DEMO_DATABASE_PATH || caminhoBancoDemonstracao();

module.exports = {
  raizProjeto,
  banco: process.env.DATABASE_PATH || path.join(raizProjeto, 'nexodoa.db'),
  uploads: process.env.UPLOADS_PATH || (demoHabilitado
    ? diretorioUploadsDemonstracao(bancoDemo)
    : path.join(raizProjeto, 'public', 'uploads')),
  evidenciasModeracao: process.env.MODERATION_EVIDENCE_PATH || (demoHabilitado
    ? diretorioEvidenciasDemonstracao(bancoDemo)
    : path.join(raizProjeto, 'private', 'moderation-evidence')),
  cookieSessao: 'nexodoa_session',
  porta: Number(
    process.env.DEMO_ACCESS_ENABLED === 'true'
      ? process.env.DEMO_API_PORT || (process.env.NODE_ENV === 'production' ? process.env.PORT : 3002) || 3002
      : process.env.PORT || 3001,
  ),
};
