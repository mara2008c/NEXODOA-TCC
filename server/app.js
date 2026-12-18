const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const nodemailer = require('nodemailer');
const { ANIMALS: animaisBase } = require('@avatar-generator/style-animals');
const ANIMALS = [
  ...animaisBase,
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
];
const AVATAR_IDS = new Set([
  ...ANIMALS,
  ...['f', 'm'].flatMap((prefixo) =>
    Array.from({ length: 28 }, (_, indice) => `${prefixo}-${String(indice + 1).padStart(2, '0')}`),
  ),
]);
const AVATAR_PADRAO = 'cat';
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { criarBanco } = require('./database');
const { executarMigrations } = require('./migrations');
const {
  banco,
  uploads,
  evidenciasModeracao,
  cookieSessao,
  raizProjeto,
} = require('./config');
const {
  enviarVerificacaoEmail,
  enviarRecuperacaoSenha,
  enviarConfirmacaoAlteracaoEmail,
  enviarEmailAutenticacao,
  smtpConfigurado,
  diagnosticarEmail,
} = require('./email');
const { criarLimitador, chaveRequisicao } = require('./rate-limit');

const app = express();
const COOKIE = cookieSessao;
const emailsDemonstracao = new Set([
  'admin@nexodoa.local',
  'usuario@nexodoa.local',
  'demo.ong@nexodoa.local',
  'demo.empresa@nexodoa.local',
  'demo.admin@nexodoa.local',
]);
const acessoDemoHabilitado = process.env.DEMO_ACCESS_ENABLED === 'true';
const caminhoBancoDemo = process.env.DEMO_DATABASE_PATH?.trim();
if (acessoDemoHabilitado) {
  if (process.env.BOOTSTRAP_ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_PASSWORD) {
    throw new Error('Remova as credenciais administrativas normais antes de iniciar uma instância demo.');
  }
  if (!caminhoBancoDemo) {
    throw new Error('DEMO_DATABASE_PATH deve apontar para um banco exclusivo da demonstração.');
  }
  if (path.resolve(caminhoBancoDemo) === path.resolve(banco)) {
    throw new Error('A base demonstrativa não pode ser a mesma base dos usuários normais.');
  }
}
const uploadsDir = uploads;
fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(evidenciasModeracao, { recursive: true });

const origensPermitidas = new Set([
  'http://127.0.0.1:4200',
  'http://localhost:4200',
  ...(process.env.APP_URL || process.env.RENDER_EXTERNAL_URL
    ? [process.env.APP_URL || process.env.RENDER_EXTERNAL_URL]
    : []),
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

const db = criarBanco(acessoDemoHabilitado ? path.resolve(caminhoBancoDemo) : undefined);

const diasRetencaoEvidencias = 180;

const contasDemo = {
  ONG: {
    id: 'demo-tcc-ong',
    email: 'demo.ong@nexodoa.local',
    nome: 'DEMONSTRAÇÃO - ONG Esperança',
    perfil: 'ORGANIZACAO_RECEPTORA',
    organizacaoId: 'demo-tcc-ong-org',
    tipo: 'ONG',
    cnpj: '00000000000001',
    descricao: 'Organização fictícia para apresentação acadêmica.',
  },
  EMPRESA: {
    id: 'demo-tcc-empresa',
    email: 'demo.empresa@nexodoa.local',
    nome: 'DEMONSTRAÇÃO - Empresa Parceira',
    perfil: 'EMPRESA_DOADORA',
    organizacaoId: 'demo-tcc-empresa-org',
    tipo: 'EMPRESA',
    cnpj: '00000000000002',
    descricao: 'Empresa fictícia para apresentação acadêmica.',
  },
  ADMIN: {
    id: 'demo-tcc-admin',
    email: 'demo.admin@nexodoa.local',
    nome: 'DEMONSTRAÇÃO - Administração',
    perfil: 'ADMIN',
  },
};

function prepararAmbienteDemo() {
  db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO demo_instancia(id) VALUES('nexodoa-tcc')").run();

    for (const conta of Object.values(contasDemo)) {
      const existente = db.prepare('SELECT id,perfil,demonstracao FROM usuarios WHERE email=? OR id=?')
        .get(conta.email, conta.id);
      if (existente && (existente.id !== conta.id || existente.perfil !== conta.perfil || existente.demonstracao !== 1)) {
        throw new Error(`O registro reservado da demonstração está ocupado: ${conta.id}.`);
      }
      if (!existente) {
        db.prepare(`INSERT INTO usuarios(
          id,nome,email,senha_hash,perfil,telefone,avatar_id,email_verificado,bloqueado,aceitou_termos,demonstracao
        ) VALUES(?,?,?,?,?,'','cat',1,0,1,1)`).run(
          conta.id,
          conta.nome,
          conta.email,
          bcrypt.hashSync(crypto.randomBytes(48).toString('hex'), 12),
          conta.perfil,
        );
      }

      if (conta.organizacaoId) {
        const organizacaoExistente = db.prepare('SELECT usuario_id FROM organizacoes WHERE id=? OR usuario_id=?')
          .get(conta.organizacaoId, conta.id);
        if (organizacaoExistente && organizacaoExistente.usuario_id !== conta.id) {
          throw new Error(`A organização reservada da demonstração está ocupada: ${conta.organizacaoId}.`);
        }
        if (!organizacaoExistente) {
          db.prepare(`INSERT INTO organizacoes(
            id,usuario_id,tipo,razao_social,cnpj,responsavel,endereco,cidade,estado,descricao,ativa
          ) VALUES(?,?,?,?,?,'','Rua da Demonstração, 100','São Paulo','SP',?,1)`).run(
            conta.organizacaoId,
            conta.id,
            conta.tipo,
            conta.nome,
            conta.cnpj,
            conta.descricao,
          );
        }
        db.prepare('INSERT OR IGNORE INTO preferencias_notificacao(organizacao_id,ativo) VALUES(?,1)')
          .run(conta.organizacaoId);
      }
    }

    db.prepare(`INSERT OR IGNORE INTO doacoes(
      id,organizacao_id,categoria_id,titulo,descricao,quantidade,conservacao,cidade,estado,situacao
    ) VALUES('demo-tcc-doacao-01','demo-tcc-empresa-org','cat-3',
      'DEMONSTRAÇÃO - Kits de higiene','Registro fictício para apresentação do catálogo.',
      '25 kits','NOVO','São Paulo','SP','DISPONIVEL')`).run();
  })();
}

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

executarMigrations(db);

const limiteLoginIp = criarLimitador({ db, janelaMs: 15 * 60e3, maximo: 20 });
const limiteLoginEmail = criarLimitador({ db, janelaMs: 15 * 60e3, maximo: 5 });
const limiteAcessoDemo = criarLimitador({ db, janelaMs: 15 * 60e3, maximo: 20 });
const limiteCadastroIp = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 5 });
const limiteRecuperacaoIp = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 10 });
const limiteRecuperacaoEmail = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 5 });
const limiteVerificacaoIp = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 10 });
const limiteVerificacaoEmail = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 5 });
const limiteDenunciaIp = criarLimitador({ db, janelaMs: 24 * 60 * 60e3, maximo: 20 });
const limiteDenunciaUsuario = criarLimitador({ db, janelaMs: 24 * 60 * 60e3, maximo: 5 });
const limiteRecursoIp = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 10 });
const limiteRecursoUsuario = criarLimitador({ db, janelaMs: 24 * 60 * 60e3, maximo: 3 });
const limiteModeracaoAdmin = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 60 });
const limiteAlteracaoEmail = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 3 });
const limiteSuporte = criarLimitador({ db, janelaMs: 60 * 60e3, maximo: 5 });

const colunasUsuario = new Set(
  db.prepare('PRAGMA table_info(usuarios)').all().map(({ name }) => name),
);
if (!colunasUsuario.has('foto')) {
  db.prepare('ALTER TABLE usuarios ADD COLUMN foto TEXT').run();
}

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

if (acessoDemoHabilitado) prepararAmbienteDemo();

const adminInicialEmail = (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
const adminInicialSenha = process.env.BOOTSTRAP_ADMIN_PASSWORD || '';
if (Boolean(adminInicialEmail) !== Boolean(adminInicialSenha)) {
  throw new Error('Configure BOOTSTRAP_ADMIN_EMAIL e BOOTSTRAP_ADMIN_PASSWORD juntos.');
}
if (adminInicialEmail) {
  if (!/^\S+@\S+\.\S+$/.test(adminInicialEmail)) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL deve ser um endereço válido.');
  }
  if (process.env.NODE_ENV === 'production' && emailsDemonstracao.has(adminInicialEmail)) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL deve ser um endereço administrativo próprio.');
  }
  if (adminInicialSenha.length < 12 || Buffer.byteLength(adminInicialSenha, 'utf8') > 72) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD deve ter entre 12 e 72 bytes.');
  }

  const adminExistente = db.prepare('SELECT perfil FROM usuarios WHERE email=?').get(adminInicialEmail);
  if (adminExistente && adminExistente.perfil !== 'ADMIN') {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL já pertence a uma conta não administrativa.');
  }
  if (!adminExistente) {
    db.prepare('INSERT INTO usuarios(id,nome,email,senha_hash,perfil,telefone,email_verificado,bloqueado,aceitou_termos) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(crypto.randomUUID(), 'Administrador', adminInicialEmail, bcrypt.hashSync(adminInicialSenha, 10), 'ADMIN', '', 1, 0, 1);
  }
}

const administradorDeProducao = db.prepare(`
  SELECT id FROM usuarios
  WHERE perfil='ADMIN' AND demonstracao=0 AND email NOT IN ('admin@nexodoa.local','usuario@nexodoa.local')
  LIMIT 1
`).get();
if (process.env.NODE_ENV === 'production' && !administradorDeProducao && !acessoDemoHabilitado) {
  throw new Error('Configure uma conta administrativa por BOOTSTRAP_ADMIN_EMAIL e BOOTSTRAP_ADMIN_PASSWORD.');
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
function codigoVerificacaoSeguro() {
  return String(crypto.randomInt(100000, 1000000));
}
const categoriasViolacao = [
  'VIOLENCIA_SEXUAL',
  'ASSEDIO_SEXUAL',
  'IMPORTUNACAO_SEXUAL',
  'PERSEGUICAO_STALKING',
  'AMEACAS_INTIMIDACAO',
  'VIOLENCIA_FISICA',
  'DISCURSO_DE_ODIO_DISCRIMINACAO',
  'EXPLORACAO_ABUSO_MENORES',
  'EXTORSAO_CHANTAGEM',
  'DIVULGACAO_INTIMA_NAO_CONSENTIDA',
  'FRAUDE_GOLPES',
  'ASSEDIO_PERSISTENTE',
  'OUTRAS_VIOLACOES_GRAVES',
];
const tiposPenalidade = [
  'ADVERTENCIA',
  'RESTRICAO_TEMPORARIA',
  'SUSPENSAO_TEMPORARIA',
  'BANIMENTO_DEFINITIVO',
];
const categoriasNotificacao = [
  'novasMensagens',
  'atualizacoesPublicacoes',
  'comentariosInteracoes',
  'doacoesRecebidas',
  'atualizacoesCampanhas',
  'avisosPlataforma',
  'segurancaConta',
  'novidades',
];
const canaisNotificacao = ['email', 'whatsapp', 'plataforma'];
const preferenciasUsuarioPadrao = {
  notificacoes: {
    canais: { email: true, whatsapp: false, plataforma: true },
    categorias: Object.fromEntries(categoriasNotificacao.map((categoria) => [
      categoria,
      { email: true, whatsapp: false, plataforma: true },
    ])),
    whatsappNumero: '',
    whatsappConsentimento: false,
  },
  acessibilidade: {
    tamanhoFonte: 'padrao',
    altoContraste: false,
    reduzirAnimacoes: false,
    legibilidade: false,
  },
  aparencia: { tema: 'escuro' },
  privacidade: { compartilharTelefone: true },
  gerais: { lembrarCategoria: true, categoriaInicial: 'conta' },
};

function objeto(valor) {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor) ? valor : {};
}
function booleano(valor, padrao) {
  return typeof valor === 'boolean' ? valor : padrao;
}
function mesclarPreferenciasUsuario(valor, base = preferenciasUsuarioPadrao) {
  const entrada = objeto(valor);
  const notificacoes = objeto(entrada.notificacoes);
  const baseNotificacoes = base.notificacoes;
  const categorias = objeto(notificacoes.categorias);
  const acessibilidade = objeto(entrada.acessibilidade);
  const aparencia = objeto(entrada.aparencia);
  const privacidade = objeto(entrada.privacidade);
  const gerais = objeto(entrada.gerais);
  const tema = ['escuro', 'claro', 'sistema'].includes(aparencia.tema)
    ? aparencia.tema
    : base.aparencia.tema;
  const tamanhoFonte = ['menor', 'padrao', 'maior'].includes(acessibilidade.tamanhoFonte)
    ? acessibilidade.tamanhoFonte
    : base.acessibilidade.tamanhoFonte;

  return {
    notificacoes: {
      canais: Object.fromEntries(canaisNotificacao.map((canal) => [
        canal,
        booleano(objeto(notificacoes.canais)[canal], baseNotificacoes.canais[canal]),
      ])),
      categorias: Object.fromEntries(categoriasNotificacao.map((categoria) => {
        const entradaCategoria = objeto(categorias[categoria]);
        const padraoCategoria = baseNotificacoes.categorias[categoria];
        return [categoria, Object.fromEntries(canaisNotificacao.map((canal) => [
          canal,
          booleano(entradaCategoria[canal], padraoCategoria[canal]),
        ]))];
      })),
      whatsappNumero: typeof notificacoes.whatsappNumero === 'string'
        ? notificacoes.whatsappNumero.replace(/[^0-9+]/g, '').slice(0, 30)
        : baseNotificacoes.whatsappNumero,
      whatsappConsentimento: booleano(
        notificacoes.whatsappConsentimento,
        baseNotificacoes.whatsappConsentimento,
      ),
    },
    acessibilidade: {
      tamanhoFonte,
      altoContraste: booleano(acessibilidade.altoContraste, base.acessibilidade.altoContraste),
      reduzirAnimacoes: booleano(acessibilidade.reduzirAnimacoes, base.acessibilidade.reduzirAnimacoes),
      legibilidade: booleano(acessibilidade.legibilidade, base.acessibilidade.legibilidade),
    },
    aparencia: { tema },
    privacidade: {
      compartilharTelefone: booleano(
        privacidade.compartilharTelefone,
        base.privacidade.compartilharTelefone,
      ),
    },
    gerais: {
      lembrarCategoria: booleano(gerais.lembrarCategoria, base.gerais.lembrarCategoria),
      categoriaInicial: [
        'conta',
        'notificacoes',
        'privacidade',
        'acessibilidade',
        'aparencia',
        'ajuda',
        'gerais',
      ].includes(gerais.categoriaInicial)
        ? gerais.categoriaInicial
        : base.gerais.categoriaInicial,
    },
  };
}
function preferenciaUsuario(usuarioId) {
  const linha = db.prepare('SELECT configuracoes_json FROM preferencias_usuario WHERE usuario_id=?').get(usuarioId);
  if (!linha) return mesclarPreferenciasUsuario({});
  try {
    return mesclarPreferenciasUsuario(JSON.parse(linha.configuracoes_json));
  } catch (falha) {
    console.error('Preferências de usuário inválidas no banco:', {
      usuarioId,
      mensagem: falha.message || String(falha),
    });
    const erro = new Error('As preferências armazenadas são inválidas.');
    erro.code = 'PREFERENCIAS_INVALIDAS';
    throw erro;
  }
}
function obterPreferenciasApi(usuarioId, res) {
  try {
    return preferenciaUsuario(usuarioId);
  } catch (erro) {
    if (erro.code !== 'PREFERENCIAS_INVALIDAS') throw erro;
    res.status(500).json({
      codigo: 'PREFERENCIAS_INVALIDAS',
      mensagem: 'Não foi possível ler as preferências salvas. Nenhuma alteração foi aplicada.',
    });
    return null;
  }
}
function salvarPreferenciaUsuario(usuarioId, preferencias) {
  db.prepare(`INSERT INTO preferencias_usuario(usuario_id,configuracoes_json,atualizado_em)
    VALUES(?,?,?) ON CONFLICT(usuario_id) DO UPDATE SET
      configuracoes_json=excluded.configuracoes_json,atualizado_em=excluded.atualizado_em`)
    .run(usuarioId, JSON.stringify(preferencias), agora());
}
function registrarAuditoriaModeracao({
  atorId = null,
  alvoId = null,
  denunciaId = null,
  penalidadeId = null,
  recursoId = null,
  acao,
  detalhes,
}) {
  db.prepare(`INSERT INTO moderacao_auditoria(
    id,ator_id,alvo_id,denuncia_id,penalidade_id,recurso_id,acao,detalhes
  ) VALUES(?,?,?,?,?,?,?,?)`).run(
    uid(),
    atorId,
    alvoId,
    denunciaId,
    penalidadeId,
    recursoId,
    acao,
    texto(detalhes, 2000),
  );
}
function penalidadesAtivas(usuarioId) {
  const instante = agora();
  db.prepare(`UPDATE moderacao_penalidades SET situacao='EXPIRADA'
    WHERE usuario_id=? AND situacao='ATIVA' AND expira_em IS NOT NULL AND expira_em<=?`)
    .run(usuarioId, instante);
  return db.prepare(`SELECT * FROM moderacao_penalidades
    WHERE usuario_id=? AND situacao='ATIVA' AND (expira_em IS NULL OR expira_em>?)
    ORDER BY criada_em DESC`).all(usuarioId, instante);
}
function sincronizarBloqueioUsuario(usuarioId) {
  const usuario = db.prepare('SELECT id,perfil,bloqueado FROM usuarios WHERE id=?').get(usuarioId);
  if (!usuario) return { bloqueado: true, penalidade: null };
  const penalidades = penalidadesAtivas(usuarioId);
  const penalidadeBloqueante = penalidades.find((item) =>
    ['SUSPENSAO_TEMPORARIA', 'BANIMENTO_DEFINITIVO'].includes(item.tipo),
  ) || null;
  const organizacao = db.prepare('SELECT ativa FROM organizacoes WHERE usuario_id=?').get(usuarioId);
  const bloqueado = Boolean(
    penalidadeBloqueante ||
    organizacao?.ativa === 0 ||
    (!organizacao && usuario.perfil !== 'ADMIN' && usuario.bloqueado),
  );
  db.prepare('UPDATE usuarios SET bloqueado=? WHERE id=?').run(bloqueado ? 1 : 0, usuarioId);
  if (bloqueado) db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(usuarioId);
  return { bloqueado, penalidade: penalidadeBloqueante, penalidades };
}
function restricaoAtiva(usuarioId) {
  return db.prepare(`SELECT id,expira_em,motivo FROM moderacao_penalidades
    WHERE usuario_id=? AND tipo='RESTRICAO_TEMPORARIA' AND situacao='ATIVA'
      AND (expira_em IS NULL OR expira_em>?) ORDER BY criada_em DESC LIMIT 1`)
    .get(usuarioId, agora());
}
function renovarRetencaoEvidencias(denunciaId) {
  if (!denunciaId) return;
  const denuncia = db.prepare('SELECT situacao FROM denuncias_usuarios WHERE id=?').get(denunciaId);
  if (!denuncia) return;
  const retencaoAte = ['CONFIRMADA','IMPROCEDENTE','ARQUIVADA'].includes(denuncia.situacao)
    ? new Date(Date.now() + diasRetencaoEvidencias * 24 * 60 * 60e3).toISOString()
    : null;
  db.prepare(`UPDATE denuncias_evidencias SET retencao_ate=?
    WHERE denuncia_id=? AND preservacao_legal=0`).run(retencaoAte, denunciaId);
}
function expirarEvidenciasModeracao() {
  const expiradas = db.prepare(`SELECT e.* FROM denuncias_evidencias e
    JOIN denuncias_usuarios d ON d.id=e.denuncia_id
    WHERE e.preservacao_legal=0 AND e.retencao_ate IS NOT NULL AND e.retencao_ate<=?
      AND d.situacao IN ('CONFIRMADA','IMPROCEDENTE','ARQUIVADA')
      AND NOT EXISTS (
        SELECT 1 FROM moderacao_penalidades p
        WHERE p.denuncia_id=d.id AND p.situacao='ATIVA'
      )
      AND NOT EXISTS (
        SELECT 1 FROM moderacao_recursos r
        JOIN moderacao_penalidades p ON p.id=r.penalidade_id
        WHERE p.denuncia_id=d.id AND r.situacao='PENDENTE'
      )`).all(agora());
  for (const evidencia of expiradas) {
    const arquivo = path.resolve(evidenciasModeracao, evidencia.arquivo_nome);
    const diretorio = `${path.resolve(evidenciasModeracao)}${path.sep}`;
    if (!arquivo.startsWith(diretorio)) {
      console.error('Caminho inválido durante retenção de evidência:', evidencia.id);
      continue;
    }
    try {
      if (fs.existsSync(arquivo)) fs.unlinkSync(arquivo);
      db.transaction(() => {
        db.prepare('DELETE FROM denuncias_evidencias WHERE id=? AND preservacao_legal=0').run(evidencia.id);
        registrarAuditoriaModeracao({
          denunciaId: evidencia.denuncia_id,
          acao: 'EVIDENCIA_EXPIRADA',
          detalhes: `Evidência ${evidencia.id} removida após ${diasRetencaoEvidencias} dias de retenção e encerramento do caso.`,
        });
      })();
    } catch (falha) {
      console.error('Falha ao expirar evidência de moderação:', {
        evidenciaId: evidencia.id,
        codigo: falha.code || 'ERRO_RETENCAO',
        mensagem: falha.message || String(falha),
      });
    }
  }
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
  if (!usuario) return null;
  const fotoLegada = usuario.foto && !usuario.foto.startsWith('animal:') && !usuario.foto.startsWith('human:')
    ? usuario.foto
    : null;
  const avatarLegado = usuario.foto?.startsWith('animal:') || usuario.foto?.startsWith('human:')
    ? usuario.foto.slice(usuario.foto.indexOf(':') + 1)
    : null;
  const avatarId = AVATAR_IDS.has(usuario.avatar_id) ? usuario.avatar_id
    : AVATAR_IDS.has(avatarLegado) ? avatarLegado : AVATAR_PADRAO;
  const fotoUrl = usuario.foto_url || fotoLegada || null;
  return {
    id: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    perfil: usuario.perfil,
    telefone: usuario.telefone,
    demonstracao: usuario.demonstracao === 1,
    avatarId,
    fotoUrl,
    tipoImagem: fotoUrl ? 'foto' : 'avatar',
    foto: fotoUrl || `${avatarId.startsWith('f-') || avatarId.startsWith('m-') ? 'human' : 'animal'}:${avatarId}`,
  };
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
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && usuario.perfil !== 'ADMIN') {
      const restricao = restricaoAtiva(usuario.id);
      const permitidoDuranteRestricao =
        req.path === '/api/auth/sair' ||
        req.path === '/api/usuarios/me' ||
        req.path === '/api/denuncias' ||
        /^\/api\/doacoes\/[^/]+\/denuncias-usuario$/.test(req.path);
      if (restricao && !permitidoDuranteRestricao) {
        return res.status(403).json({
          codigo: 'CONTA_RESTRITA',
          mensagem: `Sua conta está temporariamente restrita: ${restricao.motivo}`,
          expiraEm: restricao.expira_em,
        });
      }
    }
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
    let preferenciasUsuario;
    try {
      preferenciasUsuario = preferenciaUsuario(destinatario.id);
    } catch (erro) {
      if (erro.code !== 'PREFERENCIAS_INVALIDAS') throw erro;
      falhas++;
      continue;
    }
    const categoriaPublicacao = preferenciasUsuario.notificacoes.categorias.atualizacoesPublicacoes;

    if ((!preferencia || preferencia.email_ativo !== 0) && categoriaPublicacao.email) {
      const jaRegistrada = db.prepare("SELECT id FROM notificacoes WHERE doacao_id=? AND destinatario_email=? AND canal='EMAIL' LIMIT 1").get(doacaoId, destinatario.email);
      if (!jaRegistrada) {
        const sucesso = await enviarEmail({ destinatario: destinatario.email, nome: destinatario.nome, doacao, publicador: doacao.publicador, organizacaoId: destinatario.organizacao_id });
        if (sucesso) enviadas++; else falhas++;
      }
    }

    if ((!preferencia || preferencia.interna_ativa !== 0) && categoriaPublicacao.plataforma) {
      const jaInterna = db.prepare('SELECT id FROM notificacoes_internas WHERE doacao_id=? AND organizacao_id=? LIMIT 1').get(doacaoId, destinatario.organizacao_id);
      if (!jaInterna) {
        db.prepare('INSERT INTO notificacoes_internas(id,organizacao_id,doacao_id,titulo,mensagem) VALUES(?,?,?,?,?)')
          .run(uid(), destinatario.organizacao_id, doacaoId, doacao.titulo, `Nova doação em ${doacao.categoria}: ${doacao.quantidade} em ${doacao.cidade}/${doacao.estado}.`);
        enviadas++;
      }
    }

    if (
      preferencia?.whatsapp_ativo === 1 &&
      preferencia.whatsapp_consentimento === 1 &&
      preferencia.whatsapp_numero &&
      categoriaPublicacao.whatsapp
    ) {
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
  const senha = typeof corpo.senha === 'string' ? corpo.senha : '';
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ mensagem: 'Informe um e-mail válido.' });
  if (senha.length < 8) return res.status(400).json({ mensagem: 'A senha deve ter pelo menos 8 caracteres.' });
  if (Buffer.byteLength(senha, 'utf8') > 72) return res.status(400).json({ mensagem: 'A senha deve ter no máximo 72 bytes.' });
  if (corpo.aceitouTermos !== true) return res.status(400).json({ mensagem: 'É necessário aceitar os termos de uso.' });
  const existente = db.prepare('SELECT email_verificado FROM usuarios WHERE email=?').get(email);
  if (existente) {
    return res.status(409).json(
      existente.email_verificado
        ? {
            codigo: 'EMAIL_JA_CADASTRADO',
            mensagem: 'Este e-mail já possui uma conta. Entre com suas credenciais.',
          }
        : {
            codigo: 'EMAIL_NAO_VERIFICADO',
            mensagem: 'Esta conta já foi criada e ainda aguarda confirmação. Entre com seus dados para reenviar o link.',
          },
    );
  }

  const usuarioId = uid();
  const organizacaoId = uid();
  const nome = tipo === 'EMPRESA_DOADORA' ? texto(corpo.razaoSocial, 160) : texto(corpo.nome, 160);
  const avatarId = corpo.avatarId === undefined ? AVATAR_PADRAO : texto(corpo.avatarId, 80);
  if (!AVATAR_IDS.has(avatarId)) return res.status(400).json({ mensagem: 'Selecione um avatar válido.' });
  if (!nome) return res.status(400).json({ mensagem: 'Informe o nome da organização.' });
  const codigoVerificacao = codigoVerificacaoSeguro();
  let etapaCriacao = 'conta';
  try {
    db.transaction(() => {
      db.prepare('INSERT INTO usuarios(id,nome,email,senha_hash,perfil,telefone,avatar_id,email_verificado,bloqueado,aceitou_termos) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(usuarioId, nome, email, bcrypt.hashSync(senha, 10), perfil, texto(corpo.telefone, 30), avatarId, 0, 0, 1);
      etapaCriacao = 'perfil';
      db.prepare(`INSERT INTO organizacoes(id,usuario_id,tipo,razao_social,cnpj,responsavel,endereco,cidade,estado,descricao,ativa)
        VALUES(?,?,?,?,?,?,?,?,?,?,1)`).run(organizacaoId, usuarioId, tipo === 'EMPRESA_DOADORA' ? 'EMPRESA' : 'ONG', nome,
        texto(corpo.cnpj || corpo.identificacao, 24), texto(corpo.responsavel, 120), texto(corpo.endereco, 200),
        texto(corpo.cidade, 80), texto(corpo.estado, 2).toUpperCase(), texto(corpo.descricao, 1000));
      db.prepare('INSERT INTO preferencias_notificacao(organizacao_id,ativo) VALUES(?,1)').run(organizacaoId);
      etapaCriacao = 'confirmacao';
      db.prepare('INSERT INTO tokens_verificacao_email(token_hash,usuario_id,expira_em) VALUES(?,?,?)')
        .run(hashToken(codigoVerificacao), usuarioId, new Date(Date.now() + 24 * 3600e3).toISOString());
    })();
  } catch (falha) {
    const duplicada = db.prepare('SELECT email_verificado FROM usuarios WHERE email=?').get(email);
    if (duplicada) {
      return res.status(409).json(
        duplicada.email_verificado
          ? {
              codigo: 'EMAIL_JA_CADASTRADO',
              mensagem: 'Este e-mail já possui uma conta. Entre com suas credenciais.',
            }
          : {
              codigo: 'EMAIL_NAO_VERIFICADO',
              mensagem: 'Esta conta já foi criada e ainda aguarda confirmação. Entre com seus dados para reenviar o link.',
            },
      );
    }

    console.error('Falha ao criar conta e perfil:', {
      etapa: etapaCriacao,
      codigo: falha.code || 'ERRO_BANCO',
      mensagem: falha.message || String(falha),
    });
    const codigo = etapaCriacao === 'perfil'
      ? 'FALHA_CRIACAO_PERFIL'
      : etapaCriacao === 'confirmacao'
        ? 'FALHA_CRIACAO_CONFIRMACAO'
        : 'FALHA_CRIACAO_CONTA';
    const mensagem = etapaCriacao === 'perfil'
      ? 'Não foi possível criar o perfil da conta. Nenhum cadastro foi concluído.'
      : etapaCriacao === 'confirmacao'
        ? 'Não foi possível preparar a confirmação da conta. Nenhum cadastro foi concluído.'
        : 'Não foi possível criar a conta. Nenhum cadastro foi concluído.';
    return res.status(500).json({ codigo, mensagem });
  }

  try {
    const resultadoEmail = await enviarVerificacaoEmail({
      destinatario: email,
      nome,
      codigo: codigoVerificacao,
    });
    console.info('Servidor SMTP aceitou solicitação de verificação.', {
      destinatarioHash: hashToken(email),
      messageId: resultadoEmail.messageId,
      usuarioId,
    });
  } catch (falha) {
    console.error('Falha ao enviar verificação de e-mail:', {
      destinatarioHash: hashToken(email),
      codigo: falha.code || 'ERRO_ENVIO_EMAIL',
      mensagem: falha.message || String(falha),
      ausentes: falha.ausentes,
      problemas: falha.problemas,
      messageId: falha.messageId || null,
      etapa: 'envio_smtp',
    });
    const codigoErro = falha.code === 'EMAIL_NAO_CONFIGURADO'
      ? 'EMAIL_NAO_CONFIGURADO'
      : 'FALHA_ENVIO_EMAIL';
    return res.status(503).json({
      codigo: codigoErro,
      contaPendente: true,
      mensagem: codigoErro === 'EMAIL_NAO_CONFIGURADO'
        ? 'A conta foi criada e está pendente. O serviço de e-mail não está configurado; solicite um novo código após a configuração.'
        : 'A conta foi criada e está pendente, mas o provedor não aceitou o e-mail. Solicite um novo código.',
    });
  }

  res.status(201).json({
    usuario: null,
    verificacaoEmailEnviada: true,
    statusEnvio: 'aceito_pelo_servidor_smtp',
  });
});

app.post('/api/auth/entrar', (req, res) => {
  const corpo = req.body || {};
  const email = texto(corpo.email, 160).toLowerCase();
  if (limitar(req, res, limiteLoginIp, 'login-ip')) return;
  if (limitar(req, res, limiteLoginEmail, `login:${email}`)) return;

  if (process.env.NODE_ENV === 'production' && emailsDemonstracao.has(email)) {
    return res.status(404).json({
      codigo: 'CONTA_INEXISTENTE',
      mensagem: 'Não encontramos uma conta com este e-mail.',
    });
  }

  const usuario = db.prepare('SELECT * FROM usuarios WHERE email=?').get(email);
  const senha = typeof corpo.senha === 'string' ? corpo.senha : '';
  if (!usuario) {
    return res.status(404).json({
      codigo: 'CONTA_INEXISTENTE',
      mensagem: 'Não encontramos uma conta com este e-mail.',
    });
  }
  const senhaValida = bcrypt.compareSync(senha, usuario.senha_hash) ||
    (senha.trim() !== senha && bcrypt.compareSync(senha.trim(), usuario.senha_hash));
  if (!senhaValida) {
    return res.status(401).json({
      codigo: 'SENHA_INCORRETA',
      mensagem: 'A senha informada está incorreta.',
    });
  }
  const estadoModeracao = sincronizarBloqueioUsuario(usuario.id);
  if (estadoModeracao.bloqueado) {
    const penalidade = estadoModeracao.penalidade;
    return res.status(403).json({
      codigo: penalidade?.tipo === 'BANIMENTO_DEFINITIVO'
        ? 'CONTA_BANIDA'
        : penalidade
          ? 'CONTA_SUSPENSA'
          : 'CONTA_BLOQUEADA',
      mensagem: penalidade
        ? `A conta está ${penalidade.tipo === 'BANIMENTO_DEFINITIVO' ? 'banida' : 'suspensa'}: ${penalidade.motivo}`
        : 'Esta conta está bloqueada pela administração.',
      penalidadeId: penalidade?.id || null,
      expiraEm: penalidade?.expira_em || null,
    });
  }
  if (!usuario.email_verificado) {
    return res.status(403).json({
      codigo: 'EMAIL_NAO_VERIFICADO',
      mensagem: 'Seu e-mail ainda não foi confirmado. Reenvie o link de confirmação para entrar.',
    });
  }
  const token = uid();
  db.prepare('INSERT INTO sessoes(token,usuario_id,expira_em) VALUES(?,?,?)').run(token, usuario.id, new Date(Date.now() + 7 * 864e5).toISOString());
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 864e5 });
  res.json({ usuario: usuarioPublico(usuario) });
});

app.patch('/api/usuarios/me/avatar', requer(), (req, res) => {
  const avatarId = texto(req.body?.avatarId ?? req.body?.animal, 80);
  if (!AVATAR_IDS.has(avatarId)) {
    return res.status(400).json({ mensagem: 'Selecione um avatar válido.' });
  }
  db.prepare('UPDATE usuarios SET avatar_id=? WHERE id=?').run(avatarId, req.usuario.id);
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

app.get('/api/usuarios/me/preferencias', requer(), (req, res) => {
  const preferencias = obterPreferenciasApi(req.usuario.id, res);
  if (!preferencias) return;
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  const canaisOrganizacao = organizacao
    ? db.prepare('SELECT * FROM preferencias_notificacao WHERE organizacao_id=?').get(organizacao.id)
    : null;
  if (canaisOrganizacao) {
    preferencias.notificacoes.canais.email = canaisOrganizacao.email_ativo === 1;
    preferencias.notificacoes.canais.plataforma = canaisOrganizacao.interna_ativa === 1;
    preferencias.notificacoes.canais.whatsapp = canaisOrganizacao.whatsapp_ativo === 1;
    preferencias.notificacoes.whatsappNumero = canaisOrganizacao.whatsapp_numero || '';
    preferencias.notificacoes.whatsappConsentimento = canaisOrganizacao.whatsapp_consentimento === 1;
  }
  const usuario = db.prepare('SELECT email_verificado FROM usuarios WHERE id=?').get(req.usuario.id);
  res.json({
    configuracoes: preferencias,
    emailVerificado: usuario.email_verificado === 1,
    whatsappDisponivel: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      process.env.WHATSAPP_TEMPLATE_NAME
    ),
    suporteDisponivel: Boolean(process.env.SUPPORT_EMAIL && smtpConfigurado()),
    atualizadoEm: db.prepare('SELECT atualizado_em FROM preferencias_usuario WHERE usuario_id=?')
      .get(req.usuario.id)?.atualizado_em ?? null,
  });
});

app.put('/api/usuarios/me/preferencias', requer(), (req, res) => {
  const configuracoes = req.body?.configuracoes;
  if (!configuracoes || typeof configuracoes !== 'object' || Array.isArray(configuracoes)) {
    return res.status(400).json({ mensagem: 'As preferências enviadas são inválidas.' });
  }
  const preferenciasExistentes = obterPreferenciasApi(req.usuario.id, res);
  if (!preferenciasExistentes) return;
  const preferencias = mesclarPreferenciasUsuario(configuracoes, preferenciasExistentes);
  const whatsappDisponivel = Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN &&
    process.env.WHATSAPP_PHONE_NUMBER_ID &&
    process.env.WHATSAPP_TEMPLATE_NAME
  );
  const canais = preferencias.notificacoes.canais;
  const numeroWhatsapp = preferencias.notificacoes.whatsappNumero.replace(/\D/g, '');
  if (canais.whatsapp && !whatsappDisponivel) {
    return res.status(503).json({
      codigo: 'WHATSAPP_NAO_CONFIGURADO',
      mensagem: 'O canal WhatsApp ainda não está configurado pela plataforma.',
    });
  }
  if (
    canais.whatsapp &&
    (!preferencias.notificacoes.whatsappConsentimento || numeroWhatsapp.length < 8)
  ) {
    return res.status(400).json({
      mensagem: 'Informe um número válido e confirme o consentimento para ativar o WhatsApp.',
    });
  }

  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
  db.transaction(() => {
    salvarPreferenciaUsuario(req.usuario.id, preferencias);
    if (organizacao) {
      const emailAtivo = canais.email ? 1 : 0;
      const internaAtiva = canais.plataforma ? 1 : 0;
      const whatsappAtivo = canais.whatsapp ? 1 : 0;
      const ativo = emailAtivo || internaAtiva || whatsappAtivo ? 1 : 0;
      db.prepare(`INSERT INTO preferencias_notificacao(
        organizacao_id,ativo,email_ativo,interna_ativa,whatsapp_ativo,
        whatsapp_consentimento,whatsapp_numero
      ) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(organizacao_id) DO UPDATE SET
        ativo=excluded.ativo,email_ativo=excluded.email_ativo,
        interna_ativa=excluded.interna_ativa,whatsapp_ativo=excluded.whatsapp_ativo,
        whatsapp_consentimento=excluded.whatsapp_consentimento,
        whatsapp_numero=excluded.whatsapp_numero`).run(
        organizacao.id,
        ativo,
        emailAtivo,
        internaAtiva,
        whatsappAtivo,
        preferencias.notificacoes.whatsappConsentimento ? 1 : 0,
        numeroWhatsapp,
      );
    }
  })();
  res.json({
    configuracoes: preferencias,
    atualizadoEm: db.prepare('SELECT atualizado_em FROM preferencias_usuario WHERE usuario_id=?')
      .get(req.usuario.id).atualizado_em,
  });
});

app.get('/api/usuarios/me/sessoes', requer(), (req, res) => {
  const tokenAtual = req.cookies?.[COOKIE];
  const sessoes = db.prepare(`SELECT
    COUNT(*) total,
    SUM(CASE WHEN token<>? THEN 1 ELSE 0 END) outras
    FROM sessoes WHERE usuario_id=? AND expira_em>?`)
    .get(tokenAtual, req.usuario.id, agora());
  res.json({
    sessaoAtualAtiva: Boolean(tokenAtual),
    totalAtivas: sessoes.total || 0,
    outrasSessoes: sessoes.outras || 0,
    historicoAcessosDisponivel: false,
  });
});

app.delete('/api/usuarios/me/sessoes/outras', requer(), (req, res) => {
  const tokenAtual = req.cookies?.[COOKIE];
  const removidas = db.prepare('DELETE FROM sessoes WHERE usuario_id=? AND token<>?')
    .run(req.usuario.id, tokenAtual);
  res.json({ sessoesRevogadas: removidas.changes });
});

app.post('/api/suporte', requer(), async (req, res) => {
  if (limitar(req, res, limiteSuporte, `suporte:${req.usuario.id}`)) return;
  const assunto = texto(req.body?.assunto, 120).replace(/[\r\n]+/g, ' ');
  const descricao = texto(req.body?.descricao, 5000);
  if (assunto.length < 4 || descricao.length < 20) {
    return res.status(400).json({ mensagem: 'Informe um assunto e uma descrição com pelo menos 20 caracteres.' });
  }
  const destinatario = texto(process.env.SUPPORT_EMAIL, 254);
  if (!destinatario || !smtpConfigurado()) {
    return res.status(503).json({
      codigo: 'SUPORTE_NAO_CONFIGURADO',
      mensagem: 'O canal de suporte por e-mail ainda não está configurado pela plataforma.',
    });
  }
  try {
    await enviarEmailAutenticacao({
      destinatario,
      assunto: `[NexoDoa] ${assunto}`,
      texto: `Solicitação de suporte enviada pela conta ${req.usuario.id}.\nNome: ${req.usuario.nome}\nE-mail: ${req.usuario.email}\nPerfil: ${req.usuario.perfil}\n\n${descricao}`,
      responderPara: req.usuario.email,
    });
  } catch (falha) {
    console.error('Falha ao encaminhar solicitação de suporte:', {
      usuarioId: req.usuario.id,
      codigo: falha.code || 'ERRO_ENVIO_EMAIL',
      mensagem: falha.message || String(falha),
    });
    return res.status(503).json({ mensagem: 'Não foi possível encaminhar sua solicitação. Tente novamente mais tarde.' });
  }
  res.status(202).json({ mensagem: 'Solicitação encaminhada ao suporte.' });
});

app.post('/api/usuarios/me/alteracao-email', requer(), async (req, res) => {
  const email = texto(req.body?.email, 160).toLowerCase();
  const senha = typeof req.body?.senha === 'string' ? req.body.senha : '';
  if (limitar(req, res, limiteAlteracaoEmail, `alteracao-email:${req.usuario.id}`)) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ mensagem: 'Informe um endereço de e-mail válido.' });
  }
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=? AND excluido_em IS NULL').get(req.usuario.id);
  if (!bcrypt.compareSync(senha, usuario.senha_hash)) {
    return res.status(401).json({ codigo: 'REAUTENTICACAO_NECESSARIA', mensagem: 'A senha atual está incorreta.' });
  }
  if (email === usuario.email.toLowerCase()) {
    return res.status(400).json({ mensagem: 'Esse já é o e-mail cadastrado na conta.' });
  }
  if (db.prepare('SELECT id FROM usuarios WHERE email=? AND id<>?').get(email, usuario.id)) {
    return res.status(409).json({ codigo: 'EMAIL_JA_CADASTRADO', mensagem: 'Esse e-mail já está associado a outra conta.' });
  }
  if (!smtpConfigurado()) {
    return res.status(503).json({ codigo: 'EMAIL_NAO_CONFIGURADO', mensagem: 'A alteração depende do envio de e-mail, que não está configurado.' });
  }
  const token = tokenSeguro();
  const tokenHash = hashToken(token);
  db.transaction(() => {
    db.prepare('DELETE FROM tokens_alteracao_email WHERE usuario_id=?').run(usuario.id);
    db.prepare(`INSERT INTO tokens_alteracao_email(token_hash,usuario_id,novo_email,expira_em)
      VALUES(?,?,?,?)`).run(
      tokenHash,
      usuario.id,
      email,
      new Date(Date.now() + 60 * 60e3).toISOString(),
    );
  })();
  try {
    await enviarConfirmacaoAlteracaoEmail({ destinatario: email, nome: usuario.nome, token });
  } catch (falha) {
    db.prepare('DELETE FROM tokens_alteracao_email WHERE token_hash=?').run(tokenHash);
    console.error('Falha ao enviar confirmação de alteração de e-mail:', {
      destinatarioHash: hashToken(email),
      codigo: falha.code || 'ERRO_ENVIO_EMAIL',
      mensagem: falha.message || String(falha),
    });
    return res.status(503).json({
      codigo: 'FALHA_ENVIO_EMAIL',
      mensagem: 'Não foi possível enviar a confirmação ao novo endereço. O e-mail cadastrado não foi alterado.',
    });
  }
  res.status(202).json({ mensagem: 'Enviamos um link ao novo endereço. O e-mail da conta só muda após a confirmação.' });
});

app.post('/api/auth/confirmar-alteracao-email', (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const tokenHash = hashToken(token);
  const pendencia = db.prepare('SELECT * FROM tokens_alteracao_email WHERE token_hash=?')
    .get(tokenHash);
  if (!pendencia || pendencia.expira_em <= agora()) {
    if (pendencia) db.prepare('DELETE FROM tokens_alteracao_email WHERE token_hash=?').run(tokenHash);
    return res.status(400).json({ mensagem: 'O link de confirmação é inválido ou expirou.' });
  }
  const conflito = db.prepare('SELECT id FROM usuarios WHERE email=? AND id<>?')
    .get(pendencia.novo_email, pendencia.usuario_id);
  if (conflito) {
    db.prepare('DELETE FROM tokens_alteracao_email WHERE token_hash=?').run(tokenHash);
    return res.status(409).json({ mensagem: 'Esse endereço de e-mail já está associado a outra conta.' });
  }
  try {
    db.transaction(() => {
      const atualizacao = db.prepare(`UPDATE usuarios SET email=?,email_verificado=1
        WHERE id=? AND excluido_em IS NULL`).run(pendencia.novo_email, pendencia.usuario_id);
      if (atualizacao.changes !== 1) throw new Error('A conta não está disponível para alteração.');
      db.prepare('DELETE FROM tokens_alteracao_email WHERE token_hash=?').run(tokenHash);
      db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=?').run(pendencia.usuario_id);
      db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(pendencia.usuario_id);
    })();
  } catch (falha) {
    if (falha.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ mensagem: 'Esse endereço de e-mail já está associado a outra conta.' });
    }
    console.error('Falha ao confirmar alteração de e-mail:', {
      usuarioId: pendencia.usuario_id,
      codigo: falha.code || 'ERRO_BANCO',
      mensagem: falha.message || String(falha),
    });
    return res.status(500).json({ mensagem: 'Não foi possível concluir a alteração de e-mail.' });
  }
  res.clearCookie(COOKIE);
  res.json({ mensagem: 'O e-mail foi alterado e confirmado. Entre novamente com o novo endereço.' });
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

app.get('/api/auth/demo', (req, res) => {
  res.json({ habilitado: acessoDemoHabilitado });
});

app.post('/api/auth/demo', (req, res) => {
  if (!acessoDemoHabilitado) {
    return res.status(404).json({ mensagem: 'A demonstração não está habilitada neste ambiente.' });
  }
  if (limitar(req, res, limiteAcessoDemo, 'acesso-demo')) return;

  const perfilSolicitado = texto(req.body?.perfil, 20).toUpperCase();
  const contaDemo = contasDemo[perfilSolicitado];
  if (!contaDemo) {
    return res.status(400).json({ mensagem: 'Selecione um perfil de demonstração válido.' });
  }

  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=? AND email=? AND perfil=? AND demonstracao=1')
    .get(contaDemo.id, contaDemo.email, contaDemo.perfil);
  if (!usuario || usuario.bloqueado) {
    return res.status(503).json({ mensagem: 'A conta de demonstração não está disponível.' });
  }

  const token = uid();
  db.prepare('INSERT INTO sessoes(token,usuario_id,expira_em) VALUES(?,?,?)')
    .run(token, usuario.id, new Date(Date.now() + 4 * 3600e3).toISOString());
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 4 * 3600e3,
  });
  res.json({ usuario: usuarioPublico(usuario) });
});

app.delete('/api/usuarios/me', requer(), (req, res) => {
  const senha = typeof req.body?.senha === 'string' ? req.body.senha : '';
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.usuario.id);
  if (!senha || !bcrypt.compareSync(senha, usuario.senha_hash)) {
    return res.status(401).json({ codigo: 'REAUTENTICACAO_NECESSARIA', mensagem: 'A senha informada está incorreta.' });
  }
  if (
    usuario.perfil === 'ADMIN' &&
    db.prepare("SELECT COUNT(*) AS total FROM usuarios WHERE perfil='ADMIN' AND bloqueado=0 AND excluido_em IS NULL").get().total <= 1
  ) {
    return res.status(409).json({ mensagem: 'Não é possível excluir o último administrador ativo.' });
  }

  const emailAnonimo = `excluido+${uid()}@deleted.invalid`;
  const senhaAnonima = bcrypt.hashSync(tokenSeguro(), 10);
  const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(usuario.id);
  const foto = usuario.foto_url || (
    usuario.foto && !usuario.foto.startsWith('animal:') && !usuario.foto.startsWith('human:')
      ? usuario.foto
      : null
  );
  if (typeof foto === 'string' && foto.startsWith('/api/uploads/')) {
    const nomeArquivo = path.basename(foto);
    const arquivoFoto = path.join(uploadsDir, nomeArquivo);
    if (fs.existsSync(arquivoFoto)) {
      try {
        fs.unlinkSync(arquivoFoto);
      } catch (falha) {
        console.error('Falha ao remover foto de conta excluída:', {
          codigo: falha.code || 'ERRO_ARQUIVO',
          mensagem: falha.message || String(falha),
        });
        return res.status(500).json({ mensagem: 'Não foi possível concluir a exclusão dos dados pessoais. Tente novamente.' });
      }
    }
  }

  db.transaction(() => {
    db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(usuario.id);
    db.prepare('DELETE FROM tokens_recuperacao WHERE usuario_id=?').run(usuario.id);
    db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=?').run(usuario.id);
    db.prepare('DELETE FROM interesses WHERE organizacao_id IN (SELECT id FROM organizacoes WHERE usuario_id=?)').run(usuario.id);
    db.prepare('DELETE FROM preferencias_notificacao WHERE organizacao_id IN (SELECT id FROM organizacoes WHERE usuario_id=?)').run(usuario.id);
    db.prepare('DELETE FROM notificacoes_internas WHERE organizacao_id IN (SELECT id FROM organizacoes WHERE usuario_id=?)').run(usuario.id);
    db.prepare('UPDATE denuncias_usuarios SET denunciante_id=NULL WHERE denunciante_id=?').run(usuario.id);
    db.prepare('UPDATE moderacao_auditoria SET ator_id=NULL WHERE ator_id=?').run(usuario.id);
    db.prepare('UPDATE logs_administrativos SET administrador_id=NULL WHERE administrador_id=?').run(usuario.id);
    db.prepare('UPDATE historico_doacoes SET usuario_id=NULL WHERE usuario_id=?').run(usuario.id);
    db.prepare('UPDATE notificacoes SET destinatario_email=? WHERE destinatario_email=?')
      .run(emailAnonimo, usuario.email);
    db.prepare(`UPDATE moderacao_recursos
      SET informacao_adicional='Informação removida após exclusão da conta.',
          expira_em=?,
          situacao=CASE WHEN situacao='PENDENTE' THEN 'REMOVIDA' ELSE situacao END,
          decisao=CASE WHEN situacao='PENDENTE' THEN 'Recurso encerrado após exclusão da conta.' ELSE decisao END
      WHERE usuario_id=?`).run(agora(), usuario.id);
    if (organizacao) {
      db.prepare(`UPDATE organizacoes SET
        razao_social='Organização excluída',cnpj='',responsavel='',endereco='',
        cidade='',estado='',descricao='',ativa=0 WHERE id=?`).run(organizacao.id);
    }
    db.prepare(`UPDATE usuarios SET nome='Conta excluída',email=?,senha_hash=?,telefone='',
      foto=NULL,avatar_id=NULL,foto_url=NULL,email_verificado=0,bloqueado=1,aceitou_termos=0,excluido_em=? WHERE id=?`)
      .run(emailAnonimo, senhaAnonima, agora(), usuario.id);
    registrarAuditoriaModeracao({
      alvoId: usuario.id,
      acao: 'CONTA_EXCLUIDA',
      detalhes: 'Dados pessoais anonimizados; conteúdo e evidências relacionados foram preservados conforme retenção da plataforma.',
    });
  })();

  res.clearCookie(COOKIE);
  res.status(204).send();
});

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
  if (limitar(req, res, limiteVerificacaoIp, 'confirmacao-email-ip')) return;
  const corpo = req.body || {};
  const tokenLegado = typeof corpo.token === 'string' ? corpo.token : '';
  const email = texto(corpo.email, 160).toLowerCase();
  const codigo = typeof corpo.codigo === 'string' ? corpo.codigo.trim() : '';
  let verificacao;
  let usuarioId;
  let hash;

  if (tokenLegado) {
    hash = hashToken(tokenLegado);
    verificacao = db.prepare(
      'SELECT usuario_id,expira_em,usado_em FROM tokens_verificacao_email WHERE token_hash=?',
    ).get(hash);
    if (!verificacao) {
      return res.status(400).json({ codigo: 'TOKEN_INVALIDO', mensagem: 'O link de confirmação é inválido.' });
    }
    usuarioId = verificacao.usuario_id;
  } else {
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ codigo: 'EMAIL_INVALIDO', mensagem: 'Informe o e-mail usado no cadastro.' });
    }
    if (limitar(req, res, limiteVerificacaoEmail, `codigo:${email}`)) return;
    if (!/^\d{6}$/.test(codigo)) {
      return res.status(400).json({ codigo: 'CODIGO_INVALIDO', mensagem: 'Informe o código de seis dígitos enviado ao e-mail.' });
    }
    const usuario = db.prepare('SELECT id,email_verificado FROM usuarios WHERE email=?').get(email);
    if (!usuario) {
      return res.status(400).json({ codigo: 'CODIGO_INVALIDO', mensagem: 'O e-mail ou código informado não corresponde a uma conta pendente.' });
    }
    if (usuario.email_verificado === 1) {
      return res.json({ codigo: 'EMAIL_JA_CONFIRMADO', mensagem: 'Este e-mail já foi confirmado. Você já pode entrar na sua conta.' });
    }
    usuarioId = usuario.id;
    verificacao = db.prepare(
      'SELECT token_hash,expira_em,usado_em FROM tokens_verificacao_email WHERE usuario_id=?',
    ).get(usuarioId);
    if (!verificacao || verificacao.usado_em) {
      return res.status(400).json({ codigo: 'CODIGO_INVALIDO', mensagem: 'O código é inválido ou já foi usado. Solicite um novo.' });
    }
    hash = hashToken(codigo);
    if (hash.length !== verificacao.token_hash.length ||
      !crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(verificacao.token_hash, 'hex'))) {
      return res.status(400).json({ codigo: 'CODIGO_INVALIDO', mensagem: 'O código informado está incorreto.' });
    }
  }

  const usuarioAtual = db.prepare('SELECT email_verificado FROM usuarios WHERE id=?').get(usuarioId);
  if (usuarioAtual?.email_verificado === 1) {
    return res.json({ codigo: 'EMAIL_JA_CONFIRMADO', mensagem: 'Este e-mail já foi confirmado. Você já pode entrar na sua conta.' });
  }
  if (verificacao.usado_em) {
    return res.status(400).json({ codigo: 'TOKEN_INVALIDO', mensagem: 'Este código já foi utilizado. Solicite outro código de confirmação.' });
  }
  if (Date.parse(verificacao.expira_em) <= Date.now()) {
    const codigoErro = tokenLegado ? 'LINK_EXPIRADO' : 'CODIGO_EXPIRADO';
    return res.status(400).json({ codigo: codigoErro, mensagem: 'O código expirou. Solicite um novo e-mail de confirmação.' });
  }

  const confirmado = db.transaction(() => {
    const consumido = db.prepare(`UPDATE tokens_verificacao_email SET usado_em=?
      WHERE usuario_id=? AND token_hash=? AND expira_em>? AND usado_em IS NULL`)
      .run(agora(), usuarioId, hash, agora());
    if (consumido.changes !== 1) return false;
    return db.prepare('UPDATE usuarios SET email_verificado=1 WHERE id=? AND email_verificado=0')
      .run(usuarioId).changes === 1;
  })();

  if (!confirmado) {
    const atualizado = db.prepare('SELECT email_verificado FROM usuarios WHERE id=?').get(usuarioId);
    if (atualizado?.email_verificado === 1) {
      return res.json({ codigo: 'EMAIL_JA_CONFIRMADO', mensagem: 'Este e-mail já foi confirmado. Você já pode entrar na sua conta.' });
    }
    return res.status(400).json({ codigo: 'CODIGO_EXPIRADO', mensagem: 'O código expirou. Solicite um novo e-mail de confirmação.' });
  }

  console.info('E-mail de conta confirmado.', { usuarioId });
  res.json({ codigo: 'EMAIL_CONFIRMADO', mensagem: 'E-mail confirmado com sucesso. Você já pode entrar na sua conta.' });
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
    const diagnosticoEmail = diagnosticarEmail();
    if (!diagnosticoEmail.configurado) {
      console.error('Reenvio bloqueado: configuração de e-mail incompleta.', {
        destinatarioHash: hashToken(email),
        ausentes: diagnosticoEmail.ausentes,
        problemas: diagnosticoEmail.problemas,
      });
      return res.status(503).json({
        codigo: 'EMAIL_NAO_CONFIGURADO',
        mensagem: 'O serviço de e-mail não está configurado. A conta continua pendente; tente novamente após corrigir a configuração.',
      });
    }

    const tokenAnterior = db.prepare(
      'SELECT token_hash,usuario_id,expira_em,usado_em,criado_em FROM tokens_verificacao_email WHERE usuario_id=?',
    ).get(usuario.id);
    const codigoVerificacao = codigoVerificacaoSeguro();
    const tokenHash = hashToken(codigoVerificacao);
    const expiraEm = new Date(Date.now() + 24 * 3600e3).toISOString();
    db.transaction(() => {
      db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=?').run(usuario.id);
      db.prepare('INSERT INTO tokens_verificacao_email(token_hash,usuario_id,expira_em) VALUES(?,?,?)')
        .run(tokenHash, usuario.id, expiraEm);
    })();

    try {
      const resultadoEmail = await enviarVerificacaoEmail({
        destinatario: usuario.email,
        nome: usuario.nome,
        codigo: codigoVerificacao,
      });
      console.info('Servidor SMTP aceitou reenvio de verificação.', {
        destinatarioHash: hashToken(email),
        usuarioId: usuario.id,
        messageId: resultadoEmail.messageId,
      });
    } catch (falha) {
      console.error('Falha ao reenviar verificação de e-mail:', {
        destinatarioHash: hashToken(email),
        codigo: falha.code || 'ERRO_ENVIO_EMAIL',
        mensagem: falha.message || String(falha),
      });
      db.transaction(() => {
        db.prepare('DELETE FROM tokens_verificacao_email WHERE usuario_id=? AND token_hash=?')
          .run(usuario.id, tokenHash);
        if (tokenAnterior) {
          db.prepare(`INSERT INTO tokens_verificacao_email(
            token_hash,usuario_id,expira_em,usado_em,criado_em
          ) VALUES(?,?,?,?,?)`).run(
            tokenAnterior.token_hash,
            tokenAnterior.usuario_id,
            tokenAnterior.expira_em,
            tokenAnterior.usado_em,
            tokenAnterior.criado_em,
          );
        }
      })();
      return res.status(503).json({
        codigo: 'FALHA_ENVIO_EMAIL',
        contaPendente: true,
        mensagem: 'O provedor não aceitou o novo e-mail. A conta permanece pendente e o código anterior foi preservado, se ainda estiver válido.',
      });
    }
  }

  res.json({
    mensagem: 'Solicitação processada. Se houver uma conta pendente para esse endereço, um novo código será enviado pelo provedor. Confira também a pasta de spam.',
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

app.get('/api/salvos', requer(), (req, res) => {
  const salvos = db.prepare(`${selectDoacao}
    JOIN itens_salvos s ON s.doacao_id=d.id
    WHERE s.usuario_id=? ORDER BY s.criado_em DESC`).all(req.usuario.id);
  res.json(salvos.map(mapDoacao));
});

app.post('/api/salvos', requer(), (req, res) => {
  const doacaoId = texto(req.body?.doacaoId, 80);
  if (!doacaoId) return res.status(400).json({ mensagem: 'Informe uma doação válida.' });
  if (!db.prepare('SELECT id FROM doacoes WHERE id=?').get(doacaoId)) {
    return res.status(404).json({ mensagem: 'A doação não foi encontrada.' });
  }
  const resultado = db.prepare('INSERT OR IGNORE INTO itens_salvos(usuario_id,doacao_id) VALUES(?,?)')
    .run(req.usuario.id, doacaoId);
  res.status(resultado.changes ? 201 : 200).json({ salvo: true });
});

app.delete('/api/salvos/:doacaoId', requer(), (req, res) => {
  db.prepare('DELETE FROM itens_salvos WHERE usuario_id=? AND doacao_id=?')
    .run(req.usuario.id, texto(req.params.doacaoId, 80));
  res.status(204).send();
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
    doadora: linha.doadora_nome || null,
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
  return db.prepare(`SELECT s.*,o.razao_social solicitante_nome,d.titulo doacao_titulo,doadora.razao_social doadora_nome
    FROM solicitacoes s
    JOIN organizacoes o ON o.id=s.solicitante_org_id
    JOIN doacoes d ON d.id=s.doacao_id
    JOIN organizacoes doadora ON doadora.id=d.organizacao_id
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
    linhas = db.prepare(`SELECT s.*,o.razao_social solicitante_nome,d.titulo doacao_titulo,doadora.razao_social doadora_nome
      FROM solicitacoes s JOIN organizacoes o ON o.id=s.solicitante_org_id JOIN doacoes d ON d.id=s.doacao_id
      JOIN organizacoes doadora ON doadora.id=d.organizacao_id
      ORDER BY s.criada_em DESC`).all();
  } else {
    const organizacao = db.prepare('SELECT id FROM organizacoes WHERE usuario_id=?').get(req.usuario.id);
    if (!organizacao) return res.json([]);
    linhas = db.prepare(`SELECT s.*,o.razao_social solicitante_nome,d.titulo doacao_titulo,doadora.razao_social doadora_nome
      FROM solicitacoes s JOIN organizacoes o ON o.id=s.solicitante_org_id JOIN doacoes d ON d.id=s.doacao_id
      JOIN organizacoes doadora ON doadora.id=d.organizacao_id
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

function removerFotoArmazenada(referencia) {
  if (typeof referencia !== 'string' || !referencia.startsWith('/api/uploads/')) return;
  const nomeArquivo = path.basename(referencia);
  const caminhoArquivo = path.join(uploadsDir, nomeArquivo);
  if (!nomeArquivo || !fs.existsSync(caminhoArquivo)) return;
  try {
    fs.unlinkSync(caminhoArquivo);
  } catch (falha) {
    console.error('Falha ao remover foto de perfil substituída:', {
      codigo: falha.code || 'ERRO_ARQUIVO',
      mensagem: falha.message || String(falha),
    });
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (req, file, cb) => cb(null, uid() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ['image/jpeg','image/png','image/webp'].includes(file.mimetype)),
});
const mimeEvidencia = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
};
const uploadEvidencias = multer({
  storage: multer.diskStorage({
    destination: evidenciasModeracao,
    filename: (req, file, cb) => cb(null, `${uid()}${mimeEvidencia[file.mimetype] || '.bin'}`),
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, cb) => {
    if (!mimeEvidencia[file.mimetype]) {
      return cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname));
    }
    cb(null, true);
  },
});
function receberEvidencias(req, res, next) {
  uploadEvidencias.array('evidencias', 5)(req, res, (falha) => {
    if (falha) {
      return res.status(400).json({
        codigo: 'EVIDENCIA_INVALIDA',
        mensagem: 'Anexe até 5 arquivos JPEG, PNG, WebP, PDF ou TXT, com no máximo 8 MB cada.',
      });
    }
    next();
  });
}
function validarEvidencia(file) {
  const conteudo = fs.readFileSync(file.path);
  if (file.mimetype === 'image/jpeg') {
    return conteudo.length >= 3 && conteudo[0] === 0xff && conteudo[1] === 0xd8 && conteudo[2] === 0xff;
  }
  if (file.mimetype === 'image/png') {
    return conteudo.length >= 8 && conteudo.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (file.mimetype === 'image/webp') {
    return conteudo.length >= 12 && conteudo.subarray(0, 4).toString('ascii') === 'RIFF' &&
      conteudo.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (file.mimetype === 'application/pdf') {
    return conteudo.length >= 5 && conteudo.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return file.mimetype === 'text/plain' && !conteudo.includes(0);
}
function removerEvidencias(files = []) {
  for (const file of files) {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
  }
}
app.post('/api/usuarios/me/foto', requer(), upload.single('foto'), (req, res) => {
  if (!req.file) return res.status(400).json({ mensagem: 'Use uma imagem JPEG, PNG ou WebP de até 5 MB.' });
  if (!validarImagemArquivo(req, res)) return;
  const fotoUrl = `/api/uploads/${req.file.filename}`;
  const anterior = db.prepare('SELECT foto_url FROM usuarios WHERE id=?').get(req.usuario.id)?.foto_url;
  db.prepare('UPDATE usuarios SET foto_url=?,foto=NULL WHERE id=?').run(fotoUrl, req.usuario.id);
  if (anterior) removerFotoArmazenada(anterior);
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.usuario.id);
  res.json({ usuario: usuarioPublico(usuario) });
});

app.delete('/api/usuarios/me/foto', requer(), (req, res) => {
  const anterior = db.prepare('SELECT foto_url FROM usuarios WHERE id=?').get(req.usuario.id)?.foto_url;
  db.prepare('UPDATE usuarios SET foto_url=NULL,foto=NULL WHERE id=?').run(req.usuario.id);
  if (anterior) removerFotoArmazenada(anterior);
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
  const responsavel = db.prepare(`SELECT u.id,u.telefone FROM organizacoes o
    JOIN usuarios u ON u.id=o.usuario_id WHERE o.id=?`).get(doacao.organizacao_id);
  const preferenciasResponsavel = responsavel
    ? obterPreferenciasApi(responsavel.id, res)
    : null;
  if (responsavel && !preferenciasResponsavel) return;
  if (preferenciasResponsavel && !preferenciasResponsavel.privacidade.compartilharTelefone) {
    return res.status(403).json({ mensagem: 'A organização doadora optou por não compartilhar o telefone de contato.' });
  }
  const telefone = responsavel?.telefone;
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
  const whatsappDisponivel = Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN &&
    process.env.WHATSAPP_PHONE_NUMBER_ID &&
    process.env.WHATSAPP_TEMPLATE_NAME
  );
  if (whatsappAtivo && !whatsappDisponivel) {
    return res.status(503).json({ mensagem: 'O canal WhatsApp ainda não está configurado pela plataforma.' });
  }
  if (whatsappAtivo && (!whatsappConsentimento || whatsappNumero.replace(/\D/g, '').length < 8)) {
    return res.status(400).json({ mensagem: 'Informe um número válido e confirme o consentimento para ativar o WhatsApp.' });
  }
  const algumCanalAtivo = emailAtivo || internaAtiva || whatsappAtivo;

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
    .run(organizacao.id, algumCanalAtivo ? 1 : 0, emailAtivo ? 1 : 0, internaAtiva ? 1 : 0, whatsappAtivo ? 1 : 0, whatsappConsentimento ? 1 : 0, whatsappNumero);
  const preferenciasUsuario = preferenciaUsuario(req.usuario.id);
  preferenciasUsuario.notificacoes.canais.email = emailAtivo;
  preferenciasUsuario.notificacoes.canais.plataforma = internaAtiva;
  preferenciasUsuario.notificacoes.canais.whatsapp = whatsappAtivo;
  preferenciasUsuario.notificacoes.whatsappConsentimento = whatsappConsentimento;
  preferenciasUsuario.notificacoes.whatsappNumero = whatsappNumero;
  salvarPreferenciaUsuario(req.usuario.id, preferenciasUsuario);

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

app.post(
  '/api/doacoes/:id/denuncias-usuario',
  requer(),
  (req, res, next) => {
    if (limitar(req, res, limiteDenunciaIp, 'denuncia-usuario-ip')) return;
    if (limitar(req, res, limiteDenunciaUsuario, `denuncia-usuario:${req.usuario.id}`)) return;
    next();
  },
  receberEvidencias,
  (req, res) => {
    const files = Array.isArray(req.files) ? req.files : [];
    const categoria = texto(req.body.categoria, 80).toUpperCase();
    const descricao = texto(req.body.descricao, 5000);
    const ocorridoEm = texto(req.body.ocorridoEm, 40);
    if (!categoriasViolacao.includes(categoria)) {
      removerEvidencias(files);
      return res.status(400).json({ mensagem: 'Selecione uma categoria de denúncia válida.' });
    }
    if (descricao.length < 20) {
      removerEvidencias(files);
      return res.status(400).json({ mensagem: 'Descreva o ocorrido com pelo menos 20 caracteres.' });
    }
    if (ocorridoEm && (!Number.isFinite(Date.parse(ocorridoEm)) || Date.parse(ocorridoEm) > Date.now())) {
      removerEvidencias(files);
      return res.status(400).json({ mensagem: 'Informe uma data válida que não seja futura.' });
    }

    const doacao = db.prepare(`SELECT d.id,d.organizacao_id,o.usuario_id
      FROM doacoes d JOIN organizacoes o ON o.id=d.organizacao_id WHERE d.id=?`)
      .get(req.params.id);
    if (!doacao) {
      removerEvidencias(files);
      return res.status(404).json({ mensagem: 'A publicação relacionada não foi encontrada.' });
    }
    if (doacao.usuario_id === req.usuario.id) {
      removerEvidencias(files);
      return res.status(400).json({ mensagem: 'Não é possível denunciar a própria conta.' });
    }
    const duplicada = db.prepare(`SELECT id FROM denuncias_usuarios
      WHERE denunciante_id=? AND denunciado_id=? AND criada_em>=?
        AND situacao NOT IN ('IMPROCEDENTE','ARQUIVADA') LIMIT 1`)
      .get(req.usuario.id, doacao.usuario_id, new Date(Date.now() - 24 * 60 * 60e3).toISOString());
    if (duplicada) {
      removerEvidencias(files);
      return res.status(409).json({ mensagem: 'Você já registrou uma denúncia recente sobre esta conta.' });
    }
    const invalidas = files.filter((file) => !validarEvidencia(file));
    if (invalidas.length) {
      removerEvidencias(files);
      return res.status(400).json({ codigo: 'EVIDENCIA_INVALIDA', mensagem: 'Um ou mais arquivos não correspondem ao formato permitido.' });
    }

    const denunciaId = uid();
    try {
      db.transaction(() => {
        db.prepare(`INSERT INTO denuncias_usuarios(
          id,denunciante_id,denunciado_id,doacao_id,categoria,descricao,ocorrido_em,referencia_tipo,referencia_id
        ) VALUES(?,?,?,?,?,?,?,'DOACAO',?)`).run(
          denunciaId,
          req.usuario.id,
          doacao.usuario_id,
          doacao.id,
          categoria,
          descricao,
          ocorridoEm || null,
          doacao.id,
        );
        const inserirEvidencia = db.prepare(`INSERT INTO denuncias_evidencias(
          id,denuncia_id,arquivo_nome,nome_original,tipo_mime,tamanho_bytes,sha256,enviada_por
        ) VALUES(?,?,?,?,?,?,?,?)`);
        for (const file of files) {
          inserirEvidencia.run(
            uid(),
            denunciaId,
            path.basename(file.filename),
            path.basename(file.originalname).replace(/[\u0000-\u001f]/g, '').slice(0, 160) || 'evidencia',
            file.mimetype,
            file.size,
            crypto.createHash('sha256').update(fs.readFileSync(file.path)).digest('hex'),
            req.usuario.id,
          );
        }
        registrarAuditoriaModeracao({
          atorId: req.usuario.id,
          alvoId: doacao.usuario_id,
          denunciaId,
          acao: 'DENUNCIA_USUARIO_CRIADA',
          detalhes: `Categoria ${categoria}; anexos ${files.length}.`,
        });
      })();
    } catch (falha) {
      removerEvidencias(files);
      console.error('Falha ao registrar denúncia de usuário:', {
        codigo: falha.code || 'ERRO_BANCO',
        mensagem: falha.message || String(falha),
      });
      return res.status(500).json({ mensagem: 'Não foi possível registrar a denúncia. Tente novamente.' });
    }
    res.status(201).json({ id: denunciaId, situacao: 'ABERTA' });
  },
);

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
  })();
  sincronizarBloqueioUsuario(organizacao.usuario_id);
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
app.get('/api/admin/moderacao/denuncias', requer(['ADMIN']), (req, res) => {
  const linhas = db.prepare(`SELECT r.*,d.titulo doacao_titulo,
      alvo.nome alvo_nome,alvo.email alvo_email,alvo.perfil alvo_perfil,
      autor.nome autor_nome,autor.email autor_email,
      (SELECT COUNT(*) FROM denuncias_usuarios relacionadas
        WHERE relacionadas.denunciado_id=r.denunciado_id) denuncias_relacionadas,
      (SELECT COUNT(*) FROM denuncias_evidencias e WHERE e.denuncia_id=r.id) evidencias
    FROM denuncias_usuarios r
    LEFT JOIN doacoes d ON d.id=r.doacao_id
    JOIN usuarios alvo ON alvo.id=r.denunciado_id
    LEFT JOIN usuarios autor ON autor.id=r.denunciante_id
    ORDER BY r.criada_em DESC LIMIT 300`).all();
  res.json(linhas.map((r) => ({
    id: r.id,
    categoria: r.categoria,
    descricao: r.descricao,
    ocorridoEm: r.ocorrido_em,
    situacao: r.situacao,
    decisao: r.decisao,
    criadaEm: r.criada_em,
    atualizadaEm: r.atualizada_em,
    referencia: r.doacao_id ? { tipo: 'DOACAO', id: r.doacao_id, titulo: r.doacao_titulo } : null,
    denunciado: { id: r.denunciado_id, nome: r.alvo_nome, email: r.alvo_email, perfil: r.alvo_perfil },
    denunciante: r.autor_nome ? { nome: r.autor_nome, email: r.autor_email } : null,
    denunciasRelacionadas: r.denuncias_relacionadas,
    evidencias: r.evidencias,
  })));
});
app.get('/api/admin/moderacao/denuncias/:id', requer(['ADMIN']), (req, res) => {
  const denuncia = db.prepare(`SELECT r.*,d.titulo doacao_titulo,
      alvo.nome alvo_nome,alvo.email alvo_email,alvo.perfil alvo_perfil,
      autor.nome autor_nome,autor.email autor_email
    FROM denuncias_usuarios r
    LEFT JOIN doacoes d ON d.id=r.doacao_id
    JOIN usuarios alvo ON alvo.id=r.denunciado_id
    LEFT JOIN usuarios autor ON autor.id=r.denunciante_id
    WHERE r.id=?`).get(req.params.id);
  if (!denuncia) return res.status(404).json({ mensagem: 'Denúncia não encontrada.' });
  const evidencias = db.prepare(`SELECT id,nome_original,tipo_mime,tamanho_bytes,criada_em,
      retencao_ate,preservacao_legal,motivo_preservacao,preservada_por
    FROM denuncias_evidencias WHERE denuncia_id=? ORDER BY criada_em`).all(denuncia.id);
  const relacionadas = db.prepare(`SELECT id,categoria,situacao,criada_em
    FROM denuncias_usuarios WHERE denunciado_id=? ORDER BY criada_em DESC LIMIT 50`)
    .all(denuncia.denunciado_id);
  const auditoria = db.prepare(`SELECT a.id,a.acao,a.detalhes,a.criado_em,u.nome ator_nome
    FROM moderacao_auditoria a LEFT JOIN usuarios u ON u.id=a.ator_id
    WHERE a.denuncia_id=? ORDER BY a.criado_em DESC`).all(denuncia.id);
  res.json({
    id: denuncia.id,
    categoria: denuncia.categoria,
    descricao: denuncia.descricao,
    ocorridoEm: denuncia.ocorrido_em,
    situacao: denuncia.situacao,
    decisao: denuncia.decisao,
    criadaEm: denuncia.criada_em,
    atualizadaEm: denuncia.atualizada_em,
    referencia: denuncia.doacao_id ? { tipo: 'DOACAO', id: denuncia.doacao_id, titulo: denuncia.doacao_titulo } : null,
    denunciado: { id: denuncia.denunciado_id, nome: denuncia.alvo_nome, email: denuncia.alvo_email, perfil: denuncia.alvo_perfil },
    denunciante: denuncia.autor_nome ? { nome: denuncia.autor_nome, email: denuncia.autor_email } : null,
    evidencias: evidencias.map((e) => ({
      id: e.id,
      nome: e.nome_original,
      tipo: e.tipo_mime,
      tamanhoBytes: e.tamanho_bytes,
      criadaEm: e.criada_em,
      retencaoAte: e.retencao_ate,
      preservada: e.preservacao_legal === 1,
      motivoPreservacao: e.motivo_preservacao,
      preservadaPor: e.preservada_por,
      url: `/api/admin/moderacao/evidencias/${e.id}`,
    })),
    relacionadas,
    historico: auditoria.map((a) => ({
      id: a.id,
      acao: a.acao,
      detalhes: a.detalhes,
      criadaEm: a.criado_em,
      administrador: a.ator_nome,
    })),
  });
});
app.patch('/api/admin/moderacao/evidencias/:id/preservacao', requer(['ADMIN']), (req, res) => {
  if (limitar(req, res, limiteModeracaoAdmin, `moderacao:${req.usuario.id}`)) return;
  const evidencia = db.prepare('SELECT * FROM denuncias_evidencias WHERE id=?').get(req.params.id);
  if (!evidencia) return res.status(404).json({ mensagem: 'Evidência não encontrada.' });
  if (typeof req.body.preservar !== 'boolean') {
    return res.status(400).json({ mensagem: 'Informe se a evidência deve ser preservada legalmente.' });
  }
  const motivo = texto(req.body.motivo, 1000);
  if (motivo.length < 10) {
    return res.status(400).json({ mensagem: 'Informe uma justificativa com pelo menos 10 caracteres.' });
  }
  const preservar = req.body.preservar;
  const retencaoAte = preservar
    ? null
    : new Date(Date.now() + diasRetencaoEvidencias * 24 * 60 * 60e3).toISOString();
  db.transaction(() => {
    db.prepare(`UPDATE denuncias_evidencias SET
      preservacao_legal=?,motivo_preservacao=?,preservada_por=?,retencao_ate=?
      WHERE id=?`).run(preservar ? 1 : 0, motivo, req.usuario.id, retencaoAte, evidencia.id);
    registrarAuditoriaModeracao({
      atorId: req.usuario.id,
      denunciaId: evidencia.denuncia_id,
      acao: preservar ? 'EVIDENCIA_PRESERVADA' : 'PRESERVACAO_EVIDENCIA_ENCERRADA',
      detalhes: `${preservar ? 'Preservação legal iniciada' : `Preservação encerrada; retenção até ${retencaoAte}`}. ${motivo}`,
    });
  })();
  res.json({
    id: evidencia.id,
    preservada: preservar,
    motivoPreservacao: motivo,
    retencaoAte,
  });
});
app.get('/api/admin/moderacao/evidencias/:id', requer(['ADMIN']), (req, res) => {
  const evidencia = db.prepare('SELECT * FROM denuncias_evidencias WHERE id=?').get(req.params.id);
  if (!evidencia) return res.status(404).json({ mensagem: 'Evidência não encontrada.' });
  const arquivo = path.resolve(evidenciasModeracao, evidencia.arquivo_nome);
  const diretorio = `${path.resolve(evidenciasModeracao)}${path.sep}`;
  if (!arquivo.startsWith(diretorio) || !fs.existsSync(arquivo)) {
    return res.status(404).json({ mensagem: 'O arquivo da evidência não está disponível.' });
  }
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.download(arquivo, evidencia.nome_original);
});
app.patch('/api/admin/moderacao/denuncias/:id', requer(['ADMIN']), (req, res) => {
  if (limitar(req, res, limiteModeracaoAdmin, `moderacao:${req.usuario.id}`)) return;
  const denuncia = db.prepare('SELECT * FROM denuncias_usuarios WHERE id=?').get(req.params.id);
  if (!denuncia) return res.status(404).json({ mensagem: 'Denúncia não encontrada.' });
  const situacao = texto(req.body.situacao, 30).toUpperCase();
  const decisao = texto(req.body.decisao, 2000);
  if (!['ABERTA','EM_INVESTIGACAO','CONFIRMADA','IMPROCEDENTE','ARQUIVADA'].includes(situacao)) {
    return res.status(400).json({ mensagem: 'Situação de investigação inválida.' });
  }
  if (['CONFIRMADA','IMPROCEDENTE','ARQUIVADA'].includes(situacao) && decisao.length < 10) {
    return res.status(400).json({ mensagem: 'Registre a fundamentação da decisão antes de concluir a denúncia.' });
  }
  db.transaction(() => {
    db.prepare(`UPDATE denuncias_usuarios SET situacao=?,decisao=?,decisao_admin_id=?,atualizada_em=?
      WHERE id=?`).run(
      situacao,
      decisao || null,
      ['CONFIRMADA','IMPROCEDENTE','ARQUIVADA'].includes(situacao) ? req.usuario.id : null,
      agora(),
      denuncia.id,
    );
    renovarRetencaoEvidencias(denuncia.id);
    registrarAuditoriaModeracao({
      atorId: req.usuario.id,
      alvoId: denuncia.denunciado_id,
      denunciaId: denuncia.id,
      acao: 'DENUNCIA_ATUALIZADA',
      detalhes: `Situação ${situacao}; ${decisao}`,
    });
  })();
  res.json({ id: denuncia.id, situacao, decisao: decisao || null });
});
app.post('/api/admin/moderacao/penalidades', requer(['ADMIN']), (req, res) => {
  if (limitar(req, res, limiteModeracaoAdmin, `moderacao:${req.usuario.id}`)) return;
  const usuarioId = texto(req.body.usuarioId, 80);
  const tipo = texto(req.body.tipo, 40).toUpperCase();
  const categoria = texto(req.body.categoria, 80).toUpperCase();
  const motivo = texto(req.body.motivo, 1000);
  const observacoes = texto(req.body.observacoes, 2000) || null;
  const denunciaId = texto(req.body.denunciaId, 80) || null;
  const duracaoHoras = Number(req.body.duracaoHoras);
  const usuario = db.prepare('SELECT id,perfil,excluido_em FROM usuarios WHERE id=?').get(usuarioId);
  if (!usuario || usuario.excluido_em) return res.status(404).json({ mensagem: 'Usuário ativo não encontrado.' });
  if (usuario.perfil === 'ADMIN') return res.status(400).json({ mensagem: 'Ações de moderação não podem ser aplicadas a contas administrativas.' });
  if (!tiposPenalidade.includes(tipo)) return res.status(400).json({ mensagem: 'Selecione uma medida administrativa válida.' });
  if (!categoriasViolacao.includes(categoria)) return res.status(400).json({ mensagem: 'Selecione uma categoria de violação válida.' });
  if (motivo.length < 10) return res.status(400).json({ mensagem: 'A fundamentação deve ter pelo menos 10 caracteres.' });
  if (['RESTRICAO_TEMPORARIA','SUSPENSAO_TEMPORARIA'].includes(tipo) &&
      (!Number.isInteger(duracaoHoras) || duracaoHoras < 1 || duracaoHoras > 8760)) {
    return res.status(400).json({ mensagem: 'Informe uma duração entre 1 hora e 365 dias.' });
  }
  if (denunciaId) {
    const denuncia = db.prepare('SELECT denunciado_id,situacao FROM denuncias_usuarios WHERE id=?').get(denunciaId);
    if (!denuncia || denuncia.denunciado_id !== usuario.id) {
      return res.status(400).json({ mensagem: 'A denúncia relacionada não corresponde ao usuário selecionado.' });
    }
    if (denuncia.situacao !== 'CONFIRMADA') {
      return res.status(409).json({ mensagem: 'Conclua a análise e confirme a violação antes de aplicar esta medida.' });
    }
  }

  const penalidadeId = uid();
  const expiraEm = ['RESTRICAO_TEMPORARIA','SUSPENSAO_TEMPORARIA'].includes(tipo)
    ? new Date(Date.now() + duracaoHoras * 60 * 60e3).toISOString()
    : null;
  db.transaction(() => {
    db.prepare(`INSERT INTO moderacao_penalidades(
      id,usuario_id,administrador_id,denuncia_id,tipo,categoria,motivo,observacoes,expira_em
    ) VALUES(?,?,?,?,?,?,?,?,?)`).run(
      penalidadeId,
      usuario.id,
      req.usuario.id,
      denunciaId,
      tipo,
      categoria,
      motivo,
      observacoes,
      expiraEm,
    );
    registrarAuditoriaModeracao({
      atorId: req.usuario.id,
      alvoId: usuario.id,
      denunciaId,
      penalidadeId,
      acao: 'PENALIDADE_APLICADA',
      detalhes: `${tipo}; categoria ${categoria}; motivo ${motivo}; expira ${expiraEm || 'sem expiração'}.`,
    });
    if (tipo === 'BANIMENTO_DEFINITIVO' || tipo === 'SUSPENSAO_TEMPORARIA') {
      db.prepare('UPDATE usuarios SET bloqueado=1 WHERE id=?').run(usuario.id);
      db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(usuario.id);
    }
  })();
  res.status(201).json({ id: penalidadeId, tipo, situacao: 'ATIVA', expiraEm });
});
app.get('/api/admin/moderacao/penalidades', requer(['ADMIN']), (req, res) => {
  const linhas = db.prepare(`SELECT p.*,u.nome usuario_nome,u.email usuario_email,
      a.nome administrador_nome,d.categoria denuncia_categoria
    FROM moderacao_penalidades p
    JOIN usuarios u ON u.id=p.usuario_id
    JOIN usuarios a ON a.id=p.administrador_id
    LEFT JOIN denuncias_usuarios d ON d.id=p.denuncia_id
    ORDER BY p.criada_em DESC LIMIT 300`).all();
  res.json(linhas.map((p) => ({
    id: p.id,
    usuario: { id: p.usuario_id, nome: p.usuario_nome, email: p.usuario_email },
    administrador: p.administrador_nome,
    denunciaId: p.denuncia_id,
    tipo: p.tipo,
    categoria: p.categoria,
    motivo: p.motivo,
    observacoes: p.observacoes,
    criadaEm: p.criada_em,
    expiraEm: p.expira_em,
    situacao: p.situacao,
    removidaEm: p.removida_em,
    motivoRemocao: p.motivo_remocao,
  })));
});
app.patch('/api/admin/moderacao/penalidades/:id/remover', requer(['ADMIN']), (req, res) => {
  if (limitar(req, res, limiteModeracaoAdmin, `moderacao:${req.usuario.id}`)) return;
  const motivo = texto(req.body.motivo, 1000);
  if (motivo.length < 10) return res.status(400).json({ mensagem: 'Informe o motivo da remoção da penalidade.' });
  const penalidade = db.prepare('SELECT * FROM moderacao_penalidades WHERE id=?').get(req.params.id);
  if (!penalidade || penalidade.situacao !== 'ATIVA') {
    return res.status(404).json({ mensagem: 'Penalidade ativa não encontrada.' });
  }
  db.transaction(() => {
    db.prepare(`UPDATE moderacao_penalidades SET situacao='REMOVIDA',removida_em=?,removida_por=?,motivo_remocao=?
      WHERE id=?`).run(agora(), req.usuario.id, motivo, penalidade.id);
    sincronizarBloqueioUsuario(penalidade.usuario_id);
    renovarRetencaoEvidencias(penalidade.denuncia_id);
    registrarAuditoriaModeracao({
      atorId: req.usuario.id,
      alvoId: penalidade.usuario_id,
      denunciaId: penalidade.denuncia_id,
      penalidadeId: penalidade.id,
      acao: 'PENALIDADE_REMOVIDA',
      detalhes: motivo,
    });
  })();
  res.json({ id: penalidade.id, situacao: 'REMOVIDA' });
});
app.post('/api/moderacao/recursos', (req, res) => {
  if (limitar(req, res, limiteRecursoIp, 'recurso-ip')) return;
  const email = texto(req.body.email, 160).toLowerCase();
  const senha = typeof req.body.senha === 'string' ? req.body.senha : '';
  const informacao = texto(req.body.informacao, 4000);
  if (limitar(req, res, limiteRecursoUsuario, `recurso:${email}`)) return;
  if (informacao.length < 20) {
    return res.status(400).json({ mensagem: 'Explique os motivos do recurso com pelo menos 20 caracteres.' });
  }
  const usuario = db.prepare('SELECT * FROM usuarios WHERE email=? AND excluido_em IS NULL').get(email);
  if (!usuario || !bcrypt.compareSync(senha, usuario.senha_hash)) {
    return res.status(401).json({ mensagem: 'E-mail ou senha inválidos.' });
  }
  const penalidades = penalidadesAtivas(usuario.id).filter((item) =>
    ['SUSPENSAO_TEMPORARIA','BANIMENTO_DEFINITIVO'].includes(item.tipo),
  );
  const penalidade = penalidades[0];
  if (!penalidade) return res.status(404).json({ mensagem: 'Não há uma suspensão ou banimento ativo para contestar.' });
  if (db.prepare('SELECT id FROM moderacao_recursos WHERE penalidade_id=?').get(penalidade.id)) {
    return res.status(409).json({ mensagem: 'Já existe um recurso registrado para esta penalidade.' });
  }

  const recursoId = uid();
  const tokenAcesso = tokenSeguro();
  db.transaction(() => {
    db.prepare(`INSERT INTO moderacao_recursos(
      id,penalidade_id,usuario_id,token_hash,informacao_adicional,expira_em
    ) VALUES(?,?,?,?,?,?)`).run(
      recursoId,
      penalidade.id,
      usuario.id,
      hashToken(tokenAcesso),
      informacao,
      new Date(Date.now() + 90 * 24 * 60 * 60e3).toISOString(),
    );
    registrarAuditoriaModeracao({
      atorId: usuario.id,
      alvoId: usuario.id,
      penalidadeId: penalidade.id,
      recursoId,
      acao: 'RECURSO_ENVIADO',
      detalhes: 'Usuário solicitou revisão da penalidade.',
    });
  })();
  res.status(201).json({
    id: recursoId,
    token: tokenAcesso,
    situacao: 'PENDENTE',
    mensagem: 'Recurso enviado para análise independente. Guarde o código para consultar o andamento.',
  });
});
app.post('/api/moderacao/recursos/:id/consulta', (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const recurso = db.prepare(`SELECT id,situacao,decisao,decidida_em,expira_em
    FROM moderacao_recursos WHERE id=? AND token_hash=? AND expira_em>?`)
    .get(req.params.id, hashToken(token), agora());
  if (!recurso) return res.status(404).json({ mensagem: 'Código de consulta inválido ou expirado.' });
  res.json({
    id: recurso.id,
    situacao: recurso.situacao,
    decisao: recurso.decisao,
    decididaEm: recurso.decidida_em,
  });
});
app.get('/api/admin/moderacao/recursos', requer(['ADMIN']), (req, res) => {
  const recursos = db.prepare(`SELECT r.*,u.nome usuario_nome,u.email usuario_email,
      p.tipo penalidade_tipo,p.motivo penalidade_motivo,p.administrador_id
    FROM moderacao_recursos r
    JOIN usuarios u ON u.id=r.usuario_id
    JOIN moderacao_penalidades p ON p.id=r.penalidade_id
    ORDER BY r.criada_em DESC LIMIT 200`).all();
  res.json(recursos.map((r) => ({
    id: r.id,
    usuario: { id: r.usuario_id, nome: r.usuario_nome, email: r.usuario_email },
    penalidadeId: r.penalidade_id,
    penalidade: { tipo: r.penalidade_tipo, motivo: r.penalidade_motivo },
    informacao: r.informacao_adicional,
    situacao: r.situacao,
    criadaEm: r.criada_em,
    expiraEm: r.expira_em,
    decisao: r.decisao,
    decididaEm: r.decidida_em,
    podeRevisar: r.administrador_id !== req.usuario.id,
  })));
});
app.patch('/api/admin/moderacao/recursos/:id', requer(['ADMIN']), (req, res) => {
  if (limitar(req, res, limiteModeracaoAdmin, `moderacao:${req.usuario.id}`)) return;
  const decisao = texto(req.body.decisao, 40).toUpperCase();
  const motivo = texto(req.body.motivo, 2000);
  if (!['MANTER_PENALIDADE','REMOVER_PENALIDADE'].includes(decisao)) {
    return res.status(400).json({ mensagem: 'Selecione uma decisão válida para o recurso.' });
  }
  if (motivo.length < 10) return res.status(400).json({ mensagem: 'Registre a fundamentação da decisão.' });
  const recurso = db.prepare(`SELECT r.*,p.administrador_id,p.usuario_id,p.denuncia_id,p.situacao penalidade_situacao
    FROM moderacao_recursos r JOIN moderacao_penalidades p ON p.id=r.penalidade_id
    WHERE r.id=?`).get(req.params.id);
  if (!recurso || recurso.situacao !== 'PENDENTE') {
    return res.status(404).json({ mensagem: 'Recurso pendente não encontrado.' });
  }
  if (recurso.administrador_id === req.usuario.id) {
    return res.status(409).json({ mensagem: 'A revisão deve ser realizada por um administrador diferente de quem aplicou a penalidade.' });
  }
  if (recurso.penalidade_situacao !== 'ATIVA') {
    return res.status(409).json({ mensagem: 'A penalidade já não está ativa; atualize o recurso antes de decidir.' });
  }

  db.transaction(() => {
    const removida = decisao === 'REMOVER_PENALIDADE';
    db.prepare(`UPDATE moderacao_recursos SET situacao=?,decisao=?,revisor_admin_id=?,decidida_em=?
      WHERE id=?`).run(
      removida ? 'REMOVIDA' : 'MANTIDA',
      motivo,
      req.usuario.id,
      agora(),
      recurso.id,
    );
    if (removida) {
      db.prepare(`UPDATE moderacao_penalidades SET situacao='REMOVIDA',removida_em=?,removida_por=?,motivo_remocao=?
        WHERE id=?`).run(agora(), req.usuario.id, `Recurso deferido: ${motivo}`, recurso.penalidade_id);
      sincronizarBloqueioUsuario(recurso.usuario_id);
      renovarRetencaoEvidencias(recurso.denuncia_id);
    }
    registrarAuditoriaModeracao({
      atorId: req.usuario.id,
      alvoId: recurso.usuario_id,
      penalidadeId: recurso.penalidade_id,
      recursoId: recurso.id,
      acao: removida ? 'RECURSO_DEFERIDO' : 'RECURSO_INDEFERIDO',
      detalhes: motivo,
    });
  })();
  res.json({ id: recurso.id, situacao: decisao === 'REMOVER_PENALIDADE' ? 'REMOVIDA' : 'MANTIDA', decisao: motivo });
});
app.get('/api/admin/moderacao/auditoria', requer(['ADMIN']), (req, res) => {
  const eventos = db.prepare(`SELECT a.*,ator.nome ator_nome,alvo.nome alvo_nome
    FROM moderacao_auditoria a
    LEFT JOIN usuarios ator ON ator.id=a.ator_id
    LEFT JOIN usuarios alvo ON alvo.id=a.alvo_id
    ORDER BY a.criado_em DESC LIMIT 500`).all();
  res.json(eventos.map((e) => ({
    id: e.id,
    acao: e.acao,
    detalhes: e.detalhes,
    criadaEm: e.criado_em,
    ator: e.ator_nome || 'Conta removida',
    alvo: e.alvo_nome || null,
    denunciaId: e.denuncia_id,
    penalidadeId: e.penalidade_id,
    recursoId: e.recurso_id,
  })));
});
app.get('/api/admin/moderacao/reincidencias', requer(['ADMIN']), (req, res) => {
  const linhas = db.prepare(`SELECT u.id,u.nome,u.email,
      (SELECT COUNT(*) FROM denuncias_usuarios r WHERE r.denunciado_id=u.id) denuncias,
      (SELECT COUNT(*) FROM denuncias_usuarios r WHERE r.denunciado_id=u.id AND r.situacao='CONFIRMADA') confirmadas,
      (SELECT COUNT(*) FROM moderacao_penalidades p WHERE p.usuario_id=u.id) penalidades
    FROM usuarios u
    WHERE u.excluido_em IS NULL AND (
      (SELECT COUNT(*) FROM denuncias_usuarios r
        WHERE r.denunciado_id=u.id AND r.situacao='CONFIRMADA')>=2 OR
      (SELECT COUNT(*) FROM moderacao_penalidades p WHERE p.usuario_id=u.id)>=2
    )
    ORDER BY confirmadas DESC,denuncias DESC LIMIT 200`).all();
  res.json(linhas.map((u) => ({
    id: u.id,
    nome: u.nome,
    email: u.email,
    denuncias: u.denuncias,
    confirmadas: u.confirmadas,
    penalidades: u.penalidades,
  })));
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

try {
  expirarEvidenciasModeracao();
} catch (falha) {
  console.error('Falha ao executar a retenção de evidências na inicialização:', {
    codigo: falha.code || 'ERRO_RETENCAO',
    mensagem: falha.message || String(falha),
  });
}
const agendadorRetencaoEvidencias = setInterval(() => {
  try {
    expirarEvidenciasModeracao();
  } catch (falha) {
    console.error('Falha ao executar a retenção periódica de evidências:', {
      codigo: falha.code || 'ERRO_RETENCAO',
      mensagem: falha.message || String(falha),
    });
  }
}, 24 * 60 * 60e3);
agendadorRetencaoEvidencias.unref();

module.exports = app;
