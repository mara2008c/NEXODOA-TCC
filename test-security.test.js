const test = require('node:test');
const assert = require('node:assert/strict');

const app = require('./server/app');

let servidor;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    servidor = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${servidor.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => servidor.close(resolve));
});

test('sessão pública retorna usuário nulo sem cookie', async () => {
  const resposta = await fetch(`${baseUrl}/api/auth/sessao`);
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();
  assert.equal(corpo.usuario, null);
});

test('login rejeita SQL-like sem alterar o usuário', async () => {
  const resposta = await fetch(`${baseUrl}/api/auth/entrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: "' OR 1=1 --", senha: 'qualquer' }),
  });
  assert.equal(resposta.status, 401);
  const corpo = await resposta.json();
  assert.equal(corpo.mensagem, 'E-mail ou senha inválidos.');
});

test('origem não autorizada é bloqueada em mutação', async () => {
  const resposta = await fetch(`${baseUrl}/api/auth/entrar`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://origem-invalida.exemplo',
    },
    body: JSON.stringify({ email: 'usuario@nexodoa.local', senha: 'Usuario123!' }),
  });
  assert.equal(resposta.status, 403);
});

test('endpoint administrativo rejeita acesso sem autenticação', async () => {
  const resposta = await fetch(`${baseUrl}/api/admin/resumo`);
  assert.equal(resposta.status, 401);
});

test('resposta inclui headers básicos de segurança', async () => {
  const resposta = await fetch(`${baseUrl}/api/auth/sessao`);
  assert.equal(resposta.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(resposta.headers.get('x-frame-options'), 'DENY');
  assert.equal(resposta.headers.get('referrer-policy'), 'no-referrer');
});
