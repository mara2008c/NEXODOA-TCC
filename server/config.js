const path = require('path');

const raizProjeto = path.join(__dirname, '..');

module.exports = {
  raizProjeto,
  banco: process.env.DATABASE_PATH || path.join(raizProjeto, 'nexodoa.db'),
  uploads: path.join(raizProjeto, 'public', 'uploads'),
  cookieSessao: 'nexodoa_session',
  porta: Number(process.env.PORT || 3001),
};
