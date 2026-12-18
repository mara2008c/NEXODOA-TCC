<!doctype html>
<html lang="pt-BR">
<body style="font-family:Arial,sans-serif;color:#223;margin:0;padding:24px;background:#f5f7f6">
  <div style="max-width:560px;margin:auto;background:#fff;padding:32px;border-radius:8px">
    <h1 style="color:#1f6f50">NexoDoa</h1>
    <p>Olá, {{ $nome }}.</p>
    <p>Recebemos um pedido para alterar o e-mail da sua conta.</p>
    <p><a href="{{ $url }}">Confirmar novo e-mail</a></p>
    <p>Este link expira em uma hora e só pode ser usado uma vez. Seu endereço atual permanece ativo até a confirmação.</p>
  </div>
</body>
</html>