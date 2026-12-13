const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const nodemailer = require('nodemailer');
const { ANIMALS } = require('@avatar-generator/style-animals');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { criarBanco } = require('./database');
const { uploads, cookieSessao, raizProjeto } = require('./config');
const {
  enviarVerificacaoEmail,
  enviarRecuperacaoSenha,
} = require('./email');
const { criarLimitador, chaveRequisicao } = require('./rate-limit');

const app = express();
const COOKIE = cookieSessao;
const uploadsDir = uploads;
fs.mkdirSync(uploadsDir, { recursive: true });

const origensPermitidas = new Set([
  'http://127.0.0.1:4200',
  'http://localhost:4200',
  ...(process.env.APP_URL ? [process.env.APP_URL] : []),
]);

app.use(cors({
  credentials: true,
  origin(origin, callback) {
    if (!origin || origensPermitidas.has(origin)) return callback(null, true);
    return callback(null, false);
  },
}));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
    if (!origensPermitidas.has(req.headers.origin)) {
      return res.status(403).json({ mensagem: 'Origem não autorizada.' });
    }
  }
  next();
});
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use('/api/uploads', express.static(uploadsDir));

const db = criarBanco();

const limiteLoginIp = criarLimitador({ db, janelaMs: 15 * 60e3, maximo: 20 });
const limiteLoginEmail = criarLimitador({ db, janelaMs: 15 * 60e3, maximo: 5 });
const limiteCadastroIp = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 5 });
const limiteRecuperacaoIp = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 10 });
const limiteRecuperacaoEmail = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 5 });
const limiteVerificacaoIp = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 10 });
const limiteVerificacaoEmail = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 5 });

db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  senha_hash TEXT NOT NULL,
  perfil TEXT NOT NULL CHECK(perfil IN (
    'EMPRESA_DOADORA',
    'ORGANIZACAO_RECEPTORA',
    'ADMIN'
  )),
  telefone TEXT NOT NULL DEFAULT '',
  foto TEXT,
  email_verificado INTEGER NOT NULL DEFAULT 0,
  bloqueado INTEGER NOT NULL DEFAULT 0,
  aceitou_termos INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS organizacoes (
  id TEXT PRIMARY KEY,
  usuario_id TEXT UNIQUE NOT NULL,
  tipo TEXT NOT NULL CHECK(tipo IN ('EMPRESA','ONG')),
  razao_social TEXT NOT NULL,
  cnpj TEXT NOT NULL,
  responsavel TEXT NOT NULL DEFAULT '',
  endereco TEXT NOT NULL DEFAULT '',
  cidade TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT '',
  descricao TEXT NOT NULL DEFAULT '',
  ativa INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS categorias (
  id TEXT PRIMARY KEY,
  nome TEXT UNIQUE NOT NULL,
  descricao TEXT,
  ativa INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS doacoes (
  id TEXT PRIMARY KEY,
  organizacao_id TEXT NOT NULL,
  categoria_id TEXT NOT NULL,
  titulo TEXT NOT NULL,
  descricao TEXT NOT NULL,
  quantidade TEXT NOT NULL,
  conservacao TEXT NOT NULL CHECK(conservacao IN ('NOVO','USADO')),
  cidade TEXT NOT NULL,
  estado TEXT NOT NULL,
  situacao TEXT NOT NULL DEFAULT 'DISPONIVEL',
  publicada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_em TEXT,
  FOREIGN KEY(organizacao_id) REFERENCES organizacoes(id) ON DELETE CASCADE,
  FOREIGN KEY(categoria_id) REFERENCES categorias(id)
);
CREATE TABLE IF NOT EXISTS imagens_doacoes (
  id TEXT PRIMARY KEY,
  doacao_id TEXT NOT NULL,
  url TEXT NOT NULL,
  tipo_mime TEXT NOT NULL,
  ordem INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(doacao_id) REFERENCES doacoes(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS interesses (
  organizacao_id TEXT NOT NULL,
  categoria_id TEXT NOT NULL,
  PRIMARY KEY(organizacao_id,categoria_id),
  FOREIGN KEY(organizacao_id) REFERENCES organizacoes(id) ON DELETE CASCADE,
  FOREIGN KEY(categoria_id) REFERENCES categorias(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS preferencias_notificacao (
  organizacao_id TEXT PRIMARY KEY,
  ativo INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY(organizacao_id) REFERENCES organizacoes(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS solicitacoes (
  id TEXT PRIMARY KEY,
  doacao_id TEXT NOT NULL,
  solicitante_org_id TEXT NOT NULL,
  quantidade TEXT NOT NULL,
  mensagem TEXT NOT NULL DEFAULT '',
  situacao TEXT NOT NULL DEFAULT 'PENDENTE',
  criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(doacao_id) REFERENCES doacoes(id) ON DELETE CASCADE,
  FOREIGN KEY(solicitante_org_id) REFERENCES organizacoes(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS notificacoes (
  id TEXT PRIMARY KEY,
  organizacao_id TEXT,
  doacao_id TEXT,
  destinatario_email TEXT NOT NULL,
  tentativa INTEGER NOT NULL DEFAULT 1,
  resultado TEXT NOT NULL CHECK(resultado IN ('PENDENTE','SUCESSO','FALHA')),
  erro TEXT,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(organizacao_id) REFERENCES organizacoes(id) ON DELETE SET NULL,
  FOREIGN KEY(doacao_id) REFERENCES doacoes(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS historico_doacoes (
  id TEXT PRIMARY KEY,
  doacao_id TEXT,
  usuario_id TEXT,
  acao TEXT NOT NULL,
  detalhes TEXT,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS logs_administrativos (
  id TEXT PRIMARY KEY,
  administrador_id TEXT,
  acao TEXT NOT NULL,
  detalhes TEXT,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS denuncias (
  id TEXT PRIMARY KEY,
  autor_id TEXT NOT NULL,
  doacao_id TEXT NOT NULL,
  motivo TEXT NOT NULL,
  descricao TEXT,
  situacao TEXT NOT NULL DEFAULT 'ABERTA',
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(autor_id) REFERENCES usuarios(id),
  FOREIGN KEY(doacao_id) REFERENCES doacoes(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL,
  expira_em TEXT NOT NULL,
  FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS tokens_recuperacao (
  token TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL,
  expira_em TEXT NOT NULL,
  FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
);
`);

try {
  db.prepare('ALTER TABLE usuarios ADD COLUMN foto TEXT').run();
} catch (_) {}

const categoriasPadrao = [
  'Informática e Tecnologia',
  'Móveis e Escritório',
  'Alimentos',
  'Roupas e Vestuário',
  'Livros e Materiais Escolares',
  'Materiais de Construção',
  'Equipamentos',
  'Outros',
];

const insertCategoria = db.prepare('INSERT OR IGNORE INTO categorias(id,nome,descricao,ativa) VALUES(?,?,NULL,1)');
for (let i = 0; i < categoriasPadrao.length; i++) insertCategoria.run(`cat-${i + 1}`, categoriasPadrao[i]);

if (!db.prepare("SELECT id FROM usuarios WHERE perfil='ADMIN' LIMIT 1").get()) {
  db.prepare('INSERT INTO usuarios(id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(crypto.randomUUID(), 'Administrador Nexodoa', 'admin@nexodoa.local', bcrypt.hashSync('Admin123!', 10), 'ADMIN', '', 1, 0, 1);
}

if (!db.prepare("SELECT id FROM usuarios WHERE email='usuario@nexodoa.local'").get()) {
  const usuarioId = crypto.randomUUID();
  db.prepare('INSERT INTO usuarios(id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(usuarioId, 'Usuário Demonstrativo', 'usuario@nexodoa.local', bcrypt.hashSync('Usuario123!', 10), 'EMPRESA_DOADORA', '', 1, 0, 1);
  db.prepare('INSERT INTO organizacoes(id,usuario_id,tipo,razao_social,cnpj,responsavel,endereco,cidade,estado,descricao,ativa) VALUES(?,?,?,?,?,?,?,?,?,?,1)')
    .run(crypto.randomUUID(), usuarioId, 'EMPRESA', 'Empresa Demonstrativa', '00000000000000', 'Usuário Demonstrativo', '', '', '', 'Conta criada para demonstração do NexoDoa.');
}

function uid() { return crypto.randomUUID(); }
function agora() { return new Date().toISOString(); }
function texto(valor, limite = 500) { return typeof valor === 'string' ? valor.trim().slice(0, limite) : ''; }
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}
function tokenSeguro() {
  return crypto.randomBytes(32).toString('hex');
}
function limitar(req, res, limitador, identificador) {
  const resultado = limitador(chaveRequisicao(req, identificador));
  if (resultado.permitido) return false;
  res.set('Retry-After', String(Math.ceil(resultado.aguardarMs / 1000)));
  res.status(429).json({
    mensagem: 'Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.',
  });
  return true;
}
function usuarioPublico(usuario) {
  return usuario ? { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil, telefone: usuario.telefone, foto: usuario.foto || null } : null;
}
function usuarioDaSessao(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  const usuario = db.prepare(`SELECT u.* FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token=? AND s.expira_em>?`).get(token, agora());
  return usuario && !usuario.bloqueado ? usuario : null;
}
function requer(perfis) {
  return (req, res, next) => {
    const usuario = usuarioDaSessao(req);
    if (!usuario) return res.status(401).json({ mensagem: 'Faça login para continuar.' });
    if (perfis && !perfis.includes(usuario.perfil)) return res.status(403).json({ mensagem: 'Você não possui permissão para esta operação.' });
    req.usuario = usuario;
    next();
  };
}

async function enviarEmail({ destinatario, nome, doacao, publicador, organizacaoId }) {
  const configurado = process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS;
  const tentativa = db.prepare('SELECT COALESCE(MAX(tentativa),0)+1 n FROM notificacoes WHERE doacao_id=? AND destinatario_email=?').get(doacao.id, destinatario).n;
  let resultado = 'FALHA';
  let erro = 'Credenciais SMTP não configuradas. Configure o arquivo .env.';

  if (configurado) {
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      });
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: destinatario,
        subject: 'Nova doação disponível no Nexodoa!',
        html: `<div style="font-family:Arial;background:#050805;color:#fff;padding:24px"><h1 style="color:#00ff66">Nexodoa</h1><p>Olá, ${nome}!</p><p>Uma nova doação corresponde aos interesses da sua organização.</p><h2>${doacao.titulo}</h2><p>Categoria: ${doacao.categoria}<br>Quantidade: ${doacao.quantidade}<br>Publicado por: ${publicador}<br>Localização: ${doacao.cidade}/${doacao.estado}</p><a href="${process.env.APP_URL || 'http://127.0.0.1:4200'}/doacoes" style="display:inline-block;background:#00ff66;color:#050805;padding:12px;border-radius:6px;text-decoration:none">Visualizar doação no Nexodoa</a></div>`,
      });
      resultado = 'SUCESSO';
      erro = null;
    } catch (falha) {
      resultado = 'FALHA';
      erro = String(falha.message || falha).slice(0, 500);
    }
  }

  db.prepare('INSERT INTO notificacoes(id,organizacao_id,doacao_id,destinatario_email,tentativa,resultado,erro) VALUES(?,?,?,?,?,?,?)')
    .run(uid(), organizacaoId, doacao.id, destinatario, tentativa, resultado, erro);
  return resultado === 'SUCESSO';
}

async function enviarWhatsApp({ destinatario, doacao }) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const template = process.env.WHATSAPP_TEMPLATE_NAME;
  const apiVersion = process.env.WHATSAPP_API_VERSION || 'v22.0';

  if (!token || !phoneNumberId || !template) {
    throw new Error('Integração WhatsApp não configurada ou template não aprovado.');
  }

  const resposta = await fetch(
    `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destinatario,
        type: 'template',
        template: {
          name: template,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'pt_BR' },
          components: [{
            type: 'body',
            parameters: [
              { type: 'text', text: doacao.titulo.slice(0, 60) },
              { type: 'text', text: doacao.quantidade.slice(0, 60) },
              { type: 'text', text: doacao.cidade || '' },
            ],
          }],
        },
      }),
    },
  );

  if (!resposta.ok) {
    const corpo = await resposta.text();
    throw new Error(`WhatsApp API ${resposta.status}: ${corpo.slice(0, 300)}`);
  }
}

async function notificarInteresses(doacaoId) {
  const doacao = db.prepare(`SELECT d.*,c.nome categoria,o.razao_social publicador,o.id organizacao_publicadora
    FROM doacoes d JOIN categorias c ON c.id=d.categoria_id JOIN organizacoes o ON o.id=d.organizacao_id
    WHERE d.id=?`).get(doacaoId);
  if (!doacao) return { enviadas: 0, falhas: 0 };

  const destinatarios = db.prepare(`SELECT DISTINCT u.id,u.nome,u.email,o.id organizacao_id
    FROM interesses i JOIN organizacoes o ON o.id=i.organizacao_id JOIN usuarios u ON u.id=o.usuario_id
    LEFT JOIN preferencias_notificacao p ON p.organizacao_id=o.id
    WHERE i.categoria_id=? AND o.id<>? AND o.ativa=1 AND u.bloqueado=0 AND u.email_verificado=1
      AND COALESCE(p.ativo,1)=1`).all(doacao.categoria_id, doacao.organizacao_publicadora);

  let enviadas = 0;
  let falhas = 0;
  for (const destinatario of destinatarios) {
    const preferencia = db.prepare('SELECT * FROM preferencias_notificacao WHERE organizacao_id=?').get(destinatario.organizacao_id);

    if (!preferencia || preferencia.email_ativo !== 0) {
      const jaRegistrada = db.prepare("SELECT id FROM notificacoes WHERE doacao_id=? AND destinatario_email=? AND canal='EMAIL' LIMIT 1").get(doacaoId, destinatario.email);
      if (!jaRegistrada) {
        const sucesso = await enviarEmail({ destinatario: destinatario.email, nome: destinatario.nome, doacao, publicador: doacao.publicador, organizacaoId: destinatario.organizacao_id });
        if (sucesso) enviadas++; else falhas++;
      }
    }

    if (!preferencia || preferencia.interna_ativa !== 0) {
      const jaInterna = db.prepare('SELECT id FROM notificacoes_internas WHERE doacao_id=? AND organizacao_id=? LIMIT 1').get(doacaoId, destinatario.organizacao_id);
      if (!jaInterna) {
        db.prepare('INSERT INTO notificacoes_internas(id,organizacao_id,doacao_id,titulo,mensagem) VALUES(?,?,?,?,?)')
          .run(uid(), destinatario.organizacao_id, doacaoId, doacao.titulo, `Nova doação em ${doacao.categoria}: ${doacao.quantidade} em ${doacao.cidade}/${doacao.estado}.`);
        enviadas++;
      }
    }

    if (preferencia?.whatsapp_ativo === 1 && preferencia.whatsapp_consentimento === 1 && preferencia.whatsapp_numero) {
      const numero = preferencia.whatsapp_numero.replace(/\D/g, '');
      const jaWhatsapp = db.prepare("SELECT id FROM notificacoes WHERE doacao_id=? AND destinatario_email=? AND canal='WHATSAPP' LIMIT 1").get(doacaoId, numero);
      if (!jaWhatsapp) {
        const tentativa = db.prepare("SELECT COALESCE(MAX(tentativa),0)+1 n FROM notificacoes WHERE doacao_id=? AND canal='WHATSAPP'").get(doacaoId).n;
        try {
          await enviarWhatsApp({ destinatario: numero, doacao });
          db.prepare('INSERT INTO notificacoes(id,organizacao_id,doacao_id,destinatario_email,tentativa,resultado,erro,canal) VALUES(?,?,?,?,?,?,?,?)')
            .run(uid(), destinatario.organizacao_id, doacaoId, numero, tentativa, 'SUCESSO', null, 'WHATSAPP');
          enviadas++;
        } catch (falha) {
          db.prepare('INSERT INTO notificacoes(id,organizacao_id,doacao_id,destinatario_email,tentativa,resultado,erro,canal) VALUES(?,?,?,?,?,?,?,?)')
            .run(uid(), destinatario.organizacao_id, doacaoId, numero, tentativa, 'FALHA', String(falha.message || falha).slice(0, 500), 'WHATSAPP');
          falhas++;
        }
      }
    }
  }
  return { enviadas, falhas };
}

app.post('/api/auth/cadastrar', async (req, res) => {
  if (limitar(req, res, limiteCadastroIp, 'cadastro')) return;

  const corpo = req.body || {};
  const tipo =
    corpo.tipo === 'EMPRESA_DOADORA' || corpo.tipo === 'EMPRESA'
      ? 'EMPRESA_DOADORA'
      : corpo.tipo === 'ORGANIZACAO_RECEPTORA' || corpo.tipo === 'ONG'
        ? 'ORGANIZACAO_RECEPTORA'
        : null;
  if (!tipo) return res.status(400).json({ mensagem: 'Selecione um tipo de conta válido.' });
  const perfil = tipo;
  const email = texto(corpo.email, 160).toLowerCase();
  const senha = texto(corpo.senha, 200);
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ mensagem: 'Informe um e-mail válido.' });
  if (senha.length < 8) return res.status(400).json({ mensagem: 'A senha deve ter pelo menos 8 caracteres.' });
  if (corpo.aceitouTermos !== true) return res.status(400).json({ mensagem: 'É necessário aceitar os termos de uso.' });
  if (db.prepare('SELECT id FROM usuarios WHERE email=?').get(email)) return res.status(409).json({ mensagem: 'Já existe uma conta com este e-mail.' });

  const usuarioId = uid();
  const organizacaoId = uid();
  const nome = tipo === 'EMPRESA_DOADORA' ? texto(corpo.razaoSocial, 160) : texto(corpo.nome, 160);
  if (!nome) return res.status(400).json({ mensagem: 'Informe o nome da organização.' });

  db.transaction(() => {
    db.prepare('INSERT INTO usuarios(id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(usuarioId, nome, email, bcrypt.hashSync(senha, 10), perfil, texto(corpo.telefone, 30), 0, 0, 1);
    db.prepare(`INSERT INTO organizacoes(id,usuario_id,tipo,razao_social,cnpj,responsavel,endereco,cidade,estado,descricao,ativa)
      VALUES(?,?,?,?,?,?,?,?,?,?,1)`).run(organizacaoId, usuarioId, tipo === 'EMPRESA_DOADORA' ? 'EMPRESA' : 'ONG', nome,
      texto(corpo.cnpj || corpo.identificacao, 24), texto(corpo.responsavel, 120), texto(corpo.endereco, 200),
      texto(corpo.cidade, 80), texto(corpo.estado, 2).toUpperCase(), texto(corpo.descricao, 1000));
    db.prepare('INSERT INTO preferencias_notificacao(organizacao_id,ativo) VALUES(?,1)').run(organizacaoId);
  })();

  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=?').get(usuarioId);
  const sessao = uid();
  db.prepare('INSERT INTO sessoes(token,usuario_id,expira_em) VALUES(?,?,?)').run(sessao, usuarioId, new Date(Date.now() + 7 * 864e5).toISOString());
  res.cookie(COOKIE, sessao, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 864e5 });

  const tokenVerificacao = tokenSeguro();
  db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=?').run(usuarioId);
  db.prepare('INSERT INTO tokens_verificacao_email(token_hash,usuario_id,expira_em) VALUES(?,?,?)')
    .run(hashToken(tokenVerificacao), usuarioId, new Date(Date.now() + 24 * 3600e3).toISOString());

  let verificacaoEmailEnviada = false;
  try {
    await enviarVerificacaoEmail({
      destinatario: email,
      nome,
      token: tokenVerificacao,
    });
    verificacaoEmailEnviada = true;
  } catch (falha) {
    console.error('Falha ao enviar verificação de e-mail:', falha.message || falha);
  }

  res.status(201).json({
    usuario: usuarioPublico(usuario),
    verificacaoEmailEnviada,
  });
});

app.post('/api/auth/entrar', (req, res) => {
  const corpo = req.body || {};
  const email = texto(corpo.email, 160).toLowerCase();
  if (limitar(req, res, limiteLoginIp, 'login-ip')) return;
  if (limitar(req, res, limiteLoginEmail, `login:${email}`)) return;

  const usuario = db.prepare('SELECT * FROM usuarios WHERE email=?').get(email);
  const senha = typeof corpo.senha === 'string' ? corpo.senha : '';
  if (!usuario || !bcrypt.compareSync(senha, usuario.senha_hash)) return res.status(401).json({ mensagem: 'E-mail ou senha inválidos.' });
  if (usuario.bloqueado) return res.status(403).json({ mensagem: 'Esta conta está bloqueada.' });
  const token = uid();
  db.prepare('INSERT INTO sessoes(token,usuario_id,expira_em) VALUES(?,?,?)').run(token, usuario.id, new Date(Date.now() + 7 * 864e5).toISOString());
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 864e5 });
  res.json({ usuario: usuarioPublico(usuario) });
});

app.patch('/api/usuarios/me/avatar', requer(), (req, res) => {
  const animal = texto(req.body.animal, 40);
  if (!ANIMALS.includes(animal)) return res.status(400).json({ mensagem: 'Selecione um animal válido.' });
  db.prepare('UPDATE usuarios SET foto=? WHERE id=?').run(`animal:${animal}`, req.usuario.id);
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.usuario.id);
  res.json({ usuario: usuarioPublico(usuario) });
});

app.patch('/api/usuarios/me', requer(), (req, res) => {
  const nome = texto(req.body.nome, 160);
  const telefone = texto(req.body.telefone, 30);
  if (nome.length < 2) return res.status(400).json({ mensagem: 'Informe um nome válido.' });
  if (!telefone) return res.status(400).json({ mensagem: 'Informe um telefone.' });
  db.prepare('UPDATE usuarios SET nome=?,telefone=? WHERE id=?').run(nome, telefone, req.usuario.id);
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.usuario.id);
  res.json({ usuario: usuarioPublico(usuario) });
});

app.patch('/api/usuarios/me/senha', requer(), (req, res) => {
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.usuario.id);
  const senhaAtual = typeof req.body.senhaAtual === 'string' ? req.body.senhaAtual : '';
  const novaSenha = typeof req.body.novaSenha === 'string' ? req.body.novaSenha : '';

  if (!bcrypt.compareSync(senhaAtual, usuario.senha_hash)) {
    return res.status(400).json({ mensagem: 'A senha atual está incorreta.' });
  }
  if (novaSenha.length < 8) {
    return res.status(400).json({ mensagem: 'A nova senha deve ter pelo menos 8 caracteres.' });
  }
  if (bcrypt.compareSync(novaSenha, usuario.senha_hash)) {
    return res.status(400).json({ mensagem: 'A nova senha deve ser diferente da atual.' });
  }

  db.transaction(() => {
    db.prepare('UPDATE usuarios SET senha_hash=? WHERE id=?').run(bcrypt.hashSync(novaSenha, 10), usuario.id);
    db.prepare('DELETE FROM sessoes WHERE usuario_id=? AND token<>?').run(usuario.id, req.cookies?.[COOKIE]);
  })();

  res.json({ mensagem: 'Senha atualizada.' });
});

app.post('/api/auth/sair', requer(), (req, res) => {
  db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(req.usuario.id);
  res.clearCookie(COOKIE);
  res.json({});
});
app.get('/api/auth/sessao', (req, res) => res.json({ usuario: usuarioPublico(usuarioDaSessao(req)) }));

app.post('/api/auth/solicitar-recuperacao', async (req, res) => {
  const corpo = req.body || {};
  const email = texto(corpo.email, 160).toLowerCase();
  if (limitar(req, res, limiteRecuperacaoIp, 'recuperacao-ip')) return;
  if (limitar(req, res, limiteRecuperacaoEmail, `recuperacao:${email}`)) return;

  const usuario = db.prepare('SELECT * FROM usuarios WHERE email=?').get(email);
  if (usuario) {
    const token = tokenSeguro();
    db.transaction(() => {
      db.prepare('DELETE FROM tokens_recuperacao WHERE usuario_id=?').run(usuario.id);
      db.prepare('INSERT INTO tokens_recuperacao(token_hash,usuario_id,expira_em) VALUES(?,?,?)')
        .run(hashToken(token), usuario.id, new Date(Date.now() + 3600e3).toISOString());
    })();

    try {
      await enviarRecuperacaoSenha({
        destinatario: usuario.email,
        nome: usuario.nome,
        token,
      });
    } catch (falha) {
      console.error('Falha ao enviar recuperação de senha:', falha.message || falha);
    }
  }

  res.json({
    mensagem: 'Se o e-mail estiver cadastrado, enviaremos instruções.',
  });
});
app.post('/api/auth/redefinir-senha', (req, res) => {
  const corpo = req.body || {};
  const token = typeof corpo.token === 'string' ? corpo.token : '';
  const recuperacao = db.prepare(
    'SELECT * FROM tokens_recuperacao WHERE token_hash=? AND expira_em>? AND usado_em IS NULL',
  ).get(hashToken(token), agora());
  if (!recuperacao) return res.status(400).json({ mensagem: 'Token inválido ou expirado.' });
  const senha = texto(corpo.senha, 200);
  if (senha.length < 8) return res.status(400).json({ mensagem: 'A senha deve ter pelo menos 8 caracteres.' });
  db.transaction(() => {
    db.prepare('UPDATE usuarios SET senha_hash=? WHERE id=?').run(bcrypt.hashSync(senha, 10), recuperacao.usuario_id);
    db.prepare('DELETE FROM tokens_recuperacao WHERE usuario_id=?').run(recuperacao.usuario_id);
  })();
  res.json({});
});

app.post('/api/auth/verificar-email', (req, res) => {
  const corpo = req.body || {};
  const token = typeof corpo.token === 'string' ? corpo.token : '';
  const verificacao = db.prepare(
    'SELECT * FROM tokens_verificacao_email WHERE token_hash=? AND expira_em>? AND usado_em IS NULL',
  ).get(hashToken(token), agora());

  if (!verificacao) {
    return res.status(400).json({ mensagem: 'Token inválido ou expirado.' });
  }

  db.transaction(() => {
    db.prepare('UPDATE usuarios SET email_verificado=1 WHERE id=?').run(verificacao.usuario_id);
    db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=?').run(verificacao.usuario_id);
  })();

  res.json({ mensagem: 'E-mail confirmado com sucesso.' });
});

app.post('/api/auth/reenviar-verificacao', async (req, res) => {
  const corpo = req.body || {};
  const email = texto(corpo.email, 160).toLowerCase();
  if (limitar(req, res, limiteVerificacaoIp, 'verificacao-ip')) return;
  if (limitar(req, res, limiteVerificacaoEmail, `verificacao:${email}`)) return;

  const usuario = db.prepare(
    'SELECT * FROM usuarios WHERE email=? AND email_verificado=0',
  ).get(email);

  if (usuario) {
    const token = tokenSeguro();
    db.transaction(() => {
      db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=?').run(usuario.id);
      db.prepare('INSERT INTO tokens_verificacao_email(token_hash,usuario_id,expira_em) VALUES(?,?,?)')
        .run(hashToken(token), usuario.id, new Date(Date.now() + 24 * 3600e3).toISOString());
    })();

    try {
      await enviarVerificacaoEmail({
        destinatario: usuario.email,
        nome: usuario.nome,
        token,
      });
    } catch (falha) {
      console.error('Falha ao reenviar verificação de e-mail:', falha.message || falha);
    }
  }

  res.json({
    mensagem: 'Se o e-mail estiver cadastrado e ainda não estiver verificado, enviaremos um novo link.',
  });
});

app.get('/api/categorias', (req, res) => res.json(db.prepare('SELECT id,nome,descricao FROM categorias WHERE ativa=1 ORDER BY nome').all()));

function mapDoacao(row) {
  const imagens = db.prepare('SELECT id,url,tipo_mime tipoMime,ordem FROM imagens_doacoes WHERE doacao_id=? ORDER BY ordem,id').all(row.id);
  return { id: row.id, titulo: row.titulo, descricao: row.descricao, categoria: { id: row.categoria_id, nome: row.categoria }, doadora: row.publicador,
    quantidade: row.quantidade, cidade: row.cidade, estado: row.estado, publicadaEm: row.publicada_em, expiraEm: row.expira_em,
    conservacao: row.conservacao, situacao: row.situacao, imagens };
}
const selectDoacao = `SELECT d.*,c.nome categoria,o.razao_social publicador,o.id organizacao_id FROM doacoes d
  JOIN categorias c ON c.id=d.categoria_id JOIN organizacoes o ON o.id=d.organizacao_id`;

function registrarHistoricoDoacao(doacaoId, usuarioId, acao, detalhes) {
  db.prepare('INSERT INTO historico_doacoes(id,doacao_id,usuario_id,acao,detalhes) VALUES(?,?,?,?,?)')
    .run(uid(), doacaoId, usuarioId || null, acao, detalhes);
}

function expirarDoacoes() {
  const vencidas = db.prepare(`SELECT id,organizacao_id FROM doacoes
    WHERE expira_em IS NOT NULL
      AND expira_em < ?
      AND situacao IN ('DISPONIVEL','EM_NEGOCIACAO')`).all(agora());

  db.transaction(() => {
    for (const doacao of vencidas) {
      db.prepare("UPDATE doacoes SET situacao='EXPIRADA' WHERE id=?").run(doacao.id);
      const usuario = db.prepare('SELECT usuario_id FROM organizacoes WHERE id=?').get(doacao.organizacao_id);
      registrarHistoricoDoacao(doacao.id, usuario?.usuario_id, 'EXPIRADA', 'Validade da doação alcançada');
    }
  })();
  return vencidas.length;
}

expirarDoacoes();
setInterval(expirarDoacoes, 60 * 1000).unref?.();

app.get('/api/doacoes', (req, res) => {
  expirarDoacoes();
  let sql = `${selectDoacao} WHERE d.situacao IN ('DISPONIVEL','EM_NEGOCIACAO')`;
  const params = [];
  if (req.query.busca) { sql += ' AND (d.titulo LIKE ? OR d.descricao LIKE ? OR o.razao_social LIKE ?)'; params.push(`%${req.query.busca}%`, `%${req.query.busca}%`, `%${req.query.busca}%`); }
  if (req.query.categoriaId) { sql += ' AND d.categoria_id=?'; params.push(req.query.categoriaId); }
  if (req.query.cidade) { sql += ' AND d.cidade LIKE ?'; params.push(`%${req.query.cidade}%`); }
  if (req.query.estado) { sql += ' AND d.estado=?'; params.push(String(req.query.estado).toUpperCase()); }
  if (req.query.quantidade) { sql += ' AND d.quantidade LIKE ?'; params.push(`%${req.query.quantidade}%`); }
  if (req.query.conservacao && ['NOVO','USADO'].includes(String(req.query.conservacao).toUpperCase())) { sql += ' AND d.conservacao=?'; params.push(String(req.query.conservacao).toUpperCase()); }
  sql += ' ORDER BY d.publicada_em DESC';
  res.json(db.prepare(sql).all(...params).map(mapDoacao));
});
app.get('/api/doacoes/minhas', requer(['EMPRESA_DOADORA']), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.json([]);
  res.json(db.prepare(`${selectDoacao} WHERE d.organizacao_id=? ORDER BY d.publicada_em DESC`).all(organizacao.id).map(mapDoacao));
});
app.get('/api/doacoes/:id', (req, res) => {
  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(req.params.id);
  if (!doacao) return res.status(404).json({ mensagem: 'Doação não encontrada.' });
  res.json(mapDoacao(doacao));
});
app.post('/api/doacoes', requer(['EMPRESA_DOADORA']), async (req, res) => {
  const organizacao = db.prepare('SELECT * FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  const categoria = db.prepare('SELECT id FROM categorias WHERE id=? AND ativa=1').get(req.body.categoriaId);
  if (!organizacao) return res.status(400).json({ mensagem: 'Complete os dados da organização antes de publicar.' });
  if (!categoria) return res.status(400).json({ mensagem: 'Selecione uma categoria válida.' });
  if (!texto(req.body.titulo, 120) || !texto(req.body.descricao, 2000) || !texto(req.body.quantidade, 100)) return res.status(400).json({ mensagem: 'Título, descrição e quantidade são obrigatórios.' });
  const id = uid();
  db.prepare(`INSERT INTO doacoes(id,organizacao_id,categoria_id,titulo,descricao,quantidade,conservacao,cidade,estado,expira_em)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, organizacao.id, categoria.id, texto(req.body.titulo, 120), texto(req.body.descricao, 2000),
    texto(req.body.quantidade, 100), req.body.conservacao === 'NOVO' ? 'NOVO' : 'USADO', texto(req.body.cidade, 80), texto(req.body.estado, 2).toUpperCase(), req.body.expiraEm || null);
  db.prepare('INSERT INTO historico_doacoes(id,doacao_id,usuario_id,acao,detalhes) VALUES(?,?,?,?,?)').run(uid(), id, req.usuario.id, 'PUBLICADA', 'Doação criada');
  const notificacoes = await notificarInteresses(id);
  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(id);
  res.status(201).json({ ...mapDoacao(doacao), notificacoes });
});

app.patch('/api/doacoes/:id', requer(['EMPRESA_DOADORA']), (req, res) => {
  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(req.params.id);
  if (!doacao) return res.status(404).json({ mensagem: 'Doação não encontrada.' });
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao || doacao.organizacao_id !== organizacao.id) return res.status(403).json({ mensagem: 'Você só pode editar suas próprias doações.' });
  const campos = [];
  const valores = [];
  for (const campo of ['titulo', 'descricao', 'quantidade', 'cidade', 'estado']) {
    if (req.body[campo] !== undefined) {
      campos.push(`${campo}=?`);
      valores.push(campo === 'estado' ? texto(req.body[campo], 2).toUpperCase() : texto(req.body[campo], 2000));
    }
  }
  if (req.body.conservacao === 'NOVO' || req.body.conservacao === 'USADO') {
    campos.push('conservacao=?'); valores.push(req.body.conservacao);
  }
  if (req.body.expiraEm !== undefined) {
    campos.push('expira_em=?'); valores.push(req.body.expiraEm || null);
  }
  if (req.body.categoriaId !== undefined) {
    const categoria = db.prepare('SELECT id FROM categorias WHERE id=? AND ativa=1').get(req.body.categoriaId);
    if (!categoria) return res.status(400).json({ mensagem: 'Selecione uma categoria válida.' });
    campos.push('categoria_id=?'); valores.push(categoria.id);
  }
  if (campos.length) {
    valores.push(doacao.id);
    db.prepare(`UPDATE doacoes SET ${campos.join(',')} WHERE id=?`).run(...valores);
    registrarHistoricoDoacao(doacao.id, req.usuario.id, 'EDITADA', 'Dados da doação atualizados');
  }
  res.json(mapDoacao(db.prepare(`${selectDoacao} WHERE d.id=?`).get(doacao.id)));
});
app.patch('/api/doacoes/:id/situacao', requer(['EMPRESA_DOADORA']), (req, res) => {
  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(req.params.id);
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!doacao || !organizacao || doacao.organizacao_id !== organizacao.id) return res.status(403).json({ mensagem: 'Permissão negada.' });
  if (!['DISPONIVEL','EM_NEGOCIACAO','CONCLUIDA','CANCELADA','EXPIRADA'].includes(req.body.situacao)) return res.status(400).json({ mensagem: 'Situação inválida.' });
  db.prepare('UPDATE doacoes SET situacao=? WHERE id=?').run(req.body.situacao, doacao.id);
  registrarHistoricoDoacao(doacao.id, req.usuario.id, req.body.situacao, `Situação alterada para ${req.body.situacao}`);
  res.json(mapDoacao(db.prepare(`${selectDoacao} WHERE d.id=?`).get(doacao.id)));
});
function quantidadeDisponivelDoacao(doacao) {
  const correspondencia = String(doacao.quantidade || '').match(/\d+/);
  return correspondencia ? Number(correspondencia[0]) : null;
}

function quantidadeAprovada(doacaoId) {
  const total = db.prepare("SELECT COALESCE(SUM(quantidade_solicitada),0) total FROM solicitacoes WHERE doacao_id=? AND situacao IN ('APROVADA','RECEBIDA','CONCLUIDA')").get(doacaoId).total;
  return Number(total) || 0;
}

function mapSolicitacao(linha) {
  return {
    id: linha.id,
    doacaoId: linha.doacao_id,
    solicitanteOrganizacaoId: linha.solicitante_org_id,
    solicitante: linha.solicitante_nome || null,
    doacaoTitulo: linha.doacao_titulo || null,
    quantidade: linha.quantidade_solicitada,
    quantidadeSolicitada: linha.quantidade_solicitada,
    mensagem: linha.mensagem,
    situacao: linha.situacao,
    criadaEm: linha.criada_em,
    atualizadaEm: linha.atualizada_em,
    confirmadaRecebimentoEm: linha.confirmada_recebimento_em,
  };
}

function selecionarSolicitacao(id) {
  return db.prepare(`SELECT s.*,o.razao_social solicitante_nome,d.titulo doacao_titulo
    FROM solicitacoes s
    JOIN organizacoes o ON o.id=s.solicitante_org_id
    JOIN doacoes d ON d.id=s.doacao_id
    WHERE s.id=?`).get(id);
}

function criarNotificacaoSolicitacao(organizacaoId, doacaoId, titulo, mensagem) {
  db.prepare('INSERT INTO notificacoes_internas(id,organizacao_id,doacao_id,titulo,mensagem) VALUES(?,?,?,?,?)')
    .run(uid(), organizacaoId, doacaoId, titulo, mensagem);
}

app.post('/api/doacoes/:id/solicitacoes', requer(['ORGANIZACAO_RECEPTORA']), (req, res) => {
  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(req.params.id);
  if (!doacao) return res.status(404).json({ mensagem: 'Doação não encontrada.' });
  if (!['DISPONIVEL','EM_NEGOCIACAO'].includes(doacao.situacao)) return res.status(400).json({ mensagem: 'Esta doação não aceita novas solicitações.' });

  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.status(400).json({ mensagem: 'Complete os dados da organização antes de solicitar.' });
  if (doacao.organizacao_id === organizacao.id) return res.status(400).json({ mensagem: 'Não é possível solicitar a própria doação.' });

  const quantidade = Number(req.body.quantidadeSolicitada);
  if (!Number.isInteger(quantidade) || quantidade <= 0) return res.status(400).json({ mensagem: 'Informe uma quantidade inteira maior que zero.' });
  const disponivel = quantidadeDisponivelDoacao(doacao);
  if (disponivel === null) return res.status(400).json({ mensagem: 'Esta doação não possui quantidade numérica disponível.' });
  const aprovada = quantidadeAprovada(doacao.id);
  if (quantidade > disponivel - aprovada) return res.status(409).json({ mensagem: 'Quantidade solicitada excede a disponibilidade.' });

  const existente = db.prepare(`SELECT id FROM solicitacoes
    WHERE doacao_id=? AND solicitante_org_id=? AND situacao IN ('PENDENTE','APROVADA','RECEBIDA') LIMIT 1`).get(doacao.id, organizacao.id);
  if (existente) return res.status(409).json({ mensagem: 'Já existe uma solicitação ativa para esta doação.' });

  const id = uid();
  const mensagem = texto(req.body.mensagem, 1000);
  db.prepare(`INSERT INTO solicitacoes(id,doacao_id,solicitante_org_id,quantidade,mensagem,situacao,quantidade_solicitada,atualizada_em)
    VALUES(?,?,?,?,?,?,?,?)`).run(id, doacao.id, organizacao.id, String(quantidade), mensagem, 'PENDENTE', quantidade, agora());
  registrarHistoricoDoacao(doacao.id, req.usuario.id, 'SOLICITACAO_CRIADA', `Solicitação de ${quantidade}`);
  criarNotificacaoSolicitacao(doacao.organizacao_id, doacao.id, 'Nova solicitação', `${linhaSolicitante(organizacao.id)} solicitou ${quantidade} unidade(s).`);

  res.status(201).json(mapSolicitacao(selecionarSolicitacao(id)));
});

function linhaSolicitante(organizacaoId) {
  return db.prepare('SELECT razao_social FROM organizacoes WHERE id=?').get(organizacaoId)?.razao_social || 'Uma organização';
}

app.get('/api/solicitacoes', requer(['ORGANIZACAO_RECEPTORA','EMPRESA_DOADORA','ADMIN']), (req, res) => {
  let linhas;
  if (req.usuario.perfil === 'ADMIN') {
    linhas = db.prepare(`SELECT s.*,o.razao_social solicitante_nome,d.titulo doacao_titulo
      FROM solicitacoes s JOIN organizacoes o ON o.id=s.solicitante_org_id JOIN doacoes d ON d.id=s.doacao_id
      ORDER BY s.criada_em DESC`).all();
  } else {
    const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
    if (!organizacao) return res.json([]);
    linhas = db.prepare(`SELECT s.*,o.razao_social solicitante_nome,d.titulo doacao_titulo
      FROM solicitacoes s JOIN organizacoes o ON o.id=s.solicitante_org_id JOIN doacoes d ON d.id=s.doacao_id
      WHERE s.solicitante_org_id=? OR d.organizacao_id=? ORDER BY s.criada_em DESC`)
      .all(organizacao.id, organizacao.id);
  }
  res.json(linhas.map(mapSolicitacao));
});

app.patch('/api/solicitacoes/:id/situacao', requer(['ORGANIZACAO_RECEPTORA','EMPRESA_DOADORA','ADMIN']), (req, res) => {
  const solicitacao = selecionarSolicitacao(req.params.id);
  if (!solicitacao) return res.status(404).json({ mensagem: 'Solicitação não encontrada.' });

  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(solicitacao.doacao_id);
  const minhaOrganizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  const souSolicitante = minhaOrganizacao?.id === solicitacao.solicitante_org_id;
  const souDoadora = minhaOrganizacao?.id === doacao?.organizacao_id;
  if (req.usuario.perfil !== 'ADMIN' && !souSolicitante && !souDoadora) return res.status(403).json({ mensagem: 'Permissão negada.' });

  const nova = String(req.body.situacao || '').toUpperCase();
  const permitidas = ['PENDENTE','APROVADA','RECUSADA','CANCELADA','RECEBIDA','CONCLUIDA'];
  if (!permitidas.includes(nova)) return res.status(400).json({ mensagem: 'Situação inválida.' });

  if (nova === 'APROVADA') {
    if (!souDoadora && req.usuario.perfil !== 'ADMIN') return res.status(403).json({ mensagem: 'Somente a empresa doadora pode aprovar.' });
    if (solicitacao.situacao !== 'PENDENTE') return res.status(400).json({ mensagem: 'Somente solicitações pendentes podem ser aprovadas.' });
    const disponivel = quantidadeDisponivelDoacao(doacao);
    if (disponivel === null) return res.status(400).json({ mensagem: 'Quantidade da doação não é numérica.' });
    const aprovada = quantidadeAprovada(doacao.id) + solicitacao.quantidade_solicitada;
    if (aprovada > disponivel) return res.status(409).json({ mensagem: 'A quantidade aprovada excederia a disponibilidade.' });
  } else if (nova === 'RECUSADA') {
    if (!souDoadora && req.usuario.perfil !== 'ADMIN') return res.status(403).json({ mensagem: 'Somente a empresa doadora pode recusar.' });
  } else if (nova === 'CANCELADA') {
    if (!souSolicitante && !souDoadora && req.usuario.perfil !== 'ADMIN') return res.status(403).json({ mensagem: 'Permissão negada.' });
  } else if (nova === 'RECEBIDA') {
    if (!souSolicitante) return res.status(403).json({ mensagem: 'Somente a organização receptora confirma o recebimento.' });
    if (solicitacao.situacao !== 'APROVADA') return res.status(400).json({ mensagem: 'Somente solicitações aprovadas podem ser recebidas.' });
  } else if (nova === 'CONCLUIDA') {
    if (!souDoadora && req.usuario.perfil !== 'ADMIN') return res.status(403).json({ mensagem: 'Somente a empresa doadora conclui.' });
    if (solicitacao.situacao !== 'RECEBIDA') return res.status(400).json({ mensagem: 'A organização receptora deve confirmar o recebimento primeiro.' });
  }

  db.transaction(() => {
    db.prepare(`UPDATE solicitacoes SET situacao=?, atualizada_em=?, confirmada_recebimento_em=COALESCE(?,confirmada_recebimento_em) WHERE id=?`)
      .run(nova, agora(), nova === 'RECEBIDA' ? agora() : null, solicitacao.id);
    registrarHistoricoDoacao(solicitacao.doacao_id, req.usuario.id, `SOLICITACAO_${nova}`, `Solicitação alterada para ${nova}`);
  })();

  if (nova === 'APROVADA') {
    db.prepare("UPDATE doacoes SET situacao='EM_NEGOCIACAO' WHERE id=?").run(solicitacao.doacao_id);
  }
  if (nova === 'CONCLUIDA') {
    const pendentes = db.prepare("SELECT COUNT(*) total FROM solicitacoes WHERE doacao_id=? AND situacao NOT IN ('CONCLUIDA','RECUSADA','CANCELADA')").get(solicitacao.doacao_id).total;
    if (pendentes === 0) db.prepare("UPDATE doacoes SET situacao='CONCLUIDA' WHERE id=?").run(solicitacao.doacao_id);
  }
  criarNotificacaoSolicitacao(souSolicitante ? doacao.organizacao_id : solicitacao.solicitante_org_id, solicitacao.doacao_id, 'Atualização da solicitação', `A solicitação foi atualizada para ${nova}.`);
  res.json(mapSolicitacao(selecionarSolicitacao(solicitacao.id)));
});

app.get('/api/solicitacoes/:id/mensagens', requer(['ORGANIZACAO_RECEPTORA','EMPRESA_DOADORA','ADMIN']), (req, res) => {
  const solicitacao = selecionarSolicitacao(req.params.id);
  if (!solicitacao) return res.status(404).json({ mensagem: 'Solicitação não encontrada.' });
  const minhaOrganizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  const doacao = db.prepare('SELECT organizacao_id FROM doacoes WHERE id=?').get(solicitacao.doacao_id);
  if (req.usuario.perfil !== 'ADMIN' && minhaOrganizacao?.id !== solicitacao.solicitante_org_id && minhaOrganizacao?.id !== doacao?.organizacao_id) return res.status(403).json({ mensagem: 'Permissão negada.' });
  const mensagens = db.prepare(`SELECT m.*,u.nome autor_nome FROM mensagens_solicitacao m
    JOIN usuarios u ON u.id=m.autor_usuario_id WHERE m.solicitacao_id=? ORDER BY m.criada_em ASC`).all(req.params.id);
  res.json(mensagens.map(m => ({ id:m.id,mensagem:m.mensagem,criadaEm:m.criada_em,autor:m.autor_nome })));
});

app.post('/api/solicitacoes/:id/mensagens', requer(['ORGANIZACAO_RECEPTORA','EMPRESA_DOADORA','ADMIN']), (req, res) => {
  const solicitacao = selecionarSolicitacao(req.params.id);
  if (!solicitacao) return res.status(404).json({ mensagem: 'Solicitação não encontrada.' });
  const minhaOrganizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  const doacao = db.prepare('SELECT organizacao_id FROM doacoes WHERE id=?').get(solicitacao.doacao_id);
  if (req.usuario.perfil !== 'ADMIN' && minhaOrganizacao?.id !== solicitacao.solicitante_org_id && minhaOrganizacao?.id !== doacao?.organizacao_id) return res.status(403).json({ mensagem: 'Permissão negada.' });
  const mensagem = texto(req.body.mensagem, 1000);
  if (!mensagem) return res.status(400).json({ mensagem: 'Escreva uma mensagem.' });
  const id = uid();
  db.prepare('INSERT INTO mensagens_solicitacao(id,solicitacao_id,autor_usuario_id,mensagem) VALUES(?,?,?,?)')
    .run(id, solicitacao.id, req.usuario.id, mensagem);
  res.status(201).json({ id, mensagem, criadaEm: agora(), autor: req.usuario.nome });
});

app.delete('/api/doacoes/:id', requer(['EMPRESA_DOADORA']), (req, res) => {
  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(req.params.id);
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!doacao || !organizacao || doacao.organizacao_id !== organizacao.id) return res.status(403).json({ mensagem: 'Permissão negada.' });
  db.prepare("UPDATE doacoes SET situacao='CANCELADA' WHERE id=?").run(doacao.id);
  registrarHistoricoDoacao(doacao.id, req.usuario.id, 'CANCELADA', 'Doação cancelada pela empresa doadora');
  res.json(mapDoacao(db.prepare(`${selectDoacao} WHERE d.id=?`).get(doacao.id)));
});

function validarImagemArquivo(req, res) {
  if (!req.file) return false;
  const assinatura = fs.readFileSync(req.file.path);
  const jpeg = assinatura.length >= 3 && assinatura[0] === 0xff && assinatura[1] === 0xd8 && assinatura[2] === 0xff;
  const png = assinatura.length >= 8 && assinatura.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const webp = assinatura.length >= 12 && assinatura.subarray(0, 4).toString('ascii') === 'RIFF' && assinatura.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!jpeg && !png && !webp) {
    fs.unlinkSync(req.file.path);
    res.status(400).json({ mensagem: 'Use uma imagem JPEG, PNG ou WebP válida.' });
    return false;
  }
  return true;
}

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (req, file, cb) => cb(null, uid() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ['image/jpeg','image/png','image/webp'].includes(file.mimetype)),
});
app.post('/api/usuarios/me/foto', requer(), upload.single('foto'), (req, res) => {
  if (!req.file) return res.status(400).json({ mensagem: 'Use uma imagem JPEG, PNG ou WebP de até 5 MB.' });
  if (!validarImagemArquivo(req, res)) return;
  const foto = `/api/uploads/${req.file.filename}`;
  db.prepare('UPDATE usuarios SET foto=? WHERE id=?').run(foto, req.usuario.id);
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.usuario.id);
  res.json({ usuario: usuarioPublico(usuario) });
});

app.delete('/api/usuarios/me/foto', requer(), (req, res) => {
  db.prepare('UPDATE usuarios SET foto=NULL WHERE id=?').run(req.usuario.id);
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.usuario.id);
  res.json({ usuario: usuarioPublico(usuario) });
});

app.post('/api/doacoes/:id/imagens', requer(['EMPRESA_DOADORA']), upload.single('arquivo'), (req, res) => {
  if (!req.file) return res.status(400).json({ mensagem: 'Use uma imagem JPEG, PNG ou WebP de até 5 MB.' });
  if (!validarImagemArquivo(req, res)) return;
  const doacao = db.prepare(`SELECT d.*,o.usuario_id FROM doacoes d JOIN organizacoes o ON o.id=d.organizacao_id WHERE d.id=?`).get(req.params.id);
  if (!doacao || doacao.usuario_id !== req.usuario.id) return res.status(403).json({ mensagem: 'Permissão negada.' });
  const id = uid();
  const url = `/api/uploads/${req.file.filename}`;
  db.prepare('INSERT INTO imagens_doacoes(id,doacao_id,url,tipo_mime,ordem) VALUES(?,?,?,?,?)')
    .run(id, doacao.id, url, req.file.mimetype, db.prepare('SELECT COUNT(*) c FROM imagens_doacoes WHERE doacao_id=?').get(doacao.id).c);
  res.status(201).json({ id, url });
});

app.delete('/api/doacoes/:id/imagens/:imagemId', requer(['EMPRESA_DOADORA']), (req, res) => {
  const doacao = db.prepare(`SELECT d.*,o.usuario_id FROM doacoes d JOIN organizacoes o ON o.id=d.organizacao_id WHERE d.id=?`).get(req.params.id);
  if (!doacao || doacao.usuario_id !== req.usuario.id) return res.status(403).json({ mensagem: 'Permissão negada.' });
  const imagem = db.prepare('SELECT * FROM imagens_doacoes WHERE id=? AND doacao_id=?').get(req.params.imagemId, doacao.id);
  if (!imagem) return res.status(404).json({ mensagem: 'Imagem não encontrada.' });

  db.prepare('DELETE FROM imagens_doacoes WHERE id=?').run(imagem.id);
  const arquivo = path.join(raizProjeto, 'public', imagem.url.replace(/^\/api\/uploads\//, 'uploads/'));
  if (fs.existsSync(arquivo)) fs.unlinkSync(arquivo);
  res.status(204).send();
});

app.get('/api/doacoes/:id/contato', requer(['ORGANIZACAO_RECEPTORA']), (req, res) => {
  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(req.params.id);
  if (!doacao) return res.status(404).json({ mensagem: 'Doação não encontrada.' });
  const telefone = db.prepare(`SELECT u.telefone FROM organizacoes o JOIN usuarios u ON u.id=o.usuario_id WHERE o.id=?`).get(doacao.organizacao_id)?.telefone;
  const digitos = String(telefone || '').replace(/\D/g, '');
  if (!digitos) return res.status(404).json({ mensagem: 'A empresa doadora não informou um telefone.' });
  const numeroInternacional = digitos.startsWith('55') ? digitos : `55${digitos}`;
  const mensagem = encodeURIComponent(`Olá! Vi a doação "${doacao.titulo}" no NexoDoa e gostaria de conversar.`);
  res.json({ url: `https://wa.me/${numeroInternacional}?text=${mensagem}` });
});

app.get('/api/doacoes/:id/historico', requer(['EMPRESA_DOADORA','ADMIN']), (req, res) => {
  const doacao = db.prepare(`${selectDoacao} WHERE d.id=?`).get(req.params.id);
  if (!doacao) return res.status(404).json({ mensagem: 'Doação não encontrada.' });
  if (req.usuario.perfil === 'EMPRESA_DOADORA') {
    const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
    if (!organizacao || doacao.organizacao_id !== organizacao.id) return res.status(403).json({ mensagem: 'Permissão negada.' });
  }
  const linhas = db.prepare(`SELECT h.*,u.nome usuario_nome FROM historico_doacoes h
    LEFT JOIN usuarios u ON u.id=h.usuario_id
    WHERE h.doacao_id=? ORDER BY h.criado_em DESC`).all(req.params.id);
  res.json(linhas.map(linha => ({ id: linha.id, acao: linha.acao, detalhes: linha.detalhes, criadoEm: linha.criado_em, usuario: linha.usuario_nome })));
});

app.get('/api/empresas/me', requer(), (req, res) => {
  const organizacao = db.prepare(`SELECT o.*,u.email FROM organizacoes o JOIN usuarios u ON u.id=o.usuario_id WHERE o.usuario_id=?`).get(req.usuario.id);
  if (!organizacao) return res.status(404).json({ mensagem: 'Organização não encontrada.' });
  res.json({ id: organizacao.id, razaoSocial: organizacao.razao_social, cnpj: organizacao.cnpj, responsavel: organizacao.responsavel, endereco: organizacao.endereco, cidade: organizacao.cidade, estado: organizacao.estado, ativa: organizacao.ativa === 1 });
});
app.patch('/api/empresas/me', requer(), (req, res) => {
  const organizacao = db.prepare('SELECT * FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.status(404).json({ mensagem: 'Organização não encontrada.' });
  db.prepare(`UPDATE organizacoes SET razao_social=?,cnpj=?,responsavel=?,endereco=?,cidade=?,estado=?,descricao=? WHERE id=?`).run(
    texto(req.body.razaoSocial || organizacao.razao_social, 160), texto(req.body.cnpj || organizacao.cnpj, 24), texto(req.body.responsavel || organizacao.responsavel, 120),
    texto(req.body.endereco || organizacao.endereco, 200), texto(req.body.cidade || organizacao.cidade, 80), texto(req.body.estado || organizacao.estado, 2).toUpperCase(),
    texto(req.body.descricao || organizacao.descricao, 1000), organizacao.id);
  db.prepare('UPDATE usuarios SET nome=? WHERE id=?').run(texto(req.body.razaoSocial || organizacao.razao_social, 160), req.usuario.id);
  const atualizada = db.prepare('SELECT * FROM organizacoes WHERE id=?').get(organizacao.id);
  res.json({ id: atualizada.id, razaoSocial: atualizada.razao_social, cnpj: atualizada.cnpj, responsavel: atualizada.responsavel, endereco: atualizada.endereco, cidade: atualizada.cidade, estado: atualizada.estado, ativa: atualizada.ativa === 1 });
});
app.get('/api/empresas/meus-interesses', requer(['ORGANIZACAO_RECEPTORA']), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.json([]);
  res.json(db.prepare(`SELECT c.id,c.nome,c.descricao FROM interesses i JOIN categorias c ON c.id=i.categoria_id WHERE i.organizacao_id=? ORDER BY c.nome`).all(organizacao.id));
});
app.put('/api/empresas/meus-interesses', requer(['ORGANIZACAO_RECEPTORA']), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.status(404).json({ mensagem: 'Organização não encontrada.' });
  db.prepare('DELETE FROM interesses WHERE organizacao_id=?').run(organizacao.id);
  const inserir = db.prepare('INSERT OR IGNORE INTO interesses(organizacao_id,categoria_id) VALUES(?,?)');
  for (const id of Array.isArray(req.body.categoriasIds) ? req.body.categoriasIds : []) {
    if (db.prepare('SELECT id FROM categorias WHERE id=? AND ativa=1').get(id)) inserir.run(organizacao.id, id);
  }
  res.json(db.prepare(`SELECT c.id,c.nome,c.descricao FROM interesses i JOIN categorias c ON c.id=i.categoria_id WHERE i.organizacao_id=? ORDER BY c.nome`).all(organizacao.id));
});
app.get('/api/empresas/preferencias-notificacao', requer(['ORGANIZACAO_RECEPTORA']), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.status(404).json({ mensagem: 'Organização não encontrada.' });
  const preferencia = db.prepare('SELECT * FROM preferencias_notificacao WHERE organizacao_id=?').get(organizacao.id);
  res.json({
    ativo: preferencia?.ativo !== 0,
    emailAtivo: preferencia ? preferencia.email_ativo === 1 : true,
    internaAtiva: preferencia ? preferencia.interna_ativa === 1 : true,
    whatsappAtivo: preferencia?.whatsapp_ativo === 1,
    whatsappConsentimento: preferencia?.whatsapp_consentimento === 1,
    whatsappNumero: preferencia?.whatsapp_numero || '',
  });
});
app.put('/api/empresas/preferencias-notificacao', requer(['ORGANIZACAO_RECEPTORA']), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.status(404).json({ mensagem: 'Organização não encontrada.' });

  const atual = db.prepare('SELECT * FROM preferencias_notificacao WHERE organizacao_id=?').get(organizacao.id);
  const emailAtivo = req.body.emailAtivo !== undefined ? req.body.emailAtivo !== false : (req.body.ativo !== false);
  const internaAtiva = req.body.internaAtiva !== undefined ? req.body.internaAtiva !== false : true;
  const whatsappAtivo = req.body.whatsappAtivo === true;
  const whatsappConsentimento = req.body.whatsappConsentimento === true;
  const whatsappNumero = texto(req.body.whatsappNumero || atual?.whatsapp_numero || '', 30).replace(/[^0-9+]/g, '').replace(/\+/g, '').slice(0, 30);

  db.prepare(`INSERT INTO preferencias_notificacao
    (organizacao_id,ativo,email_ativo,interna_ativa,whatsapp_ativo,whatsapp_consentimento,whatsapp_numero)
    VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(organizacao_id) DO UPDATE SET
      ativo=excluded.ativo,
      email_ativo=excluded.email_ativo,
      interna_ativa=excluded.interna_ativa,
      whatsapp_ativo=excluded.whatsapp_ativo,
      whatsapp_consentimento=excluded.whatsapp_consentimento,
      whatsapp_numero=excluded.whatsapp_numero`)
    .run(organizacao.id, emailAtivo ? 1 : 0, emailAtivo ? 1 : 0, internaAtiva ? 1 : 0, whatsappAtivo ? 1 : 0, whatsappConsentimento ? 1 : 0, whatsappNumero);

  res.json({
    ativo: emailAtivo,
    emailAtivo,
    internaAtiva,
    whatsappAtivo,
    whatsappConsentimento,
    whatsappNumero,
  });
});

app.post('/api/denuncias', requer(), (req, res) => {
  if (!texto(req.body.motivo, 120)) return res.status(400).json({ mensagem: 'Informe o motivo da denúncia.' });
  const id = uid();
  db.prepare('INSERT INTO denuncias(id,autor_id,doacao_id,motivo,descricao) VALUES(?,?,?,?,?)')
    .run(id, req.usuario.id, req.body.doacaoId, texto(req.body.motivo, 120), texto(req.body.descricao, 1000) || null);
  res.status(201).json({ id, situacao: 'ABERTA' });
});

app.get('/api/notificacoes/internas', requer(['ORGANIZACAO_RECEPTORA','EMPRESA_DOADORA','ADMIN']), (req, res) => {
  if (req.usuario.perfil === 'ADMIN') return res.json([]);
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.json([]);
  const linhas = db.prepare(`SELECT n.*,d.titulo doacao_titulo,d.situacao
    FROM notificacoes_internas n LEFT JOIN doacoes d ON d.id=n.doacao_id
    WHERE n.organizacao_id=? ORDER BY n.criada_em DESC`).all(organizacao.id);
  res.json(linhas.map(n => ({
    id: n.id,
    titulo: n.titulo,
    mensagem: n.mensagem,
    lida: n.lida === 1,
    criadaEm: n.criada_em,
    doacaoId: n.doacao_id,
    doacaoTitulo: n.doacao_titulo,
    doacaoSituacao: n.situacao,
  })));
});
app.patch('/api/notificacoes/internas/:id/lida', requer(['ORGANIZACAO_RECEPTORA','EMPRESA_DOADORA','ADMIN']), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.status(404).json({ mensagem: 'Organização não encontrada.' });
  const atualizada = db.prepare('UPDATE notificacoes_internas SET lida=1 WHERE id=? AND organizacao_id=?').run(req.params.id, organizacao.id);
  if (!atualizada.changes) return res.status(404).json({ mensagem: 'Notificação não encontrada.' });
  res.json({ id: req.params.id, lida: true });
});
app.patch('/api/notificacoes/internas/lidas', requer(['ORGANIZACAO_RECEPTORA','EMPRESA_DOADORA','ADMIN']), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.status(404).json({ mensagem: 'Organização não encontrada.' });
  db.prepare('UPDATE notificacoes_internas SET lida=1 WHERE organizacao_id=?').run(organizacao.id);
  res.json({ lidas: true });
});

app.get('/api/notificacoes', requer(), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.json([]);
  const linhas = db.prepare(`SELECT n.*,d.titulo,d.cidade,d.estado,d.situacao,c.nome categoria
    FROM notificacoes n JOIN doacoes d ON d.id=n.doacao_id JOIN categorias c ON c.id=d.categoria_id
    WHERE n.organizacao_id=? AND n.canal='EMAIL' ORDER BY n.criado_em DESC`).all(organizacao.id);
  res.json(linhas.map(n => ({ id:n.id,destinatarioEmail:n.destinatario_email,tentativa:n.tentativa,resultado:n.resultado,erro:n.erro,criadoEm:n.criado_em,
    donation:{ id:n.doacao_id,titulo:n.titulo,cidade:n.cidade,estado:n.estado,situacao:n.situacao,category:{nome:n.categoria} } })));
});

function registrarLogAdministrativo(administradorId, acao, detalhes) {
  db.prepare('INSERT INTO logs_administrativos(id,administrador_id,acao,detalhes) VALUES(?,?,?,?)')
    .run(uid(), administradorId || null, acao, detalhes);
}

app.get('/api/admin/categorias', requer(['ADMIN']), (req, res) => {
  const categorias = db.prepare(`SELECT c.*,
    (SELECT COUNT(*) FROM doacoes d WHERE d.categoria_id=c.id) doacoes
    FROM categorias c ORDER BY c.nome`).all();
  res.json(categorias.map(c => ({
    id: c.id,
    nome: c.nome,
    descricao: c.descricao,
    ativa: c.ativa === 1,
    _count: { doacoes: c.doacoes },
  })));
});
app.post('/api/admin/categorias', requer(['ADMIN']), (req, res) => {
  const nome = texto(req.body.nome, 80);
  const descricao = texto(req.body.descricao || '', 300) || null;
  if (nome.length < 2) return res.status(400).json({ mensagem: 'Informe um nome válido.' });
  if (db.prepare('SELECT id FROM categorias WHERE nome=?').get(nome)) return res.status(409).json({ mensagem: 'Já existe uma categoria com este nome.' });
  const id = uid();
  db.prepare('INSERT INTO categorias(id,nome,descricao,ativa) VALUES(?,?,?,1)').run(id, nome, descricao);
  registrarLogAdministrativo(req.usuario.id, 'CATEGORIA_CRIADA', `Categoria criada: ${nome}`);
  res.status(201).json({ id, nome, descricao, ativa: true, _count: { doacoes: 0 } });
});
app.patch('/api/admin/categorias/:id', requer(['ADMIN']), (req, res) => {
  const categoria = db.prepare('SELECT * FROM categorias WHERE id=?').get(req.params.id);
  if (!categoria) return res.status(404).json({ mensagem: 'Categoria não encontrada.' });
  const nome = req.body.nome !== undefined ? texto(req.body.nome, 80) : categoria.nome;
  const descricao = req.body.descricao !== undefined ? (texto(req.body.descricao, 300) || null) : categoria.descricao;
  const ativa = req.body.ativa !== undefined ? (req.body.ativa ? 1 : 0) : categoria.ativa;
  if (nome.length < 2) return res.status(400).json({ mensagem: 'Informe um nome válido.' });
  const duplicada = db.prepare('SELECT id FROM categorias WHERE nome=? AND id<>?').get(nome, categoria.id);
  if (duplicada) return res.status(409).json({ mensagem: 'Já existe uma categoria com este nome.' });
  db.prepare('UPDATE categorias SET nome=?,descricao=?,ativa=? WHERE id=?').run(nome, descricao, ativa, categoria.id);
  registrarLogAdministrativo(req.usuario.id, 'CATEGORIA_ATUALIZADA', `Categoria atualizada: ${nome}`);
  const doacoes = db.prepare('SELECT COUNT(*) total FROM doacoes WHERE categoria_id=?').get(categoria.id).total;
  res.json({ id: categoria.id, nome, descricao, ativa: ativa === 1, _count: { doacoes } });
});
app.get('/api/admin/empresas', requer(['ADMIN']), (req, res) => {
  let sql = `SELECT o.*,u.email,u.criado_em FROM organizacoes o JOIN usuarios u ON u.id=o.usuario_id`;
  const params = [];
  if (req.query.busca) { sql += ' WHERE o.razao_social LIKE ? OR u.email LIKE ?'; params.push(`%${req.query.busca}%`,`%${req.query.busca}%`); }
  res.json(db.prepare(sql).all(...params).map(o => ({ id:o.id,razaoSocial:o.razao_social,cnpj:o.cnpj,cidade:o.cidade,estado:o.estado,ativa:o.ativa===1,user:{email:o.email},criadoEm:o.criado_em })));
});
app.patch('/api/admin/empresas/:id/ativa', requer(['ADMIN']), (req, res) => {
  const organizacao = db.prepare('SELECT * FROM organizacoes WHERE id=?').get(req.params.id);
  if (!organizacao) return res.status(404).json({ mensagem: 'Organização não encontrada.' });
  db.transaction(() => {
    db.prepare('UPDATE organizacoes SET ativa=? WHERE id=?').run(req.body.ativa ? 1 : 0, organizacao.id);
    db.prepare('UPDATE usuarios SET bloqueado=? WHERE id=?').run(req.body.ativa ? 0 : 1, organizacao.usuario_id);
  })();
  registrarLogAdministrativo(req.usuario.id, req.body.ativa ? 'ORGANIZACAO_REATIVADA' : 'ORGANIZACAO_SUSPENSA', `Organização ${organizacao.razao_social} atualizada`);
  res.json({ id: organizacao.id, ativa: !!req.body.ativa });
});
app.get('/api/admin/doacoes', requer(['ADMIN']), (req, res) => {
  const linhas = db.prepare(`${selectDoacao} JOIN usuarios u ON u.id=o.usuario_id ORDER BY d.publicada_em DESC`).all();
  res.json(linhas.map(r => ({ id:r.id,titulo:r.titulo,situacao:r.situacao,cidade:r.cidade,estado:r.estado,category:{id:r.categoria_id,nome:r.categoria},doador:{email:r.email,perfil:r.perfil,company:{razaoSocial:r.publicador}} })));
});
app.post('/api/admin/doacoes/:id/cancelar', requer(['ADMIN']), (req, res) => {
  const doacao = db.prepare('SELECT * FROM doacoes WHERE id=?').get(req.params.id);
  if (!doacao) return res.status(404).json({ mensagem: 'Doação não encontrada.' });
  db.prepare("UPDATE doacoes SET situacao='CANCELADA' WHERE id=?").run(req.params.id);
  registrarHistoricoDoacao(req.params.id, req.usuario.id, 'CANCELADA_ADMINISTRATIVA', 'Doação cancelada pelo administrador');
  registrarLogAdministrativo(req.usuario.id, 'DOACAO_CANCELADA', `Doação cancelada: ${doacao.titulo}`);
  res.json({ id:req.params.id,situacao:'CANCELADA' });
});
app.get('/api/admin/denuncias', requer(['ADMIN']), (req, res) => {
  const linhas = db.prepare(`SELECT d.*,u.nome autor_nome,u.email autor_email,do.id doacao_id,do.titulo doacao_titulo,
    o.razao_social doador_nome
    FROM denuncias d
    JOIN usuarios u ON u.id=d.autor_id
    JOIN doacoes do ON do.id=d.doacao_id
    JOIN organizacoes o ON o.id=do.organizacao_id
    ORDER BY d.criado_em DESC`).all();
  res.json(linhas.map(d => ({
    id: d.id,
    motivo: d.motivo,
    descricao: d.descricao,
    situacao: d.situacao,
    criadoEm: d.criado_em,
    autor: { nome: d.autor_nome, email: d.autor_email },
    donation: { id: d.doacao_id, titulo: d.doacao_titulo, doador: { email: d.doador_nome } },
  })));
});
app.patch('/api/admin/denuncias/:id/situacao', requer(['ADMIN']), (req, res) => {
  const denuncia = db.prepare('SELECT * FROM denuncias WHERE id=?').get(req.params.id);
  if (!denuncia) return res.status(404).json({ mensagem: 'Denúncia não encontrada.' });
  const situacao = String(req.body.situacao || '').toUpperCase();
  if (!['ABERTA','EM_ANALISE','RESOLVIDA','REJEITADA'].includes(situacao)) return res.status(400).json({ mensagem: 'Situação inválida.' });
  db.prepare('UPDATE denuncias SET situacao=? WHERE id=?').run(situacao, denuncia.id);
  registrarLogAdministrativo(req.usuario.id, 'DENUNCIA_ATUALIZADA', `Denúncia ${denuncia.id} atualizada para ${situacao}`);
  res.json({ id: denuncia.id, situacao });
});
app.get('/api/admin/resumo', requer(['ADMIN']), (req, res) => {
  res.json({
    usuarios: db.prepare('SELECT COUNT(*) total FROM usuarios').get().total,
    administradores: db.prepare("SELECT COUNT(*) total FROM usuarios WHERE perfil='ADMIN'").get().total,
    organizacoes: db.prepare('SELECT COUNT(*) total FROM organizacoes').get().total,
    organizacoesAtivas: db.prepare('SELECT COUNT(*) total FROM organizacoes WHERE ativa=1').get().total,
    categorias: db.prepare('SELECT COUNT(*) total FROM categorias').get().total,
    categoriasAtivas: db.prepare('SELECT COUNT(*) total FROM categorias WHERE ativa=1').get().total,
    doacoes: db.prepare('SELECT COUNT(*) total FROM doacoes').get().total,
    doacoesDisponiveis: db.prepare("SELECT COUNT(*) total FROM doacoes WHERE situacao='DISPONIVEL'").get().total,
    doacoesEmNegociacao: db.prepare("SELECT COUNT(*) total FROM doacoes WHERE situacao='EM_NEGOCIACAO'").get().total,
    doacoesConcluidas: db.prepare("SELECT COUNT(*) total FROM doacoes WHERE situacao='CONCLUIDA'").get().total,
    solicitacoes: db.prepare('SELECT COUNT(*) total FROM solicitacoes').get().total,
    solicitacoesPendentes: db.prepare("SELECT COUNT(*) total FROM solicitacoes WHERE situacao='PENDENTE'").get().total,
    denuncias: db.prepare('SELECT COUNT(*) total FROM denuncias').get().total,
    denunciasAbertas: db.prepare("SELECT COUNT(*) total FROM denuncias WHERE situacao='ABERTA'").get().total,
    notificacoesEmail: db.prepare("SELECT COUNT(*) total FROM notificacoes WHERE canal='EMAIL'").get().total,
    notificacoesFalhas: db.prepare("SELECT COUNT(*) total FROM notificacoes WHERE resultado='FALHA'").get().total,
  });
});

app.get('/api/admin/logs', requer(['ADMIN']), (req, res) => {
  const linhas = db.prepare(`SELECT l.*,u.nome administrador_nome,u.email administrador_email
    FROM logs_administrativos l LEFT JOIN usuarios u ON u.id=l.administrador_id
    ORDER BY l.criado_em DESC LIMIT 100`).all();
  res.json(linhas.map(l => ({
    id: l.id,
    acao: l.acao,
    detalhes: l.detalhes,
    criadoEm: l.criado_em,
    administrador: l.administrador_nome ? { nome: l.administrador_nome, email: l.administrador_email } : null,
  })));
});

app.get('/api/admin/notificacoes', requer(['ADMIN']), (req, res) => {
  const linhas = db.prepare(`SELECT n.*,o.razao_social,d.titulo,d.situacao,c.nome categoria
    FROM notificacoes n LEFT JOIN organizacoes o ON o.id=n.organizacao_id LEFT JOIN doacoes d ON d.id=n.doacao_id LEFT JOIN categorias c ON c.id=d.categoria_id
    ORDER BY n.criado_em DESC`).all();
  res.json(linhas.map(n => ({ id:n.id,destinatarioEmail:n.destinatario_email,tentativa:n.tentativa,resultado:n.resultado,erro:n.erro,criadoEm:n.criado_em,
    company:{razaoSocial:n.razao_social||'Organização'},donation:{id:n.doacao_id,titulo:n.titulo,situacao:n.situacao,category:{nome:n.categoria||'Outros'}} })));
});

app.get('/api/painel/resumo', requer(), (req, res) => {
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  if (!organizacao) return res.json({ publicadas:0,recebidas:0,realizadas:0,aprovadas:0,recentes:[],notificacoes:0 });
  const publicadas = db.prepare('SELECT COUNT(*) c FROM doacoes WHERE organizacao_id=?').get(organizacao.id).c;
  const realizadas = db.prepare('SELECT COUNT(*) c FROM solicitacoes WHERE solicitante_org_id=?').get(organizacao.id).c;
  const recebidas = db.prepare(`SELECT COUNT(*) c FROM solicitacoes s JOIN doacoes d ON d.id=s.doacao_id WHERE d.organizacao_id=?`).get(organizacao.id).c;
  const aprovadas = db.prepare("SELECT COUNT(*) c FROM solicitacoes WHERE solicitante_org_id=? AND situacao='APROVADA'").get(organizacao.id).c;
  const notificacoes = db.prepare('SELECT COUNT(*) c FROM notificacoes WHERE organizacao_id=?').get(organizacao.id).c;
  res.json({ publicadas,recebidas,realizadas,aprovadas,recentes:[],notificacoes });
});

const distDir = path.join(raizProjeto, 'dist', 'NexoDoa');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

module.exports = app;
