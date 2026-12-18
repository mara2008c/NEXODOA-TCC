<?php

namespace App\Http\Controllers\Api;

use App\Models\Doacao;
use App\Models\Organizacao;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class GestaoDoacoesControlador extends Controller
{
    public function minhas(Request $request): JsonResponse
    {
        $organizacao = $this->organizacaoDoUsuario($request);
        if (! $organizacao) return response()->json([]);

        return response()->json(Doacao::with(['categoria:id,nome', 'organizacao:id,razao_social'])
            ->where('organizacao_id', $organizacao->id)
            ->orderByDesc('publicada_em')
            ->get()->map(fn ($doacao) => $this->mapear($doacao)));
    }

    public function atualizar(Request $request, string $id): JsonResponse
    {
        $dados = $request->validate([
            'titulo' => 'sometimes|string|max:120',
            'descricao' => 'sometimes|string|max:2000',
            'quantidade' => 'sometimes|string|max:100',
            'conservacao' => 'sometimes|in:NOVO,USADO',
            'cidade' => 'sometimes|string|max:80',
            'estado' => 'sometimes|string|max:2',
            'expiraEm' => 'sometimes|nullable|date',
            'categoriaId' => 'sometimes|string',
        ]);
        $doacao = $this->doacaoPropria($request, $id);
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada ou sem permissão.'], 404);

        $campos = [];
        foreach (['titulo', 'descricao', 'quantidade', 'conservacao', 'cidade'] as $campo) {
            if (array_key_exists($campo, $dados)) $campos[$campo] = $dados[$campo];
        }
        if (array_key_exists('estado', $dados)) $campos['estado'] = strtoupper($dados['estado']);
        if (array_key_exists('expiraEm', $dados)) $campos['expira_em'] = $dados['expiraEm'];
        if (array_key_exists('categoriaId', $dados)) {
            if (! DB::table('categorias')->where('id', $dados['categoriaId'])->where('ativa', true)->exists()) {
                return response()->json(['mensagem' => 'Categoria inválida.'], 422);
            }
            $campos['categoria_id'] = $dados['categoriaId'];
        }
        if ($campos) {
            $doacao->update($campos);
            $this->registrarHistorico($doacao->id, $request->user()->id, 'EDITADA', 'Dados da doação atualizados');
        }

        return response()->json($this->mapear($doacao->fresh(['categoria', 'organizacao'])));
    }

    public function situacao(Request $request, string $id): JsonResponse
    {
        $dados = $request->validate(['situacao' => 'required|in:DISPONIVEL,EM_NEGOCIACAO,CONCLUIDA,CANCELADA,EXPIRADA']);
        $doacao = $this->doacaoPropria($request, $id);
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada ou sem permissão.'], 404);
        $doacao->update(['situacao' => $dados['situacao']]);
        $this->registrarHistorico($doacao->id, $request->user()->id, $dados['situacao'], 'Situação alterada para ' . $dados['situacao']);
        return response()->json($this->mapear($doacao->fresh(['categoria', 'organizacao'])));
    }

    public function cancelar(Request $request, string $id): JsonResponse
    {
        $doacao = $this->doacaoPropria($request, $id);
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada ou sem permissão.'], 404);
        $doacao->update(['situacao' => 'CANCELADA']);
        $this->registrarHistorico($doacao->id, $request->user()->id, 'CANCELADA', 'Doação cancelada pela empresa doadora');
        return response()->json($this->mapear($doacao->fresh(['categoria', 'organizacao'])));
    }

    public function historico(Request $request, string $id): JsonResponse
    {
        $doacao = $this->doacaoPropria($request, $id);
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada ou sem permissão.'], 404);
        $linhas = DB::table('historico_doacoes')->leftJoin('usuarios', 'usuarios.id', '=', 'historico_doacoes.usuario_id')
            ->where('doacao_id', $doacao->id)->orderByDesc('criado_em')
            ->get(['historico_doacoes.id', 'acao', 'detalhes', 'criado_em', 'usuarios.nome as usuario']);
        return response()->json($linhas);
    }

    private function organizacaoDoUsuario(Request $request): ?Organizacao
    {
        return Organizacao::where('usuario_id', $request->user()->id)->first();
    }

    private function doacaoPropria(Request $request, string $id): ?Doacao
    {
        if ($request->user()->perfil !== 'EMPRESA_DOADORA') return null;
        $organizacao = $this->organizacaoDoUsuario($request);
        if (! $organizacao) return null;
        return Doacao::with(['categoria', 'organizacao'])->where('id', $id)->where('organizacao_id', $organizacao->id)->first();
    }

    private function registrarHistorico(string $doacaoId, string $usuarioId, string $acao, string $detalhes): void
    {
        DB::table('historico_doacoes')->insert([
            'id' => (string) Str::uuid(), 'doacao_id' => $doacaoId, 'usuario_id' => $usuarioId,
            'acao' => $acao, 'detalhes' => $detalhes, 'criado_em' => now(),
        ]);
    }

    private function mapear(Doacao $doacao): array
    {
        return [
            'id' => $doacao->id, 'titulo' => $doacao->titulo, 'descricao' => $doacao->descricao,
            'categoria' => $doacao->categoria ? ['id' => $doacao->categoria->id, 'nome' => $doacao->categoria->nome] : null,
            'doadora' => $doacao->organizacao?->razao_social, 'quantidade' => $doacao->quantidade,
            'cidade' => $doacao->cidade, 'estado' => $doacao->estado, 'publicadaEm' => $doacao->publicada_em,
            'expiraEm' => $doacao->expira_em, 'conservacao' => $doacao->conservacao,
            'situacao' => $doacao->situacao,
            'imagens' => DB::table('imagens_doacoes')->where('doacao_id', $doacao->id)->orderBy('ordem')->get([
                'id', 'url', 'tipo_mime as tipoMime', 'ordem',
            ]),
        ];
    }
}
