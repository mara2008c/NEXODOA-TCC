const nodemailer = require('nodemailer');

function smtpConfigurado() {
  return Boolean(
    process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS,
  );
}

function criarTransportador() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

function linkAutenticacao(caminho, token) {
  const url = new URL(caminho, process.env.APP_URL || 'http://127.0.0.1:4200');
  url.searchParams.set('token', token);
  return url.toString();
}

async function enviarEmailAutenticacao({
  destinatario,
  assunto,
  texto,
  html,
}) {
  if (!smtpConfigurado()) {
    throw new Error('Credenciais SMTP não configuradas.');
  }

  const transporter = criarTransportador();
  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: destinatario,
    subject: assunto,
    text: texto,
    html,
  });
}

async function enviarVerificacaoEmail({ destinatario, nome, token }) {
  const link = linkAutenticacao('/verificar-email', token);
  await enviarEmailAutenticacao({
    destinatario,
    assunto: 'Confirme seu e-mail no NexoDoa',
    texto: `Olá, ${nome}. Confirme seu e-mail acessando: ${link}`,
    html: `<div style="font-family:Arial;background:#050805;color:#fff;padding:24px"><h1 style="color:#00ff66">NexoDoa</h1><p>Olá, ${nome}!</p><p>Confirme seu endereço de e-mail para concluir a ativação da sua conta.</p><a href="${link}" style="display:inline-block;background:#00ff66;color:#050805;padding:12px;border-radius:6px;text-decoration:none">Confirmar e-mail</a><p>Este link expira em 24 horas.</p></div>`,
  });
}

async function enviarRecuperacaoSenha({ destinatario, nome, token }) {
  const link = linkAutenticacao('/redefinir-senha', token);
  await enviarEmailAutenticacao({
    destinatario,
    assunto: 'Recupere o acesso à sua conta NexoDoa',
    texto: `Olá, ${nome}. Redefina sua senha acessando: ${link}`,
    html: `<div style="font-family:Arial;background:#050805;color:#fff;padding:24px"><h1 style="color:#00ff66">NexoDoa</h1><p>Olá, ${nome}!</p><p>Use o link abaixo para redefinir sua senha.</p><a href="${link}" style="display:inline-block;background:#00ff66;color:#050805;padding:12px;border-radius:6px;text-decoration:none">Redefinir senha</a><p>Este link expira em uma hora.</p></div>`,
  });
}

module.exports = {
  enviarEmailAutenticacao,
  enviarVerificacaoEmail,
  enviarRecuperacaoSenha,
  smtpConfigurado,
};
