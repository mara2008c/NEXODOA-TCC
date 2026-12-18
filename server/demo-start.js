require('dotenv').config();

const { spawn } = require('node:child_process');
const { caminhoBancoDemonstracao } = require('./demo-config');

const ambiente = {
  ...process.env,
  DEMO_ACCESS_ENABLED: 'true',
  DEMO_DATABASE_PATH: process.env.DEMO_DATABASE_PATH || caminhoBancoDemonstracao(),
  DEMO_API_PORT: '3002',
  APP_URL: 'http://127.0.0.1:4300',
  BOOTSTRAP_ADMIN_EMAIL: '',
  BOOTSTRAP_ADMIN_PASSWORD: '',
};
const processo = spawn(
  'npm',
  ['run', 'start:demo'],
  { env: ambiente, stdio: 'inherit', shell: process.platform === 'win32' },
);

processo.on('error', (erro) => {
  console.error('Não foi possível iniciar o ambiente TCC:', erro.message);
  process.exitCode = 1;
});
processo.on('exit', (codigo, sinal) => {
  process.exitCode = codigo ?? (sinal ? 1 : 0);
});

for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => processo.kill(sinal));
}