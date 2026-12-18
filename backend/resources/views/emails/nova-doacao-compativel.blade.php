<!doctype html>
<html lang="pt-BR">
<body style="font-family:Arial,sans-serif;color:#223;margin:0;padding:24px;background:#f5f7f6">
  <div style="max-width:620px;margin:auto;background:#fff;padding:32px;border-radius:8px">
    <h1 style="color:#1f6f50">NexoDoa</h1>
    <p>Uma nova doação compatível com seus interesses foi publicada.</p>
    <h2>{{ $doacao->titulo }}</h2>
    <p><strong>Categoria:</strong> {{ $doacao->categoria?->nome }}</p>
    <p><strong>Descrição:</strong> {{ $doacao->descricao }}</p>
    <p><strong>Quantidade disponível:</strong> {{ $doacao->quantidade }}</p>
    <p><strong>Localização:</strong> {{ $doacao->cidade }} / {{ $doacao->estado }}</p>
    <p><strong>Prazo:</strong> {{ $doacao->expira_em ?: 'Não informado' }}</p>
    @if ($contatoTelefone)
      <p><strong>Contato da organização doadora:</strong> {{ $contatoTelefone }}</p>
    @endif
    <p>
      <a href="{{ $urlVisualizar }}" style="display:inline-block;padding:12px 18px;background:#1f6f50;color:white;text-decoration:none;border-radius:6px">
        Visualizar no NexoDoa
      </a>
    </p>
  </div>
</body>
</html>
