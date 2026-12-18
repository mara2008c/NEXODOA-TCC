<?php

namespace App\Http\Controllers\Api;

use App\Jobs\EnviarNotificacaoNovaDoacaoJob;
use App\Models\Categoria;
use App\Models\Doacao;
use App\Models\Organizacao;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class PublicacaoControlador extends Controller
{
    public function publicar(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'titulo' => 'required|string|max:120',
            'descricao' => 'required|string|max:2000',
            'categoriaId' => 'required|string',
            'quantidade' => 'required|string|max:100',
            'conservacao' => 'required|in:NOVO,USADO',
            'cidade' => 'required|string|max:80',
            'estado' => 'required|string|max:2',
            'expiraEm' => 'nullable|date',
            'enviarNotificacao' => 'sometimes|boolean',
        ]);

        $usuario = $request->user();
        if (! $usuario || $usuario->perfil !== 'EMPRESA_DOADORA') {
            return response()->json(['mensagem' => 'Somente empresas doadoras podem publicar.'], 403);
        }
        if (! $usuario->email_verificado) {
            return response()->json(['mensagem' => 'Confirme o e-mail antes de publicar.', 'codigo' => 'EMAIL_NAO_VERIFICADO'], 403);
        }
        if ($usuario->bloqueado) {
            return response()->json(['mensagem' => 'A conta está bloqueada.'], 403);
        }

        $organizacao = Organizacao::where('usuario_id', $usuario->id)->first();
        if (! $organizacao || ! $organizacao->ativa) {
            return response()->json(['mensagem' => 'A organização está inativa ou não foi encontrada.'], 403);
        }
        $categoria = Categoria::where('id', $dados['categoriaId'])->where('ativa', true)->first();
        if (! $organizacao || ! $categoria) {
            return response()->json(['mensagem' => 'Organização ou categoria inválida.'], 422);
        }

        $enviar = array_key_exists('enviarNotificacao', $dados) ? (bool) $dados['enviarNotificacao'] : true;
        $doacao = Doacao::create([
            'id' => (string) Str::uuid(),
            'organizacao_id' => $organizacao->id,
            'categoria_id' => $categoria->id,
            'titulo' => $dados['titulo'],
            'descricao' => $dados['descricao'],
            'quantidade' => $dados['quantidade'],
            'conservacao' => $dados['conservacao'],
            'cidade' => $dados['cidade'],
            'estado' => strtoupper($dados['estado']),
            'situacao' => 'DISPONIVEL',
            'publicada_em' => now(),
            'expira_em' => $dados['expiraEm'] ?? null,
            'enviar_notificacao' => $enviar,
        ]);

        $notificacoes = $enviar
            ? $this->notificarInteressadas($doacao, $organizacao)
            : ['disparadas' => 0, 'falhas' => 0];

        return response()->json([
            'id' => $doacao->id,
            'titulo' => $doacao->titulo,
            'notificacoes' => $notificacoes,
        ], 201);
    }

    private function notificarInteressadas(Doacao $doacao, Organizacao $doadora): array
    {
        if (! $doacao->enviar_notificacao) {
            return ['disparadas' => 0, 'falhas' => 0];
        }

        $destinatarios = DB::table('interesses')
            ->join('organizacoes', 'organizacoes.id', '=', 'interesses.organizacao_id')
            ->join('usuarios', 'usuarios.id', '=', 'organizacoes.usuario_id')
            ->leftJoin('preferencias_notificacao', 'preferencias_notificacao.organizacao_id', '=', 'organizacoes.id')
            ->where('interesses.categoria_id', $doacao->categoria_id)
            ->where('organizacoes.ativa', true)
            ->where('usuarios.email_verificado', true)
            ->where('usuarios.bloqueado', false)
            ->where('organizacoes.id', '!=', $doadora->id)
            ->where('preferencias_notificacao.ativo', true)
            ->where('preferencias_notificacao.email_ativo', true)
            ->select('organizacoes.id as organizacao_id', 'usuarios.email')
            ->distinct()
            ->get();

        $disparadas = 0;
        $falhas = 0;
        foreach ($destinatarios as $destinatario) {
            $id = hash('sha256', $doacao->id . ':' . $destinatario->organizacao_id);
            $existe = DB::table('notificacoes')->where('id', $id)->exists();
            if ($existe) {
                continue;
            }

            DB::table('notificacoes')->insert([
                'id' => $id,
                'organizacao_id' => $destinatario->organizacao_id,
                'doacao_id' => $doacao->id,
                'destinatario_email' => $destinatario->email,
                'tentativa' => 1,
                'resultado' => 'PENDENTE',
                'erro' => null,
                'criado_em' => now(),
                'canal' => 'EMAIL',
            ]);
            try {
                EnviarNotificacaoNovaDoacaoJob::dispatch($id);
                $disparadas++;
            } catch (\Throwable $erro) {
                DB::table('notificacoes')->where('id', $id)->update([
                    'resultado' => 'FALHA',
                    'erro' => mb_substr('Falha ao enfileirar: ' . $erro->getMessage(), 0, 2000),
                ]);
                $falhas++;
            }
        }

        return ['disparadas' => $disparadas, 'falhas' => $falhas];
    }
}
