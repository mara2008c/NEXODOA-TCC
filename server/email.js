const nodemailer = require('nodemailer');

function diagnosticarEmail(ambiente = process.env) {
  const ausentes = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']
    .filter((chave) => !String(ambiente[chave] || '').trim());
  const urlAplicacao = String(ambiente.APP_URL || ambiente.RENDER_EXTERNAL_URL || '').trim();
  if (!urlAplicacao) ausentes.push('APP_URL ou RENDER_EXTERNAL_URL');
  const problemas = [];
  const porta = Number(ambiente.SMTP_PORT || 587);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
    problemas.push('SMTP_PORT deve ser uma porta TCP válida.');
  }
  if (ambiente.SMTP_SECURE && !['true', 'false'].includes(ambiente.SMTP_SECURE)) {
    problemas.push('SMTP_SECURE deve ser true ou false.');
  }
  if (ambiente.SMTP_FROM) {
    const remetente = ambiente.SMTP_FROM.match(/<([^>]+)>/)?.[1] || ambiente.SMTP_FROM.trim();
    if (!/^\S+@\S+\.\S+$/.test(remetente)) {
      problemas.push('SMTP_FROM deve conter um endereço remetente válido e autorizado pelo provedor.');
    }
  }
  if (urlAplicacao) {
    try {
      const base = new URL(urlAplicacao);
      if (!['http:', 'https:'].includes(base.protocol)) problemas.push('APP_URL deve usar HTTP ou HTTPS.');
      if (
        ambiente.NODE_ENV === 'production' &&
        (base.protocol !== 'https:' || ['localhost', '127.0.0.1', '::1'].includes(base.hostname))
      ) {
        problemas.push('APP_URL deve ser o domínio público HTTPS do frontend em produção.');
      }
    } catch {
      problemas.push('APP_URL deve ser uma URL absoluta válida.');
    }
  }

  return {
    configurado: ausentes.length === 0 && problemas.length === 0,
    ausentes,
    problemas,
  };
}

function smtpConfigurado() {
  return diagnosticarEmail().configurado;
}

function criarTransportador() {
  const diagnostico = diagnosticarEmail();
  if (!diagnostico.configurado) {
    const erro = new Error('Configuração SMTP ou APP_URL incompleta.');
    erro.code = 'EMAIL_NAO_CONFIGURADO';
    erro.ausentes = diagnostico.ausentes;
    erro.problemas = diagnostico.problemas;
    throw erro;
  }

  const porta = Number(process.env.SMTP_PORT || 587);
  const seguro = process.env.SMTP_SECURE === undefined
    ? porta === 465
    : process.env.SMTP_SECURE === 'true';

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: porta,
    secure: seguro,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

function linkAutenticacao(caminho, token) {
  const urlAplicacao = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  if (!urlAplicacao) {
    throw new Error('APP_URL não configurada para gerar links de autenticação.');
  }

  const base = new URL(urlAplicacao);
  if (!['http:', 'https:'].includes(base.protocol)) {
    throw new Error('APP_URL deve usar HTTP ou HTTPS.');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    (base.protocol !== 'https:' || ['localhost', '127.0.0.1', '::1'].includes(base.hostname))
  ) {
    throw new Error('APP_URL deve ser um domínio público HTTPS em produção.');
  }

  const url = new URL(caminho, `${base.origin}/`);
  url.searchParams.set('token', token);
  return url.toString();
}

function escaparHtml(valor) {
  return String(valor).replace(/[&<>"']/g, (caractere) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[caractere]);
}

async function enviarEmailAutenticacao({
  destinatario,
  assunto,
  texto,
  html,
  responderPara,
}) {
  const transporter = criarTransportador();
  const resultado = await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: destinatario,
    ...(responderPara ? { replyTo: responderPara } : {}),
    subject: assunto,
    text: texto,
    html,
  });

  const aceitos = Array.isArray(resultado.accepted) ? resultado.accepted : [];
  const destinatarioAceito = aceitos.some((aceito) => {
    const endereco = typeof aceito === 'string' ? aceito : aceito?.address;
    return typeof endereco === 'string' &&
      endereco.toLowerCase() === destinatario.toLowerCase();
  });
  if (!destinatarioAceito) {
    const erro = new Error('O servidor SMTP não aceitou o endereço destinatário.');
    erro.code = 'EMAIL_DESTINATARIO_REJEITADO';
    throw erro;
  }
  return { messageId: resultado.messageId || null };
}

async function enviarVerificacaoEmail({ destinatario, nome, codigo }) {
  const urlAplicacao = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  if (!urlAplicacao) throw new Error('APP_URL não configurada para gerar links de confirmação.');
  const url = new URL('/verificar-email', urlAplicacao).toString();
  const nomeSeguro = escaparHtml(nome);
  return enviarEmailAutenticacao({
    destinatario,
    assunto: 'Confirme seu e-mail no NexoDoa',
    texto: `Olá, ${nome}. Código NexoDoa: ${codigo}. Informe-o na página de confirmação: ${url}. O código expira em 24 horas. Se você não criou esta conta, ignore esta mensagem.`,
    html: `<div style="font-family:Arial,sans-serif;background:#f4f7f4;color:#17231b;padding:32px"><div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #dce5dd;border-radius:12px;overflow:hidden"><div style="padding:22px 28px;background:#07140c"><strong style="color:#00e665;font-size:22px">NexoDoa</strong></div><div style="padding:28px"><h1 style="margin:0 0 16px;font-size:22px">Confirme seu e-mail</h1><p>Olá, ${nomeSeguro}.</p><p>Para concluir a criação da sua conta, informe este código na página de confirmação:</p><p style="margin:24px 0;padding:16px;border:1px solid #cfe7d5;border-radius:8px;background:#f1faf3;text-align:center;color:#075c2b;font-size:32px;font-weight:700;letter-spacing:6px"><strong>Código NexoDoa:</strong> ${codigo}</p><p>O código expira em 24 horas e só pode ser usado uma vez.</p><p><a href="${url}" style="display:inline-block;padding:12px 18px;border-radius:6px;background:#087d37;color:#fff;text-decoration:none;font-weight:700">Abrir confirmação</a></p><p style="font-size:13px;color:#536258">Se você não iniciou este cadastro, ignore esta mensagem.</p></div></div></div>`,
  });
}

async function enviarRecuperacaoSenha({ destinatario, nome, token }) {
  const link = linkAutenticacao('/redefinir-senha', token);
  const nomeSeguro = escaparHtml(nome);
  return enviarEmailAutenticacao({
    destinatario,
    assunto: 'Recupere o acesso à sua conta NexoDoa',
    texto: `Olá, ${nome}. Redefina sua senha acessando: ${link}`,
    html: `<div style="font-family:Arial;background:#050805;color:#fff;padding:24px"><h1 style="color:#00ff66">NexoDoa</h1><p>Olá, ${nomeSeguro}!</p><p>Use o link abaixo para redefinir sua senha.</p><a href="${link}" style="display:inline-block;background:#00ff66;color:#050805;padding:12px;border-radius:6px;text-decoration:none">Redefinir senha</a><p>Este link expira em uma hora.</p></div>`,
  });
}

async function enviarConfirmacaoAlteracaoEmail({ destinatario, nome, token }) {
  const link = linkAutenticacao('/confirmar-alteracao-email', token);
  const nomeSeguro = escaparHtml(nome);
  return enviarEmailAutenticacao({
    destinatario,
    assunto: 'Confirme seu novo e-mail no NexoDoa',
    texto: `Olá, ${nome}. Confirme a alteração do seu e-mail acessando: ${link}`,
    html: `<div style="font-family:Arial;background:#050805;color:#fff;padding:24px"><h1 style="color:#00ff66">NexoDoa</h1><p>Olá, ${nomeSeguro}!</p><p>Confirme o novo endereço de e-mail da sua conta.</p><a href="${link}" style="display:inline-block;background:#00ff66;color:#050805;padding:12px;border-radius:6px;text-decoration:none">Confirmar novo e-mail</a><p>Este link expira em uma hora. Se você não solicitou a alteração, ignore esta mensagem.</p></div>`,
  });
}

module.exports = {
  enviarEmailAutenticacao,
  enviarVerificacaoEmail,
  enviarRecuperacaoSenha,
  enviarConfirmacaoAlteracaoEmail,
  smtpConfigurado,
  diagnosticarEmail,
};
