const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const databasePath = path.join(os.tmpdir(), `nexodoa-demo-${process.pid}-${crypto.randomUUID()}.db`);
const databasePrincipalPath = path.join(os.tmpdir(), `nexodoa-principal-${process.pid}-${crypto.randomUUID()}.db`);
process.env.DATABASE_PATH = databasePrincipalPath;
process.env.DEMO_DATABASE_PATH = databasePath;
process.env.DEMO_ACCESS_ENABLED = 'true';
process.env.APP_URL = 'http://localhost:4200';
process.env.NODE_ENV = 'test';
delete process.env.BOOTSTRAP_ADMIN_EMAIL;
delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
const { evidenciasModeracao, uploads } = require('./server/config');
for (const chave of [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'SUPPORT_EMAIL',
  'BOOTSTRAP_ADMIN_EMAIL',
  'BOOTSTRAP_ADMIN_PASSWORD',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_TEMPLATE_NAME',
]) {
  delete process.env[chave];
}

const app = require('./server/app');
const db = new Database(databasePath);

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
  db.close();
});

test('a base de demonstração contém apenas contas de demonstração predefinidas', () => {
  assert.equal(db.prepare("SELECT COUNT(*) total FROM usuarios WHERE demonstracao=1").get().total, 3);
  assert.equal(db.prepare("SELECT id FROM usuarios WHERE perfil='ADMIN' AND demonstracao=0").get(), undefined);
  assert.equal(fs.existsSync(databasePrincipalPath), false);
  assert.notEqual(uploads, path.join(__dirname, 'public', 'uploads'));
  assert.notEqual(evidenciasModeracao, path.join(__dirname, 'private', 'moderation-evidence'));

  const mesmoBanco = spawnSync(process.execPath, ['-e', "require('./server/app')"], {
    cwd: path.resolve(__dirname),
    env: {
      ...process.env,
      DEMO_ACCESS_ENABLED: 'true',
      DEMO_DATABASE_PATH: databasePrincipalPath,
    },
    encoding: 'utf8',
  });
  assert.notEqual(mesmoBanco.status, 0);
  assert.match(mesmoBanco.stderr, /A base demonstrativa não pode ser a mesma base/);
});

test('acesso demo autentica os três perfis, respeita permissões e encerra sessões', async () => {
  const disponibilidade = await fetch(`${baseUrl}/api/auth/demo`);
  assert.deepEqual(await disponibilidade.json(), { habilitado: true });

  for (const [perfil, perfilPersistido] of [
    ['ONG', 'ORGANIZACAO_RECEPTORA'],
    ['EMPRESA', 'EMPRESA_DOADORA'],
    ['ADMIN', 'ADMIN'],
  ]) {
    const resposta = await fetch(`${baseUrl}/api/auth/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ perfil }),
    });
    assert.equal(resposta.status, 200);
    const usuario = (await resposta.json()).usuario;
    assert.equal(usuario.perfil, perfilPersistido);
    assert.equal(usuario.demonstracao, true);
    assert.match(resposta.headers.get('set-cookie'), /HttpOnly/i);
    const cookie = resposta.headers.get('set-cookie').split(';')[0];

    const resumoAdmin = await fetch(`${baseUrl}/api/admin/resumo`, { headers: { Cookie: cookie } });
    assert.equal(resumoAdmin.status, perfil === 'ADMIN' ? 200 : 403);
    const doacoesDaEmpresa = await fetch(`${baseUrl}/api/doacoes/minhas`, { headers: { Cookie: cookie } });
    assert.equal(doacoesDaEmpresa.status, perfil === 'EMPRESA' ? 200 : 403);
    const interessesDaOng = await fetch(`${baseUrl}/api/empresas/meus-interesses`, { headers: { Cookie: cookie } });
    assert.equal(interessesDaOng.status, perfil === 'ONG' ? 200 : 403);
    const empresasAdministrativas = await fetch(`${baseUrl}/api/admin/empresas`, { headers: { Cookie: cookie } });
    assert.equal(empresasAdministrativas.status, perfil === 'ADMIN' ? 200 : 403);
    const atualizarUsuario = await fetch(`${baseUrl}/api/usuarios/me`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome: 'Nome alterado no ambiente demonstrativo', telefone: '11999999999' }),
    });
    assert.equal(atualizarUsuario.status, 200);
    assert.equal(db.prepare('SELECT nome FROM usuarios WHERE id=?').get(usuario.id).nome, 'Nome alterado no ambiente demonstrativo');

    const logout = await fetch(`${baseUrl}/api/auth/sair`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(logout.status, 200);
    const sessao = await fetch(`${baseUrl}/api/auth/sessao`, { headers: { Cookie: cookie } });
    assert.equal((await sessao.json()).usuario, null);
  }

  const papelLivre = await fetch(`${baseUrl}/api/auth/demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ perfil: 'ROOT' }),
  });
  assert.equal(papelLivre.status, 400);
  const contaDemo = db.prepare("SELECT id FROM usuarios WHERE email='demo.admin@nexodoa.local'").get();
  assert.ok(contaDemo);
  assert.equal(fs.existsSync(databasePrincipalPath), false);
});

test('itens salvos persistem por conta e não são compartilhados entre usuários', async () => {
  const iniciarDemo = async (perfil) => {
    const resposta = await fetch(`${baseUrl}/api/auth/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ perfil }),
    });
    assert.equal(resposta.status, 200);
    return resposta.headers.get('set-cookie').split(';')[0];
  };
  const naoAutenticado = await fetch(`${baseUrl}/api/salvos`);
  assert.equal(naoAutenticado.status, 401);

  const cookieEmpresa = await iniciarDemo('EMPRESA');
  const cookieOng = await iniciarDemo('ONG');
  const doacaoId = 'demo-tcc-doacao-01';
  const adicionar = await fetch(`${baseUrl}/api/salvos`, {
    method: 'POST',
    headers: { Cookie: cookieEmpresa, 'Content-Type': 'application/json' },
    body: JSON.stringify({ doacaoId }),
  });
  assert.equal(adicionar.status, 201);

  const duplicar = await fetch(`${baseUrl}/api/salvos`, {
    method: 'POST',
    headers: { Cookie: cookieEmpresa, 'Content-Type': 'application/json' },
    body: JSON.stringify({ doacaoId }),
  });
  assert.equal(duplicar.status, 200);
  const salvosEmpresa = await fetch(`${baseUrl}/api/salvos`, { headers: { Cookie: cookieEmpresa } });
  assert.deepEqual((await salvosEmpresa.json()).map(({ id }) => id), [doacaoId]);
  const salvosOng = await fetch(`${baseUrl}/api/salvos`, { headers: { Cookie: cookieOng } });
  assert.deepEqual(await salvosOng.json(), []);

  const inexistente = await fetch(`${baseUrl}/api/salvos`, {
    method: 'POST',
    headers: { Cookie: cookieEmpresa, 'Content-Type': 'application/json' },
    body: JSON.stringify({ doacaoId: 'nao-existe' }),
  });
  assert.equal(inexistente.status, 404);

  const remover = await fetch(`${baseUrl}/api/salvos/${doacaoId}`, {
    method: 'DELETE',
    headers: { Cookie: cookieEmpresa },
  });
  assert.equal(remover.status, 204);
  const listaAtualizada = await fetch(`${baseUrl}/api/salvos`, { headers: { Cookie: cookieEmpresa } });
  assert.deepEqual(await listaAtualizada.json(), []);
});

test('mensagens reutilizam as conversas autorizadas das solicitações', async () => {
  const iniciarDemo = async (perfil) => {
    const resposta = await fetch(`${baseUrl}/api/auth/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ perfil }),
    });
    assert.equal(resposta.status, 200);
    return resposta.headers.get('set-cookie').split(';')[0];
  };
  const ongCookie = await iniciarDemo('ONG');
  const empresaCookie = await iniciarDemo('EMPRESA');
  const solicitacaoId = crypto.randomUUID();
  db.prepare(`INSERT INTO solicitacoes(
    id,doacao_id,solicitante_org_id,quantidade,mensagem,situacao,quantidade_solicitada,atualizada_em
  ) VALUES(?,'demo-tcc-doacao-01','demo-tcc-ong-org','1','Solicitação de teste','PENDENTE',1,CURRENT_TIMESTAMP)`)
    .run(solicitacaoId);

  try {
    const listaOng = await fetch(`${baseUrl}/api/solicitacoes`, { headers: { Cookie: ongCookie } });
    const listaEmpresa = await fetch(`${baseUrl}/api/solicitacoes`, { headers: { Cookie: empresaCookie } });
    assert.ok((await listaOng.json()).some(({ id }) => id === solicitacaoId));
    assert.ok((await listaEmpresa.json()).some(({ id }) => id === solicitacaoId));

    for (const [cookie, mensagem] of [
      [ongCookie, 'Mensagem enviada pela ONG'],
      [empresaCookie, 'Resposta da empresa'],
    ]) {
      const resposta = await fetch(`${baseUrl}/api/solicitacoes/${solicitacaoId}/mensagens`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mensagem }),
      });
      assert.equal(resposta.status, 201);
    }

    const historico = await fetch(`${baseUrl}/api/solicitacoes/${solicitacaoId}/mensagens`, {
      headers: { Cookie: ongCookie },
    });
    assert.deepEqual((await historico.json()).map(({ mensagem }) => mensagem), [
      'Mensagem enviada pela ONG',
      'Resposta da empresa',
    ]);
  } finally {
    db.prepare('DELETE FROM mensagens_solicitacao WHERE solicitacao_id=?').run(solicitacaoId);
    db.prepare('DELETE FROM solicitacoes WHERE id=?').run(solicitacaoId);
  }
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
  assert.equal(resposta.status, 404);
  const corpo = await resposta.json();
  assert.equal(corpo.codigo, 'CONTA_INEXISTENTE');
});

test('origem não autorizada é bloqueada em mutação', async () => {
  const resposta = await fetch(`${baseUrl}/api/auth/entrar`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://origem-invalida.exemplo',
    },
    body: JSON.stringify({ email: 'bloqueado@example.invalid', senha: 'senha-de-teste' }),
  });
  assert.equal(resposta.status, 403);
});

test('contas demonstrativas preexistentes não autenticam em produção', async () => {
  const id = `fixture-${process.pid}`;
  const email = 'admin@nexodoa.local';
  const senha = 'senha-de-teste-nao-reutilizavel';
  db.prepare('INSERT INTO usuarios(id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(id, 'Fixture de teste', email, bcrypt.hashSync(senha, 10), 'ADMIN', '', 1, 0, 1);
  const nodeEnvAnterior = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const resposta = await fetch(`${baseUrl}/api/auth/entrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, senha }),
    });
    assert.equal(resposta.status, 404);
    assert.equal((await resposta.json()).codigo, 'CONTA_INEXISTENTE');
  } finally {
    process.env.NODE_ENV = nodeEnvAnterior;
    db.prepare('DELETE FROM usuarios WHERE id=?').run(id);
  }
});

test('preferências corrompidas falham sem aplicar valores padrão permissivos', async () => {
  const usuarioId = `prefs-invalid-${process.pid}`;
  const sessao = `sessao-prefs-invalid-${process.pid}`;
  db.prepare(`INSERT INTO usuarios(
    id,nome,email,senha_hash,perfil,email_verificado,bloqueado,aceitou_termos
  ) VALUES(?,?,?,?,?,1,0,1)`).run(
    usuarioId,
    'Fixture de preferências',
    `prefs-invalid-${process.pid}@example.org`,
    bcrypt.hashSync('senha-de-fixture', 4),
    'EMPRESA_DOADORA',
  );
  db.prepare('INSERT INTO sessoes(token,usuario_id,expira_em) VALUES(?,?,?)')
    .run(sessao, usuarioId, new Date(Date.now() + 60_000).toISOString());
  db.prepare('INSERT INTO preferencias_usuario(usuario_id,configuracoes_json) VALUES(?,?)')
    .run(usuarioId, '{json inválido');
  try {
    const resposta = await fetch(`${baseUrl}/api/usuarios/me/preferencias`, {
      headers: { Cookie: `nexodoa_session=${sessao}` },
    });
    assert.equal(resposta.status, 500);
    assert.equal((await resposta.json()).codigo, 'PREFERENCIAS_INVALIDAS');
  } finally {
    db.prepare('DELETE FROM preferencias_usuario WHERE usuario_id=?').run(usuarioId);
    db.prepare('DELETE FROM sessoes WHERE token=?').run(sessao);
    db.prepare('DELETE FROM usuarios WHERE id=?').run(usuarioId);
  }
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

test('cadastro exige envio de e-mail e login só é liberado após confirmação', async () => {
  const emailFalhaConfig = `sem-smtp-${process.pid}@example.org`;
  const cadastroSemSmtp = await fetch(`${baseUrl}/api/auth/cadastrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tipo: 'ORGANIZACAO_RECEPTORA',
      email: emailFalhaConfig,
      senha: ' SenhaForte123 ',
      telefone: '11999999999',
      aceitouTermos: true,
      nome: 'Organização de Teste',
    }),
  });
  assert.equal(cadastroSemSmtp.status, 503);
  const erroSemSmtp = await cadastroSemSmtp.json();
  assert.equal(erroSemSmtp.codigo, 'EMAIL_NAO_CONFIGURADO');
  assert.equal(erroSemSmtp.contaPendente, true);
  const contaSemSmtp = db.prepare('SELECT id,email_verificado FROM usuarios WHERE email=?').get(emailFalhaConfig);
  assert.ok(contaSemSmtp);
  assert.equal(contaSemSmtp.email_verificado, 0);
  assert.equal(db.prepare('SELECT COUNT(*) total FROM tokens_verificacao_email WHERE usuario_id=?').get(contaSemSmtp.id).total, 1);

  const emailFalhaEnvio = `smtp-falha-${process.pid}@example.org`;
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '1';
  process.env.SMTP_USER = 'test';
  process.env.SMTP_PASS = 'test';
  process.env.SMTP_FROM = 'NexoDoa <no-reply@example.org>';
  const cadastroFalhaSmtp = await fetch(`${baseUrl}/api/auth/cadastrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tipo: 'ORGANIZACAO_RECEPTORA',
      email: emailFalhaEnvio,
      senha: 'SenhaForte123',
      telefone: '11999999999',
      aceitouTermos: true,
      nome: 'Cadastro com SMTP indisponível',
    }),
  });
  assert.equal(cadastroFalhaSmtp.status, 503);
  const erroCadastroSmtp = await cadastroFalhaSmtp.json();
  assert.equal(erroCadastroSmtp.codigo, 'FALHA_ENVIO_EMAIL');
  assert.equal(erroCadastroSmtp.contaPendente, true);
  const contaPendenteSmtp = db.prepare('SELECT id,email_verificado FROM usuarios WHERE email=?').get(emailFalhaEnvio);
  assert.ok(contaPendenteSmtp);
  assert.equal(contaPendenteSmtp.email_verificado, 0);
  assert.ok(db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(contaPendenteSmtp.id));
  assert.equal(db.prepare('SELECT COUNT(*) total FROM tokens_verificacao_email WHERE usuario_id=?').get(contaPendenteSmtp.id).total, 1);
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.SMTP_FROM;

  const email = `verificacao-${process.pid}@example.org`;
  const usuarioId = crypto.randomUUID();
  const organizacaoId = crypto.randomUUID();
  db.prepare(`INSERT INTO usuarios(
    id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos
  ) VALUES(?,?,?,?,?,?,0,0,1)`).run(
    usuarioId,
    'Organização de Teste',
    email,
    bcrypt.hashSync(' SenhaForte123 ', 10),
    'ORGANIZACAO_RECEPTORA',
    '11999999999',
  );
  db.prepare(`INSERT INTO organizacoes(
    id,usuario_id,tipo,razao_social,cnpj,responsavel,endereco,cidade,estado,descricao,ativa
  ) VALUES(?,?,'ONG',?,'','','','','','',1)`).run(
    organizacaoId,
    usuarioId,
    'Organização de Teste',
  );
  db.prepare('INSERT INTO preferencias_notificacao(organizacao_id,ativo) VALUES(?,1)').run(organizacaoId);

  const cadastroDuplicado = await fetch(`${baseUrl}/api/auth/cadastrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tipo: 'ORGANIZACAO_RECEPTORA',
      email,
      senha: 'OutraSenha123',
      telefone: '11999999999',
      aceitouTermos: true,
      nome: 'Organização Duplicada',
    }),
  });
  assert.equal(cadastroDuplicado.status, 409);
  assert.equal((await cadastroDuplicado.json()).codigo, 'EMAIL_NAO_VERIFICADO');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE email=?').get(email).n, 1);

  const entrar = (senha = ' SenhaForte123 ') => fetch(`${baseUrl}/api/auth/entrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha }),
  });
  const loginPendente = await entrar();
  assert.equal(loginPendente.status, 403);
  assert.equal((await loginPendente.json()).codigo, 'EMAIL_NAO_VERIFICADO');
  const senhaErrada = await entrar('SenhaForte123');
  assert.equal(senhaErrada.status, 401);
  assert.equal((await senhaErrada.json()).codigo, 'SENHA_INCORRETA');

  const tokenAnteriorTeste = crypto.createHash('sha256').update('token-anterior-teste').digest('hex');
  db.prepare('INSERT INTO tokens_verificacao_email(token_hash,usuario_id,expira_em) VALUES(?,?,?)')
    .run(tokenAnteriorTeste, usuarioId, new Date(Date.now() + 60_000).toISOString());
  const tokenAnterior = db.prepare('SELECT token_hash FROM tokens_verificacao_email WHERE usuario_id=?')
    .get(usuarioId).token_hash;
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '1';
  process.env.SMTP_USER = 'test';
  process.env.SMTP_PASS = 'test';
  process.env.SMTP_FROM = 'NexoDoa <no-reply@example.org>';
  const reenvio = await fetch(`${baseUrl}/api/auth/reenviar-verificacao`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(reenvio.status, 503);
  assert.equal((await reenvio.json()).codigo, 'FALHA_ENVIO_EMAIL');
  assert.equal(db.prepare('SELECT token_hash FROM tokens_verificacao_email WHERE usuario_id=?')
    .get(usuarioId).token_hash, tokenAnterior);
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.SMTP_FROM;

  const perfil = db.prepare(`
    SELECT u.id, o.usuario_id FROM usuarios u
    JOIN organizacoes o ON o.usuario_id=u.id WHERE u.email=?
  `).get(email);
  assert.ok(perfil);
  assert.equal(perfil.usuario_id, perfil.id);
  const inserirToken = db.prepare(
    'INSERT INTO tokens_verificacao_email(token_hash,usuario_id,expira_em) VALUES(?,?,?)',
  );
  db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=?').run(usuarioId);
  const tokenExpirado = 'token-expirado-de-teste';
  inserirToken.run(
    crypto.createHash('sha256').update(tokenExpirado).digest('hex'),
    usuarioId,
    new Date(Date.now() - 1000).toISOString(),
  );
  const expirado = await fetch(`${baseUrl}/api/auth/verificar-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: tokenExpirado }),
  });
  assert.equal(expirado.status, 400);
  assert.equal((await expirado.clone().json()).codigo, 'LINK_EXPIRADO');

  db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=?').run(usuarioId);
  const tokenValido = 'token-valido-de-teste';
  inserirToken.run(
    crypto.createHash('sha256').update(tokenValido).digest('hex'),
    usuarioId,
    new Date(Date.now() + 60_000).toISOString(),
  );
  const verificar = (token) => fetch(`${baseUrl}/api/auth/verificar-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  assert.equal((await verificar(tokenValido)).status, 200);
  assert.equal((await verificar(tokenValido)).status, 200);
  assert.equal((await db.prepare('SELECT email_verificado FROM usuarios WHERE id=?').get(usuarioId)).email_verificado, 1);

  const loginConfirmado = await entrar();
  assert.equal(loginConfirmado.status, 200);
  assert.match(loginConfirmado.headers.get('set-cookie'), /nexodoa_session=/);

  const emailFalhaPerfil = `perfil-invalido-${process.pid}@example.org`;
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '1';
  process.env.SMTP_USER = 'test';
  process.env.SMTP_PASS = 'test';
  process.env.SMTP_FROM = 'NexoDoa <no-reply@example.org>';
  db.exec(`
    CREATE TRIGGER falhar_perfil_teste
    BEFORE INSERT ON preferencias_notificacao
    WHEN EXISTS (
      SELECT 1 FROM organizacoes o
      JOIN usuarios u ON u.id=o.usuario_id
      WHERE o.id=NEW.organizacao_id AND u.email='${emailFalhaPerfil}'
    )
    BEGIN
      SELECT RAISE(ABORT, 'falha de perfil simulada no teste');
    END
  `);
  const falhaPerfil = await fetch(`${baseUrl}/api/auth/cadastrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tipo: 'ORGANIZACAO_RECEPTORA',
      email: emailFalhaPerfil,
      senha: 'SenhaForte123',
      telefone: '11999999999',
      aceitouTermos: true,
      nome: 'Perfil com Falha',
    }),
  });
  assert.equal(falhaPerfil.status, 500);
  assert.equal((await falhaPerfil.json()).codigo, 'FALHA_CRIACAO_PERFIL');
  assert.equal(db.prepare('SELECT id FROM usuarios WHERE email=?').get(emailFalhaPerfil), undefined);
  assert.equal(db.prepare('SELECT id FROM organizacoes WHERE razao_social=?').get('Perfil com Falha'), undefined);
  db.exec('DROP TRIGGER falhar_perfil_teste');
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.SMTP_FROM;

  const emailsRecebidos = [];
  const smtpLocal = net.createServer((conexao) => {
    let buffer = '';
    let recebendoMensagem = false;
    conexao.write('220 localhost ESMTP test\r\n');
    conexao.on('data', (dados) => {
      buffer += dados.toString('utf8');
      while (true) {
        if (recebendoMensagem) {
          const fim = buffer.indexOf('\r\n.\r\n');
          if (fim < 0) break;
          emailsRecebidos.push(buffer.slice(0, fim));
          buffer = buffer.slice(fim + 5);
          recebendoMensagem = false;
          conexao.write('250 mensagem aceita\r\n');
          continue;
        }
        const fimLinha = buffer.indexOf('\r\n');
        if (fimLinha < 0) break;
        const comando = buffer.slice(0, fimLinha);
        buffer = buffer.slice(fimLinha + 2);
        if (/^(EHLO|HELO)/i.test(comando)) {
          conexao.write('250-localhost\r\n250-AUTH PLAIN\r\n250 SIZE 5242880\r\n');
        } else if (/^AUTH PLAIN/i.test(comando)) {
          conexao.write('235 autenticado\r\n');
        } else if (/^MAIL FROM/i.test(comando) || /^RCPT TO/i.test(comando)) {
          conexao.write('250 ok\r\n');
        } else if (/^DATA/i.test(comando)) {
          recebendoMensagem = true;
          conexao.write('354 envie a mensagem\r\n');
        } else if (/^QUIT/i.test(comando)) {
          conexao.write('221 encerrando\r\n');
          conexao.end();
        } else {
          conexao.write('250 ok\r\n');
        }
      }
    });
  });
  await new Promise((resolve) => smtpLocal.listen(0, '127.0.0.1', resolve));
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(smtpLocal.address().port);
  process.env.SMTP_USER = 'teste';
  process.env.SMTP_PASS = 'teste';
  process.env.SMTP_FROM = 'NexoDoa <no-reply@example.org>';
  const contaNova = `cadastro-avatar-${process.pid}@example.org`;
  try {
    const cadastroComSmtp = await fetch(`${baseUrl}/api/auth/cadastrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tipo: 'ORGANIZACAO_RECEPTORA',
        email: contaNova,
        senha: 'SenhaForte123',
        telefone: '11999999999',
        aceitouTermos: true,
        nome: 'Cadastro com avatar padrão',
      }),
    });
    assert.equal(cadastroComSmtp.status, 201);
    assert.equal(db.prepare('SELECT avatar_id FROM usuarios WHERE email=?').get(contaNova).avatar_id, 'cat');
    assert.equal(db.prepare('SELECT email_verificado FROM usuarios WHERE email=?').get(contaNova).email_verificado, 0);
    const mensagemEmail = emailsRecebidos.find((conteudo) => conteudo.includes(contaNova));
    assert.ok(mensagemEmail, 'o SMTP de teste deve receber a mensagem endereçada à conta');
    const codigoEmail = mensagemEmail.replace(/=\r?\n/g, '').match(/NexoDoa:\s*(\d{6})/)?.[1];
    assert.ok(codigoEmail, 'a mensagem deve conter um código NexoDoa de seis dígitos');
    const confirmar = (codigo) => fetch(`${baseUrl}/api/auth/verificar-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: contaNova, codigo }),
    });
    const codigoErrado = await confirmar(codigoEmail === '000000' ? '000001' : '000000');
    assert.equal(codigoErrado.status, 400);
    assert.equal((await codigoErrado.json()).codigo, 'CODIGO_INVALIDO');
    assert.equal(db.prepare('SELECT email_verificado FROM usuarios WHERE email=?').get(contaNova).email_verificado, 0);
    const codigoCorreto = await confirmar(codigoEmail);
    assert.equal(codigoCorreto.status, 200);
    assert.equal((await codigoCorreto.json()).codigo, 'EMAIL_CONFIRMADO');
    assert.equal(db.prepare('SELECT email_verificado FROM usuarios WHERE email=?').get(contaNova).email_verificado, 1);
    const repetirCodigo = await confirmar(codigoEmail);
    assert.equal(repetirCodigo.status, 200);
    assert.equal((await repetirCodigo.json()).codigo, 'EMAIL_JA_CONFIRMADO');
    const loginAposCodigo = await fetch(`${baseUrl}/api/auth/entrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: contaNova, senha: 'SenhaForte123' }),
    });
    assert.equal(loginAposCodigo.status, 200);
  } finally {
    await new Promise((resolve) => smtpLocal.close(resolve));
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_FROM;
  }

  const contaInexistente = await fetch(`${baseUrl}/api/auth/entrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `ausente-${process.pid}@example.org`, senha: 'qualquerSenha' }),
  });
  assert.equal(contaInexistente.status, 404);
});

test('denúncia, investigação, banimento, recurso independente e exclusão própria', async () => {
  const inserirUsuario = (id, nome, email, perfil, senha) => {
    db.prepare(`INSERT INTO usuarios(
      id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos
    ) VALUES(?,?,?,?,?,'',1,0,1)`).run(id, nome, email, bcrypt.hashSync(senha, 4), perfil);
  };
  const inserirOrganizacao = (id, usuarioId, nome, tipo) => {
    db.prepare(`INSERT INTO organizacoes(
      id,usuario_id,tipo,razao_social,cnpj,responsavel,endereco,cidade,estado,descricao,ativa
    ) VALUES(?,?,?,?,'','','','','','',1)`).run(id, usuarioId, tipo, nome);
  };
  const inserirSessao = (usuarioId) => {
    const token = crypto.randomUUID();
    db.prepare('INSERT INTO sessoes(token,usuario_id,expira_em) VALUES(?,?,?)')
      .run(token, usuarioId, new Date(Date.now() + 60_000).toISOString());
    return `nexodoa_session=${token}`;
  };
  const reporterId = crypto.randomUUID();
  const targetId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  const secondAdminId = crypto.randomUUID();
  const reporterOrg = crypto.randomUUID();
  const targetOrg = crypto.randomUUID();
  const donationId = crypto.randomUUID();
  inserirUsuario(reporterId, 'Denunciante Teste', `reporter-${process.pid}@example.org`, 'ORGANIZACAO_RECEPTORA', 'Reporter123!');
  inserirUsuario(targetId, 'Usuário Reportado', `target-${process.pid}@example.org`, 'EMPRESA_DOADORA', 'Target123!');
  inserirUsuario(adminId, 'Moderador Teste', `admin-${process.pid}@example.org`, 'ADMIN', 'FixtureModerador-24!xyz');
  inserirUsuario(secondAdminId, 'Revisor Teste', `reviewer-${process.pid}@example.org`, 'ADMIN', 'Reviewer123!');
  inserirOrganizacao(reporterOrg, reporterId, 'ONG Denunciante', 'ONG');
  inserirOrganizacao(targetOrg, targetId, 'Empresa Reportada', 'EMPRESA');
  db.prepare(`INSERT INTO doacoes(id,organizacao_id,categoria_id,titulo,descricao,quantidade,conservacao,cidade,estado,situacao)
    VALUES(?,?,'cat-1',?,'','1','NOVO','','','DISPONIVEL')`)
    .run(donationId, targetOrg, 'Doação de teste para denúncia');
  const reporterCookie = inserirSessao(reporterId);
  const targetCookie = inserirSessao(targetId);
  const adminCookie = inserirSessao(adminId);
  const reviewerCookie = inserirSessao(secondAdminId);
  let evidenciaArquivo = null;

  try {
    const formulario = new FormData();
    formulario.append('categoria', 'VIOLENCIA_FISICA');
    formulario.append('descricao', 'Relato de teste detalhado para validar análise administrativa e preservação de evidência.');
    formulario.append('ocorridoEm', new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
    formulario.append('evidencias', new Blob(['evidencia de teste'], { type: 'text/plain' }), 'relato.txt');
    const respostaDenuncia = await fetch(`${baseUrl}/api/doacoes/${donationId}/denuncias-usuario`, {
      method: 'POST',
      headers: { Cookie: reporterCookie },
      body: formulario,
    });

    assert.equal(respostaDenuncia.status, 201);
    const denuncia = await respostaDenuncia.json();

    const semAcessoAdmin = await fetch(`${baseUrl}/api/admin/moderacao/denuncias`, {
      headers: { Cookie: reporterCookie },
    });
    assert.equal(semAcessoAdmin.status, 403);

    const listaAdmin = await fetch(`${baseUrl}/api/admin/moderacao/denuncias`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(listaAdmin.status, 200);
    assert.equal((await listaAdmin.json()).find((item) => item.id === denuncia.id).denunciante.email, `reporter-${process.pid}@example.org`);

    const detalheResposta = await fetch(`${baseUrl}/api/admin/moderacao/denuncias/${denuncia.id}`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(detalheResposta.status, 200);
    const detalhe = await detalheResposta.json();
    assert.equal(detalhe.evidencias.length, 1);
    evidenciaArquivo = db.prepare('SELECT arquivo_nome FROM denuncias_evidencias WHERE id=?')
      .get(detalhe.evidencias[0].id).arquivo_nome;
    const download = await fetch(`${baseUrl}${detalhe.evidencias[0].url}`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /attachment/);
    assert.equal(await download.text(), 'evidencia de teste');
    const downloadNegado = await fetch(`${baseUrl}${detalhe.evidencias[0].url}`, {
      headers: { Cookie: reporterCookie },
    });
    assert.equal(downloadNegado.status, 403);

    const preservar = await fetch(`${baseUrl}/api/admin/moderacao/evidencias/${detalhe.evidencias[0].id}/preservacao`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ preservar: true, motivo: 'Preservação legal simulada para teste.' }),
    });
    assert.equal(preservar.status, 200);
    assert.equal(db.prepare('SELECT preservacao_legal FROM denuncias_evidencias WHERE id=?')
      .get(detalhe.evidencias[0].id).preservacao_legal, 1);
    const encerrarPreservacao = await fetch(`${baseUrl}/api/admin/moderacao/evidencias/${detalhe.evidencias[0].id}/preservacao`, {
      method: 'PATCH',
      headers: { Cookie: reviewerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ preservar: false, motivo: 'Retenção legal liberada no teste.' }),
    });
    assert.equal(encerrarPreservacao.status, 200);
    assert.ok(db.prepare('SELECT retencao_ate FROM denuncias_evidencias WHERE id=?')
      .get(detalhe.evidencias[0].id).retencao_ate);

    const confirmar = await fetch(`${baseUrl}/api/admin/moderacao/denuncias/${denuncia.id}`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ situacao: 'CONFIRMADA', decisao: 'Evidência analisada e relato confirmado para este teste.' }),
    });
    assert.equal(confirmar.status, 200);
    const penalidadeResposta = await fetch(`${baseUrl}/api/admin/moderacao/penalidades`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        usuarioId: targetId,
        tipo: 'BANIMENTO_DEFINITIVO',
        categoria: 'VIOLENCIA_FISICA',
        motivo: 'Banimento de teste após análise confirmada.',
        denunciaId: denuncia.id,
        duracaoHoras: null,
        observacoes: 'Teste automatizado de integração.',
      }),
    });
    assert.equal(penalidadeResposta.status, 201);
    const penalidade = await penalidadeResposta.json();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessoes WHERE usuario_id=?').get(targetId).n, 0);

    const loginBanido = await fetch(`${baseUrl}/api/auth/entrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `target-${process.pid}@example.org`, senha: 'Target123!' }),
    });
    assert.equal(loginBanido.status, 403);
    assert.equal((await loginBanido.json()).codigo, 'CONTA_BANIDA');

    const recursoResposta = await fetch(`${baseUrl}/api/moderacao/recursos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `target-${process.pid}@example.org`,
        senha: 'Target123!',
        informacao: 'Solicito revisão desta medida por meio das informações adicionais de teste.',
      }),
    });
    assert.equal(recursoResposta.status, 201);
    const recurso = await recursoResposta.json();
    const mesmoAdmin = await fetch(`${baseUrl}/api/admin/moderacao/recursos/${recurso.id}`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decisao: 'REMOVER_PENALIDADE', motivo: 'Tentativa de revisão pelo próprio administrador.' }),
    });
    assert.equal(mesmoAdmin.status, 409);

    const revisao = await fetch(`${baseUrl}/api/admin/moderacao/recursos/${recurso.id}`, {
      method: 'PATCH',
      headers: { Cookie: reviewerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decisao: 'REMOVER_PENALIDADE', motivo: 'Revisão independente aprovada no teste.' }),
    });
    assert.equal(revisao.status, 200);
    assert.equal((await revisao.json()).situacao, 'REMOVIDA');
    assert.equal(db.prepare('SELECT situacao FROM moderacao_penalidades WHERE id=?').get(penalidade.id).situacao, 'REMOVIDA');

    const consultaRecurso = await fetch(`${baseUrl}/api/moderacao/recursos/${recurso.id}/consulta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: recurso.token }),
    });
    assert.equal(consultaRecurso.status, 200);
    assert.equal((await consultaRecurso.json()).situacao, 'REMOVIDA');
    const consultaRecursoInvalida = await fetch(`${baseUrl}/api/moderacao/recursos/${recurso.id}/consulta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'token-incorreto' }),
    });
    assert.equal(consultaRecursoInvalida.status, 404);

    const loginLiberado = await fetch(`${baseUrl}/api/auth/entrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `target-${process.pid}@example.org`, senha: 'Target123!' }),
    });
    assert.equal(loginLiberado.status, 200);
    const targetCookieAposRecurso = loginLiberado.headers.get('set-cookie').split(';')[0];

    const restricao = await fetch(`${baseUrl}/api/admin/moderacao/penalidades`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        usuarioId: targetId,
        tipo: 'RESTRICAO_TEMPORARIA',
        categoria: 'VIOLENCIA_FISICA',
        motivo: 'Restrição temporária de teste após confirmação.',
        denunciaId: denuncia.id,
        duracaoHoras: 24,
      }),
    });
    assert.equal(restricao.status, 201);
    const alteracaoRestrita = await fetch(`${baseUrl}/api/usuarios/me/avatar`, {
      method: 'PATCH',
      headers: { Cookie: targetCookieAposRecurso, 'Content-Type': 'application/json' },
      body: JSON.stringify({ animal: 'valor-inválido' }),
    });
    assert.equal(alteracaoRestrita.status, 403);
    assert.equal((await alteracaoRestrita.json()).codigo, 'CONTA_RESTRITA');
    const removerRestricao = await fetch(`${baseUrl}/api/admin/moderacao/penalidades/${(await restricao.json()).id}/remover`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ motivo: 'Restrição removida no teste de integração.' }),
    });
    assert.equal(removerRestricao.status, 200);
    const alteracaoLiberada = await fetch(`${baseUrl}/api/usuarios/me/avatar`, {
      method: 'PATCH',
      headers: { Cookie: targetCookieAposRecurso, 'Content-Type': 'application/json' },
      body: JSON.stringify({ animal: 'valor-inválido' }),
    });
    assert.equal(alteracaoLiberada.status, 400);

    const suspensao = await fetch(`${baseUrl}/api/admin/moderacao/penalidades`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        usuarioId: targetId,
        tipo: 'SUSPENSAO_TEMPORARIA',
        categoria: 'VIOLENCIA_FISICA',
        motivo: 'Suspensão temporária de teste após confirmação.',
        denunciaId: denuncia.id,
        duracaoHoras: 24,
      }),
    });
    assert.equal(suspensao.status, 201);
    const loginSuspenso = await fetch(`${baseUrl}/api/auth/entrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `target-${process.pid}@example.org`, senha: 'Target123!' }),
    });
    assert.equal(loginSuspenso.status, 403);
    assert.equal((await loginSuspenso.json()).codigo, 'CONTA_SUSPENSA');
    const removerSuspensao = await fetch(`${baseUrl}/api/admin/moderacao/penalidades/${(await suspensao.json()).id}/remover`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ motivo: 'Suspensão removida no teste de integração.' }),
    });
    assert.equal(removerSuspensao.status, 200);
    const loginAposSuspensao = await fetch(`${baseUrl}/api/auth/entrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `target-${process.pid}@example.org`, senha: 'Target123!' }),
    });
    assert.equal(loginAposSuspensao.status, 200);

    const auditoria = await fetch(`${baseUrl}/api/admin/moderacao/auditoria`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(auditoria.status, 200);
    assert.ok((await auditoria.json()).some((evento) => evento.acao === 'RECURSO_DEFERIDO'));

    const apagarArquivo = path.join(evidenciasModeracao, evidenciaArquivo);
    if (fs.existsSync(apagarArquivo)) fs.unlinkSync(apagarArquivo);
    evidenciaArquivo = null;

    const ownUserId = crypto.randomUUID();
    const ownOrgId = crypto.randomUUID();
    inserirUsuario(ownUserId, 'Conta Para Excluir', `delete-${process.pid}@example.org`, 'ORGANIZACAO_RECEPTORA', 'Delete123!');
    inserirOrganizacao(ownOrgId, ownUserId, 'ONG Para Excluir', 'ONG');
    const ownCookie = inserirSessao(ownUserId);
    const excluirOutro = await fetch(`${baseUrl}/api/usuarios/${targetId}`, {
      method: 'DELETE',
      headers: { Cookie: ownCookie },
    });
    assert.equal(excluirOutro.status, 404);
    const excluirPropria = await fetch(`${baseUrl}/api/usuarios/me`, {
      method: 'DELETE',
      headers: { Cookie: ownCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ senha: 'Delete123!' }),
    });
    assert.equal(excluirPropria.status, 204);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessoes WHERE usuario_id=?').get(ownUserId).n, 0);
    const contaAnonimizada = db.prepare('SELECT email,excluido_em FROM usuarios WHERE id=?').get(ownUserId);
    assert.ok(contaAnonimizada.excluido_em);
    assert.match(contaAnonimizada.email, /@deleted\.invalid$/);
  } finally {
    if (evidenciaArquivo) {
      const arquivo = path.join(evidenciasModeracao, evidenciaArquivo);
      if (fs.existsSync(arquivo)) fs.unlinkSync(arquivo);
    }
    db.prepare('DELETE FROM sessoes WHERE usuario_id IN (?,?,?,?)')
      .run(reporterId, targetId, adminId, secondAdminId);
  }
});

test('preferências pessoais persistem, respeitam canais disponíveis e protegem sessões', async () => {
  const usuarioId = crypto.randomUUID();
  const organizacaoId = crypto.randomUUID();
  const email = `configuracoes-${process.pid}@example.org`;
  const senha = 'Settings123!';
  db.prepare(`INSERT INTO usuarios(
    id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos
  ) VALUES(?,?,?,?,?,'11999999999',1,0,1)`).run(
    usuarioId,
    'Usuário de Configurações',
    email,
    bcrypt.hashSync(senha, 4),
    'ORGANIZACAO_RECEPTORA',
  );
  db.prepare(`INSERT INTO organizacoes(
    id,usuario_id,tipo,razao_social,cnpj,responsavel,endereco,cidade,estado,descricao,ativa
  ) VALUES(?,?,'ONG',?,'','','','','','',1)`).run(
    organizacaoId,
    usuarioId,
    'ONG de Configurações',
  );

  const tokenAtual = crypto.randomUUID();
  const tokenOutraSessao = crypto.randomUUID();
  const expiraEm = new Date(Date.now() + 60_000).toISOString();
  db.prepare('INSERT INTO sessoes(token,usuario_id,expira_em) VALUES(?,?,?)')
    .run(tokenAtual, usuarioId, expiraEm);
  db.prepare('INSERT INTO sessoes(token,usuario_id,expira_em) VALUES(?,?,?)')
    .run(tokenOutraSessao, usuarioId, expiraEm);
  const cookie = `nexodoa_session=${tokenAtual}`;
  const cabecalhos = { Cookie: cookie, 'Content-Type': 'application/json' };

  const semAutenticacao = await fetch(`${baseUrl}/api/usuarios/me/preferencias`);
  assert.equal(semAutenticacao.status, 401);

  const preferenciasIniciais = await fetch(`${baseUrl}/api/usuarios/me/preferencias`, {
    headers: { Cookie: cookie },
  });
  assert.equal(preferenciasIniciais.status, 200);
  const iniciais = (await preferenciasIniciais.json()).configuracoes;
  const configuracoes = {
    ...iniciais,
    notificacoes: {
      ...iniciais.notificacoes,
      canais: { email: false, whatsapp: false, plataforma: true },
      categorias: {
        ...iniciais.notificacoes.categorias,
        atualizacoesPublicacoes: {
          ...iniciais.notificacoes.categorias.atualizacoesPublicacoes,
          email: false,
        },
      },
    },
    acessibilidade: {
      tamanhoFonte: 'maior',
      altoContraste: true,
      reduzirAnimacoes: true,
      legibilidade: true,
    },
    aparencia: { tema: 'claro' },
    privacidade: { compartilharTelefone: false },
    gerais: { lembrarCategoria: true, categoriaInicial: 'acessibilidade' },
  };
  const salvar = await fetch(`${baseUrl}/api/usuarios/me/preferencias`, {
    method: 'PUT',
    headers: cabecalhos,
    body: JSON.stringify({ configuracoes }),
  });
  assert.equal(salvar.status, 200);

  const persistidas = await fetch(`${baseUrl}/api/usuarios/me/preferencias`, {
    headers: { Cookie: cookie },
  });
  assert.equal(persistidas.status, 200);
  const armazenadas = (await persistidas.json()).configuracoes;
  assert.equal(armazenadas.aparencia.tema, 'claro');
  assert.equal(armazenadas.acessibilidade.altoContraste, true);
  assert.equal(armazenadas.acessibilidade.tamanhoFonte, 'maior');
  assert.equal(armazenadas.privacidade.compartilharTelefone, false);
  assert.equal(armazenadas.notificacoes.canais.email, false);
  assert.equal(armazenadas.notificacoes.canais.plataforma, true);
  assert.equal(armazenadas.notificacoes.categorias.atualizacoesPublicacoes.email, false);
  const canaisLegados = db.prepare(`SELECT ativo,email_ativo,interna_ativa,whatsapp_ativo
    FROM preferencias_notificacao WHERE organizacao_id=?`).get(organizacaoId);
  assert.deepEqual(canaisLegados, {
    ativo: 1,
    email_ativo: 0,
    interna_ativa: 1,
    whatsapp_ativo: 0,
  });
  assert.ok(db.prepare('SELECT atualizado_em FROM preferencias_usuario WHERE usuario_id=?')
    .get(usuarioId).atualizado_em);

  const whatsappIndisponivel = await fetch(`${baseUrl}/api/usuarios/me/preferencias`, {
    method: 'PUT',
    headers: cabecalhos,
    body: JSON.stringify({
      configuracoes: {
        ...armazenadas,
        notificacoes: {
          ...armazenadas.notificacoes,
          canais: { ...armazenadas.notificacoes.canais, whatsapp: true },
        },
      },
    }),
  });
  assert.equal(whatsappIndisponivel.status, 503);
  assert.equal((await whatsappIndisponivel.json()).codigo, 'WHATSAPP_NAO_CONFIGURADO');

  const sessao = await fetch(`${baseUrl}/api/usuarios/me/sessoes`, {
    headers: { Cookie: cookie },
  });
  assert.equal((await sessao.json()).outrasSessoes, 1);
  const revogar = await fetch(`${baseUrl}/api/usuarios/me/sessoes/outras`, {
    method: 'DELETE',
    headers: { Cookie: cookie },
  });
  assert.equal((await revogar.json()).sessoesRevogadas, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessoes WHERE usuario_id=?').get(usuarioId).n, 1);
  assert.equal(db.prepare('SELECT token FROM sessoes WHERE usuario_id=?').get(usuarioId).token, tokenAtual);

  const senhaIncorreta = await fetch(`${baseUrl}/api/usuarios/me/alteracao-email`, {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify({ email: `novo-${process.pid}@example.org`, senha: 'senha-errada' }),
  });
  assert.equal(senhaIncorreta.status, 401);
  const emailSemSmtp = await fetch(`${baseUrl}/api/usuarios/me/alteracao-email`, {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify({ email: `novo-${process.pid}@example.org`, senha }),
  });
  assert.equal(emailSemSmtp.status, 503);
  assert.equal((await emailSemSmtp.json()).codigo, 'EMAIL_NAO_CONFIGURADO');
  assert.equal(db.prepare('SELECT email FROM usuarios WHERE id=?').get(usuarioId).email, email);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tokens_alteracao_email WHERE usuario_id=?')
    .get(usuarioId).n, 0);

  const suporteIndisponivel = await fetch(`${baseUrl}/api/suporte`, {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify({
      assunto: 'Solicitação de teste',
      descricao: 'Esta solicitação testa o tratamento do canal de suporte indisponível.',
    }),
  });
  assert.equal(suporteIndisponivel.status, 503);
  assert.equal((await suporteIndisponivel.json()).codigo, 'SUPORTE_NAO_CONFIGURADO');
});

test('avatar de animal é autorizado, persistido e devolvido após novo login', async () => {
  const usuarioId = crypto.randomUUID();
  const outroUsuarioId = crypto.randomUUID();
  const email = `avatar-${process.pid}@example.org`;
  const senha = 'Animal123!';
  const inserirUsuario = (id, endereco) => db.prepare(`INSERT INTO usuarios(
    id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos
  ) VALUES(?,?,?,?,'EMPRESA_DOADORA','',1,0,1)`)
    .run(id, 'Usuário de Avatar', endereco, bcrypt.hashSync(senha, 4));
  inserirUsuario(usuarioId, email);
  inserirUsuario(outroUsuarioId, `outro-avatar-${process.pid}@example.org`);

  const semAutenticacao = await fetch(`${baseUrl}/api/usuarios/me/avatar`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ animal: 'lion' }),
  });
  assert.equal(semAutenticacao.status, 401);

  const entrar = async () => {
    const resposta = await fetch(`${baseUrl}/api/auth/entrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, senha }),
    });
    assert.equal(resposta.status, 200);
    return resposta.headers.get('set-cookie').split(';')[0];
  };
  const cookie = await entrar();
  const sessaoInicial = await fetch(`${baseUrl}/api/auth/sessao`, {
    headers: { Cookie: cookie },
  });
  assert.equal((await sessaoInicial.json()).usuario.foto, 'animal:cat');

  for (const animal of [
    ...require('@avatar-generator/style-animals').ANIMALS,
    'lion',
    'tiger',
    'owl',
    'koala',
    'penguin',
    'raccoon',
    'deer',
    'hedgehog',
    'giraffe',
    'unicorn',
    'butterfly',
  ]) {
    const resposta = await fetch(`${baseUrl}/api/usuarios/me/avatar`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ animal }),
    });
    assert.equal(resposta.status, 200);
    await resposta.json();
  }
  for (const prefixo of ['f', 'm']) {
    for (let numero = 1; numero <= 28; numero += 1) {
      const avatarId = `${prefixo}-${String(numero).padStart(2, '0')}`;
      const resposta = await fetch(`${baseUrl}/api/usuarios/me/avatar`, {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatarId }),
      });
      assert.equal(resposta.status, 200);
      await resposta.json();
    }
  }

  const salvar = await fetch(`${baseUrl}/api/usuarios/me/avatar`, {
    method: 'PATCH',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ animal: 'lion', usuarioId: outroUsuarioId }),
  });
  assert.equal(salvar.status, 200);
  assert.equal((await salvar.json()).usuario.foto, 'animal:lion');
  assert.equal(db.prepare('SELECT avatar_id FROM usuarios WHERE id=?').get(usuarioId).avatar_id, 'lion');
  assert.equal(db.prepare('SELECT avatar_id FROM usuarios WHERE id=?').get(outroUsuarioId).avatar_id, null);

  const sessao = await fetch(`${baseUrl}/api/auth/sessao`, {
    headers: { Cookie: cookie },
  });
  assert.equal((await sessao.json()).usuario.foto, 'animal:lion');

  const salvarHumano = await fetch(`${baseUrl}/api/usuarios/me/avatar`, {
    method: 'PATCH',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatarId: 'f-01', usuarioId: outroUsuarioId }),
  });
  assert.equal(salvarHumano.status, 200);
  assert.equal((await salvarHumano.json()).usuario.foto, 'human:f-01');
  assert.equal(db.prepare('SELECT avatar_id FROM usuarios WHERE id=?').get(outroUsuarioId).avatar_id, null);

  const avatarInvalido = await fetch(`${baseUrl}/api/usuarios/me/avatar`, {
    method: 'PATCH',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ animal: 'unknown-animal' }),
  });
  assert.equal(avatarInvalido.status, 400);
  assert.equal(db.prepare('SELECT avatar_id FROM usuarios WHERE id=?').get(usuarioId).avatar_id, 'f-01');

  const dadosFoto = new FormData();
  dadosFoto.append(
    'foto',
    new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=', 'base64')], {
      type: 'image/png',
    }),
    'perfil.png',
  );
  const enviarFoto = await fetch(`${baseUrl}/api/usuarios/me/foto`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: dadosFoto,
  });
  assert.equal(enviarFoto.status, 200);
  const perfilComFoto = (await enviarFoto.json()).usuario;
  assert.equal(perfilComFoto.avatarId, 'f-01');
  assert.equal(perfilComFoto.tipoImagem, 'foto');
  assert.match(perfilComFoto.fotoUrl, /^\/api\/uploads\//);
  assert.equal(db.prepare('SELECT avatar_id FROM usuarios WHERE id=?').get(usuarioId).avatar_id, 'f-01');

  const fotoDisponivel = await fetch(`${baseUrl}${perfilComFoto.fotoUrl}`);
  assert.equal(fotoDisponivel.status, 200);
  assert.equal(fotoDisponivel.headers.get('content-type'), 'image/png');

  await fetch(`${baseUrl}/api/auth/sair`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const cookieAposFoto = await entrar();
  const sessaoComFoto = await fetch(`${baseUrl}/api/auth/sessao`, {
    headers: { Cookie: cookieAposFoto },
  });
  const perfilPersistido = (await sessaoComFoto.json()).usuario;
  assert.equal(perfilPersistido.fotoUrl, perfilComFoto.fotoUrl);
  assert.equal(perfilPersistido.avatarId, 'f-01');
  assert.equal(perfilPersistido.tipoImagem, 'foto');

  const removerFoto = await fetch(`${baseUrl}/api/usuarios/me/foto`, {
    method: 'DELETE',
    headers: { Cookie: cookieAposFoto },
  });
  assert.equal(removerFoto.status, 200);
  const perfilSemFoto = (await removerFoto.json()).usuario;
  assert.equal(perfilSemFoto.fotoUrl, null);
  assert.equal(perfilSemFoto.avatarId, 'f-01');
  assert.equal(perfilSemFoto.foto, 'human:f-01');
  assert.equal(perfilSemFoto.tipoImagem, 'avatar');

  const logout = await fetch(`${baseUrl}/api/auth/sair`, {
    method: 'POST',
    headers: { Cookie: cookieAposFoto, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(logout.status, 200);
  const cookieNovaSessao = await entrar();
  const sessaoAposLogin = await fetch(`${baseUrl}/api/auth/sessao`, {
    headers: { Cookie: cookieNovaSessao },
  });
  assert.equal((await sessaoAposLogin.json()).usuario.foto, 'human:f-01');
});

test('migração separa avatares e fotos preservando perfis antigos', () => {
  const banco = new Database(':memory:');
  banco.exec('CREATE TABLE usuarios(id TEXT PRIMARY KEY, foto TEXT)');
  banco.prepare('INSERT INTO usuarios(id,foto) VALUES(?,?)').run('animal', 'animal:lion');
  banco.prepare('INSERT INTO usuarios(id,foto) VALUES(?,?)').run('humano', 'human:m-01');
  banco.prepare('INSERT INTO usuarios(id,foto) VALUES(?,?)').run('foto', '/api/uploads/antiga.png');
  banco.prepare('INSERT INTO usuarios(id,foto) VALUES(?,?)').run('vazio', null);

  require('./server/migrations/009-profile-images').up(banco);

  assert.deepEqual(banco.prepare('SELECT avatar_id,foto_url,foto FROM usuarios WHERE id=?').get('animal'), {
    avatar_id: 'lion', foto_url: null, foto: null,
  });
  assert.deepEqual(banco.prepare('SELECT avatar_id,foto_url,foto FROM usuarios WHERE id=?').get('humano'), {
    avatar_id: 'm-01', foto_url: null, foto: null,
  });
  assert.deepEqual(banco.prepare('SELECT avatar_id,foto_url,foto FROM usuarios WHERE id=?').get('foto'), {
    avatar_id: 'cat', foto_url: '/api/uploads/antiga.png', foto: null,
  });
  assert.equal(banco.prepare('SELECT avatar_id FROM usuarios WHERE id=?').get('vazio').avatar_id, 'cat');
  banco.close();
});
