<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:32px 16px;background:#f1f5f2;color:#20352c;font-family:Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #dce7df;border-radius:8px;overflow:hidden">
    <div style="padding:24px 32px;background:#174d3a;color:#fff">
      <p style="margin:0;font-size:13px;font-weight:bold;letter-spacing:1px">NEXODOA</p>
      <h1 style="margin:14px 0 0;font-size:24px">Confirme seu e-mail</h1>
    </div>
    <div style="padding:28px 32px">
      <p style="margin:0 0 16px">Olá, {{ $nome }}.</p>
      <p style="margin:0 0 20px;line-height:1.6">Digite este código na tela de confirmação para concluir seu cadastro:</p>
      <div style="padding:18px;background:#edf5ef;border:1px solid #d5e5d9;border-radius:6px;text-align:center;color:#174d3a;font-size:34px;font-weight:bold;letter-spacing:8px">
        {{ $codigo }}
      </div>
      <p style="margin:20px 0 0;line-height:1.6"><strong>O código expira em 10 minutos.</strong></p>
      <p style="margin:18px 0 0;color:#52645a;font-size:14px;line-height:1.6">Se você não solicitou este cadastro, ignore esta mensagem. Nenhuma conta será ativada sem a confirmação do código.</p>
    </div>
    <div style="padding:16px 32px;background:#f7faf8;color:#718078;font-size:12px">NexoDoa · Conectando doações a quem precisa</div>
  </div>
</body>
</html>
