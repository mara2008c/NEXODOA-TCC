<!doctype html>
<html lang="pt-BR">
<body style="font-family:Arial,sans-serif;color:#223;margin:0;padding:24px;background:#f5f7f6">
  <div style="max-width:560px;margin:auto;background:#fff;padding:32px;border-radius:8px">
    <h1 style="color:#1f6f50">NexoDoa</h1>
    <p>Olá, {{ $nome }}.</p>
    <p>Recebemos uma solicitação para redefinir a senha da sua conta.</p>
    <p><a href="{{ $url }}">Redefinir senha</a></p>
    <p>Este link expira em uma hora e só pode ser usado uma vez. Se você não solicitou a redefinição, ignore esta mensagem.</p>
  </div>
</body>
</html>