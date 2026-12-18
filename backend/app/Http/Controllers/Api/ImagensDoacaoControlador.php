<?php

namespace App\Http\Controllers\Api;

use App\Models\Doacao;
use App\Models\Organizacao;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ImagensDoacaoControlador extends Controller
{
    public function enviar(Request $request, string $id): JsonResponse
    {
        $request->validate(['arquivo' => 'required|file|max:5120']);
        $doacao = $this->doacaoPropria($request, $id);
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada ou sem permissão.'], 404);

        $arquivo = $request->file('arquivo');
        $permitidos = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
        $tipoCliente = strtolower((string) $arquivo->getClientMimeType());
        if (! isset($permitidos[$tipoCliente])) {
            return response()->json(['mensagem' => 'Formato de imagem inválido.'], 422);
        }
        $caminhoReal = $arquivo->getRealPath();
        if (! is_string($caminhoReal) || ! is_file($caminhoReal)) {
            return response()->json(['mensagem' => 'O arquivo temporário da imagem não está disponível. Selecione-o novamente.'], 422);
        }
        $assinatura = file_get_contents($caminhoReal, false, null, 0, 12);
        $jpeg = str_starts_with($assinatura, "\xFF\xD8\xFF");
        $png = str_starts_with($assinatura, "\x89PNG\r\n\x1A\n");
        $webp = strlen($assinatura) >= 12 && substr($assinatura, 0, 4) === 'RIFF' && substr($assinatura, 8, 4) === 'WEBP';
        if (! ($jpeg || $png || $webp)) {
            return response()->json(['mensagem' => 'O conteúdo do arquivo não corresponde a uma imagem válida.'], 422);
        }

        $diretorio = public_path('uploads');
        if (! is_dir($diretorio)) mkdir($diretorio, 0755, true);
        $nome = (string) Str::uuid() . '.' . $permitidos[$tipoCliente];
        $arquivo->move($diretorio, $nome);
        $imagemId = (string) Str::uuid();
        $ordem = (int) (DB::table('imagens_doacoes')->where('doacao_id', $id)->max('ordem') ?? -1) + 1;
        DB::table('imagens_doacoes')->insert([
            'id' => $imagemId, 'doacao_id' => $id, 'url' => '/api/uploads/' . $nome,
            'tipo_mime' => $tipoCliente, 'ordem' => $ordem,
        ]);

        return response()->json(['id' => $imagemId, 'url' => '/api/uploads/' . $nome, 'tipoMime' => $tipoCliente, 'ordem' => $ordem], 201);
    }

    public function remover(Request $request, string $id, string $imagemId): JsonResponse
    {
        $doacao = $this->doacaoPropria($request, $id);
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada ou sem permissão.'], 404);
        $imagem = DB::table('imagens_doacoes')->where('id', $imagemId)->where('doacao_id', $id)->first();
        if (! $imagem) return response()->json(['mensagem' => 'Imagem não encontrada.'], 404);
        $arquivo = public_path('uploads/' . basename($imagem->url));
        if (is_file($arquivo)) unlink($arquivo);
        DB::table('imagens_doacoes')->where('id', $imagemId)->delete();
        return response()->json(['id' => $imagemId]);
    }

    private function doacaoPropria(Request $request, string $id): ?Doacao
    {
        if ($request->user()->perfil !== 'EMPRESA_DOADORA') return null;
        $organizacao = Organizacao::where('usuario_id', $request->user()->id)->first();
        if (! $organizacao) return null;
        return Doacao::where('id', $id)->where('organizacao_id', $organizacao->id)->first();
    }
}
