<?php

namespace App\Http\Controllers\Api;

use App\Models\Categoria;
use App\Models\Doacao;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use JsonException;

class CatalogoControlador extends Controller
{
    public function categorias(): JsonResponse
    {
        return response()->json(Categoria::where('ativa', true)->orderBy('nome')->get(['id', 'nome', 'descricao']));
    }

    public function index(Request $request): JsonResponse
    {
        $consulta = Doacao::with(['categoria:id,nome', 'organizacao:id,razao_social'])
            ->whereIn('situacao', ['DISPONIVEL', 'EM_NEGOCIACAO'])
            ->where(function ($q) {
                $q->whereNull('expira_em')->orWhere('expira_em', '>', now());
            })
            ->orderByDesc('publicada_em');

        if ($request->filled('busca')) {
            $busca = '%' . $request->string('busca') . '%';
            $consulta->where(function ($q) use ($busca) {
                $q->where('titulo', 'like', $busca)->orWhere('descricao', 'like', $busca);
            });
        }
        if ($request->filled('categoriaId')) {
            $consulta->where('categoria_id', $request->string('categoriaId'));
        }
        if ($request->filled('cidade')) {
            $consulta->where('cidade', 'like', '%' . $request->string('cidade') . '%');
        }
        if ($request->filled('estado')) {
            $consulta->where('estado', strtoupper((string) $request->string('estado')));
        }

        return response()->json($consulta->get()->map(fn ($doacao) => $this->mapear($doacao)));
    }

    public function mostrar(string $id): JsonResponse
    {
        $doacao = Doacao::with(['categoria:id,nome', 'organizacao:id,razao_social'])
            ->whereIn('situacao', ['DISPONIVEL', 'EM_NEGOCIACAO'])
            ->findOrFail($id);
        return response()->json($this->mapear($doacao));
    }

    public function salvos(Request $request): JsonResponse
    {
        $doacoes = Doacao::query()
            ->join('itens_salvos as salvos', 'salvos.doacao_id', '=', 'doacoes.id')
            ->with(['categoria:id,nome', 'organizacao:id,razao_social'])
            ->where('salvos.usuario_id', $request->user()->id)
            ->orderByDesc('salvos.criado_em')
            ->select('doacoes.*')
            ->get();

        return response()->json($doacoes->map(fn (Doacao $doacao) => $this->mapear($doacao)));
    }

    public function salvar(Request $request): JsonResponse
    {
        $dados = $request->validate(['doacaoId' => ['required', 'string', 'max:80']]);
        $doacaoId = $dados['doacaoId'];

        if (! Doacao::whereKey($doacaoId)->exists()) {
            return response()->json(['mensagem' => 'A doação não foi encontrada.'], 404);
        }

        $inserido = DB::table('itens_salvos')->insertOrIgnore([
            'usuario_id' => $request->user()->id,
            'doacao_id' => $doacaoId,
        ]);

        return response()->json(['salvo' => true], $inserido ? 201 : 200);
    }

    public function removerSalvo(Request $request, string $doacaoId): \Illuminate\Http\Response
    {
        DB::table('itens_salvos')
            ->where('usuario_id', $request->user()->id)
            ->where('doacao_id', $doacaoId)
            ->delete();

        return response()->noContent();
    }

    public function contato(Request $request, string $id): JsonResponse
    {
        if ($request->user()?->perfil !== 'ORGANIZACAO_RECEPTORA') {
            return response()->json(['mensagem' => 'Somente organizações receptoras podem consultar o contato.'], 403);
        }

        $doacao = Doacao::with('organizacao.usuario')->find($id);
        if (! $doacao) {
            return response()->json(['mensagem' => 'Doação não encontrada.'], 404);
        }

        $responsavel = $doacao->organizacao?->usuario;
        if ($responsavel) {
            $configuracoes = DB::table('preferencias_usuario')
                ->where('usuario_id', $responsavel->id)
                ->value('configuracoes_json');
            try {
                $preferencias = $configuracoes ? json_decode($configuracoes, true, 512, JSON_THROW_ON_ERROR) : [];
            } catch (JsonException) {
                return response()->json([
                    'codigo' => 'PREFERENCIAS_INVALIDAS',
                    'mensagem' => 'Não foi possível verificar as preferências de privacidade do contato.',
                ], 500);
            }
            if (($preferencias['privacidade']['compartilharTelefone'] ?? true) === false) {
                return response()->json([
                    'mensagem' => 'A organização doadora optou por não compartilhar o telefone de contato.',
                ], 403);
            }
        }

        return response()->json([
            'mensagem' => 'Use a solicitação da plataforma para demonstrar interesse nesta doação.',
            'codigo' => 'CONTATO_INTERNO',
        ], 422);
    }

    private function mapear(Doacao $doacao): array
    {
        return [
            'id' => $doacao->id,
            'titulo' => $doacao->titulo,
            'descricao' => $doacao->descricao,
            'categoria' => $doacao->categoria ? ['id' => $doacao->categoria->id, 'nome' => $doacao->categoria->nome] : null,
            'doadora' => $doacao->organizacao?->razao_social,
            'quantidade' => $doacao->quantidade,
            'cidade' => $doacao->cidade,
            'estado' => $doacao->estado,
            'publicadaEm' => $doacao->publicada_em,
            'expiraEm' => $doacao->expira_em,
            'conservacao' => $doacao->conservacao,
            'situacao' => $doacao->situacao,
            'imagens' => DB::table('imagens_doacoes')->where('doacao_id', $doacao->id)->orderBy('ordem')->get(['id', 'url', 'tipo_mime as tipoMime', 'ordem']),
        ];
    }
}
