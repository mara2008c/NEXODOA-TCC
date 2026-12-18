<?php

namespace App\Http\Controllers\Api;

use App\Models\Categoria;
use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

class InteressesNotificacoesControlador extends Controller
{
    public function interesses(Request $request): JsonResponse
    {
        if ($request->user()?->perfil !== 'ORGANIZACAO_RECEPTORA') {
            return response()->json(['mensagem' => 'Somente organizações receptoras podem gerir interesses.'], 403);
        }
        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json([]);
        }

        $categorias = Categoria::join('interesses', 'interesses.categoria_id', '=', 'categorias.id')
            ->where('interesses.organizacao_id', $organizacao->id)
            ->where('categorias.ativa', true)
            ->orderBy('categorias.nome')
            ->get(['categorias.id', 'categorias.nome', 'categorias.descricao']);

        return response()->json($categorias);
    }

    public function atualizarInteresses(Request $request): JsonResponse
    {
        if ($request->user()?->perfil !== 'ORGANIZACAO_RECEPTORA') {
            return response()->json(['mensagem' => 'Somente organizações receptoras podem gerir interesses.'], 403);
        }
        $dados = $request->validate(['categoriasIds' => 'required|array', 'categoriasIds.*' => 'string']);
        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json(['mensagem' => 'Organização não encontrada.'], 404);
        }

        $ids = Categoria::whereIn('id', $dados['categoriasIds'])->where('ativa', true)->pluck('id')->all();
        DB::transaction(function () use ($organizacao, $ids) {
            DB::table('interesses')->where('organizacao_id', $organizacao->id)->delete();
            foreach ($ids as $id) {
                DB::table('interesses')->insert(['organizacao_id' => $organizacao->id, 'categoria_id' => $id]);
            }
        });

        return $this->interesses($request);
    }

    public function preferencias(Request $request): JsonResponse
    {
        if ($request->user()?->perfil !== 'ORGANIZACAO_RECEPTORA') {
            return response()->json(['mensagem' => 'Somente organizações receptoras podem gerir preferências.'], 403);
        }
        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json(['mensagem' => 'Organização não encontrada.'], 404);
        }

        $preferencia = DB::table('preferencias_notificacao')->where('organizacao_id', $organizacao->id)->first();
        return response()->json($preferencia ?: [
            'organizacao_id' => $organizacao->id,
            'ativo' => 1,
            'email_ativo' => 1,
            'interna_ativa' => 1,
        ]);
    }

    public function atualizarPreferencias(Request $request): JsonResponse
    {
        if ($request->user()?->perfil !== 'ORGANIZACAO_RECEPTORA') {
            return response()->json(['mensagem' => 'Somente organizações receptoras podem gerir preferências.'], 403);
        }
        $dados = $request->validate([
            'ativo' => 'sometimes|boolean',
            'emailAtivo' => 'sometimes|boolean',
            'email_ativo' => 'sometimes|boolean',
            'internaAtiva' => 'sometimes|boolean',
            'interna_ativa' => 'sometimes|boolean',
        ]);
        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json(['mensagem' => 'Organização não encontrada.'], 404);
        }

        $campos = [];
        foreach ([['ativo', 'ativo'], ['emailAtivo', 'email_ativo'], ['email_ativo', 'email_ativo'], ['internaAtiva', 'interna_ativa'], ['interna_ativa', 'interna_ativa']] as [$entrada, $coluna]) {
            if (array_key_exists($entrada, $dados)) {
                $campos[$coluna] = (bool) $dados[$entrada];
            }
        }
        DB::table('preferencias_notificacao')->updateOrInsert(['organizacao_id' => $organizacao->id], $campos);

        return $this->preferencias($request);
    }

    public function historico(Request $request): JsonResponse
    {
        if ($request->user()?->perfil !== 'ORGANIZACAO_RECEPTORA') {
            return response()->json(['mensagem' => 'Somente organizações receptoras podem consultar este histórico.'], 403);
        }
        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json([]);
        }

        return response()->json(DB::table('notificacoes')
            ->where('organizacao_id', $organizacao->id)
            ->orderByDesc('criado_em')
            ->get());
    }

    public function notificacoes(Request $request): JsonResponse
    {
        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json([]);
        }

        $linhas = DB::table('notificacoes as n')
            ->join('doacoes as d', 'd.id', '=', 'n.doacao_id')
            ->join('categorias as c', 'c.id', '=', 'd.categoria_id')
            ->where('n.organizacao_id', $organizacao->id)
            ->where('n.canal', 'EMAIL')
            ->orderByDesc('n.criado_em')
            ->get([
                'n.id', 'n.destinatario_email', 'n.tentativa', 'n.resultado', 'n.erro', 'n.criado_em',
                'd.id as doacao_id', 'd.titulo', 'd.cidade', 'd.estado', 'd.situacao', 'c.nome as categoria_nome',
            ]);

        return response()->json($linhas->map(fn ($linha) => [
            'id' => $linha->id,
            'destinatarioEmail' => $linha->destinatario_email,
            'tentativa' => $linha->tentativa,
            'resultado' => $linha->resultado,
            'erro' => $linha->erro,
            'criadoEm' => $linha->criado_em,
            'donation' => [
                'id' => $linha->doacao_id,
                'titulo' => $linha->titulo,
                'cidade' => $linha->cidade,
                'estado' => $linha->estado,
                'situacao' => $linha->situacao,
                'category' => ['nome' => $linha->categoria_nome],
            ],
        ]));
    }

    public function notificacoesInternas(Request $request): JsonResponse
    {
        if (! $this->podeAcessarNotificacoesInternas($request)) {
            return response()->json(['mensagem' => 'Perfil sem permissão para consultar notificações.'], 403);
        }
        if ($request->user()->perfil === 'ADMIN') {
            return response()->json([]);
        }

        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json([]);
        }

        $linhas = DB::table('notificacoes_internas as n')
            ->leftJoin('doacoes as d', 'd.id', '=', 'n.doacao_id')
            ->where('n.organizacao_id', $organizacao->id)
            ->orderByDesc('n.criada_em')
            ->get([
                'n.id', 'n.titulo', 'n.mensagem', 'n.lida', 'n.criada_em as criadaEm',
                'n.doacao_id as doacaoId', 'd.titulo as doacaoTitulo', 'd.situacao as doacaoSituacao',
            ])
            ->map(fn ($linha) => array_merge((array) $linha, ['lida' => (bool) $linha->lida]));

        return response()->json($linhas);
    }

    public function marcarNotificacaoInternaComoLida(Request $request, string $id): JsonResponse
    {
        if (! $this->podeAcessarNotificacoesInternas($request)) {
            return response()->json(['mensagem' => 'Perfil sem permissão para atualizar notificações.'], 403);
        }
        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json(['mensagem' => 'Organização não encontrada.'], 404);
        }

        $consulta = DB::table('notificacoes_internas')
            ->where('id', $id)
            ->where('organizacao_id', $organizacao->id);
        if (! $consulta->exists()) {
            return response()->json(['mensagem' => 'Notificação não encontrada.'], 404);
        }
        $consulta->update(['lida' => true]);

        return response()->json(['id' => $id, 'lida' => true]);
    }

    public function marcarTodasNotificacoesInternasComoLidas(Request $request): JsonResponse
    {
        if (! $this->podeAcessarNotificacoesInternas($request)) {
            return response()->json(['mensagem' => 'Perfil sem permissão para atualizar notificações.'], 403);
        }
        $organizacao = $this->organizacaoDoUsuario($request->user());
        if (! $organizacao) {
            return response()->json(['mensagem' => 'Organização não encontrada.'], 404);
        }

        DB::table('notificacoes_internas')
            ->where('organizacao_id', $organizacao->id)
            ->update(['lida' => true]);

        return response()->json(['lidas' => true]);
    }

    private function podeAcessarNotificacoesInternas(Request $request): bool
    {
        return in_array($request->user()?->perfil, ['ORGANIZACAO_RECEPTORA', 'EMPRESA_DOADORA', 'ADMIN'], true);
    }

    private function organizacaoDoUsuario(?Usuario $usuario): ?Organizacao
    {
        return $usuario ? Organizacao::where('usuario_id', $usuario->id)->first() : null;
    }
}
