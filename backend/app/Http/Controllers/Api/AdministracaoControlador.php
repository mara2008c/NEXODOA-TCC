<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class AdministracaoControlador extends Controller
{
    private function admin(Request $request): bool
    {
        return $request->user()?->perfil === 'ADMIN';
    }

    private function negar(Request $request): ?JsonResponse
    {
        return $this->admin($request) ? null : response()->json(['mensagem' => 'Acesso administrativo negado.'], 403);
    }

    private function registrarAcao(Request $request, string $acao, array $detalhes): void
    {
        DB::table('logs_administrativos')->insert([
            'id' => (string) Str::uuid(),
            'administrador_id' => $request->user()->id,
            'acao' => $acao,
            'detalhes' => json_encode($detalhes, JSON_UNESCAPED_UNICODE),
            'criado_em' => now(),
        ]);
    }

    public function categorias(Request $request): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $linhas = DB::table('categorias')->orderBy('nome')->get();
        return response()->json($linhas->map(fn ($c) => [
            'id' => $c->id, 'nome' => $c->nome, 'descricao' => $c->descricao,
            'ativa' => (bool) $c->ativa, '_count' => ['doacoes' => DB::table('doacoes')->where('categoria_id', $c->id)->count()],
        ]));
    }

    public function criarCategoria(Request $request): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $dados = $request->validate(['nome' => 'required|string|min:2|max:80', 'descricao' => 'nullable|string|max:300']);
        if (DB::table('categorias')->where('nome', $dados['nome'])->exists()) return response()->json(['mensagem' => 'Já existe uma categoria com este nome.'], 409);
        $id = (string) Str::uuid();
        DB::table('categorias')->insert(['id' => $id, 'nome' => $dados['nome'], 'descricao' => $dados['descricao'] ?? null, 'ativa' => 1]);
        $this->registrarAcao($request, 'categoria.criada', ['categoriaId' => $id]);
        return response()->json(['id' => $id, 'nome' => $dados['nome'], 'descricao' => $dados['descricao'] ?? null, 'ativa' => true, '_count' => ['doacoes' => 0]], 201);
    }

    public function atualizarCategoria(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $dados = $request->validate(['nome' => 'sometimes|string|min:2|max:80', 'descricao' => 'sometimes|nullable|string|max:300', 'ativa' => 'sometimes|boolean']);
        $categoria = DB::table('categorias')->where('id', $id)->first();
        if (! $categoria) return response()->json(['mensagem' => 'Categoria não encontrada.'], 404);
        $campos = [];
        if (array_key_exists('nome', $dados)) $campos['nome'] = $dados['nome'];
        if (array_key_exists('descricao', $dados)) $campos['descricao'] = $dados['descricao'];
        if (array_key_exists('ativa', $dados)) $campos['ativa'] = (bool) $dados['ativa'];
        DB::table('categorias')->where('id', $id)->update($campos);
        $this->registrarAcao($request, 'categoria.atualizada', ['categoriaId' => $id]);
        $atual = DB::table('categorias')->where('id', $id)->first();
        return response()->json(['id' => $atual->id, 'nome' => $atual->nome, 'descricao' => $atual->descricao, 'ativa' => (bool) $atual->ativa, '_count' => ['doacoes' => DB::table('doacoes')->where('categoria_id', $id)->count()]]);
    }

    public function empresas(Request $request): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $busca = trim((string) $request->query('busca'));
        $consulta = DB::table('organizacoes')->join('usuarios', 'usuarios.id', '=', 'organizacoes.usuario_id');
        if ($busca !== '') $consulta->where(function ($q) use ($busca) { $q->where('organizacoes.razao_social', 'like', '%' . $busca . '%')->orWhere('usuarios.email', 'like', '%' . $busca . '%'); });
        $linhas = $consulta->get(['organizacoes.*', 'usuarios.email', 'usuarios.criado_em']);
        return response()->json($linhas->map(fn ($o) => ['id' => $o->id, 'razaoSocial' => $o->razao_social, 'cnpj' => $o->cnpj, 'cidade' => $o->cidade, 'estado' => $o->estado, 'ativa' => (bool) $o->ativa, 'user' => ['email' => $o->email], 'criadoEm' => $o->criado_em]));
    }

    public function atividadeEmpresa(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $dados = $request->validate(['ativa' => 'required|boolean']);
        $organizacao = DB::table('organizacoes')->where('id', $id)->first();
        if (! $organizacao) return response()->json(['mensagem' => 'Organização não encontrada.'], 404);
        DB::table('organizacoes')->where('id', $id)->update(['ativa' => (bool) $dados['ativa']]);
        DB::table('usuarios')->where('id', $organizacao->usuario_id)->update(['bloqueado' => $dados['ativa'] ? 0 : 1]);
        $this->registrarAcao($request, $dados['ativa'] ? 'empresa.reativada' : 'empresa.suspensa', ['organizacaoId' => $id]);
        return response()->json(['id' => $id, 'ativa' => (bool) $dados['ativa']]);
    }

    public function doacoes(Request $request): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $consulta = DB::table('doacoes')
            ->join('categorias', 'categorias.id', '=', 'doacoes.categoria_id')
            ->join('organizacoes', 'organizacoes.id', '=', 'doacoes.organizacao_id')
            ->join('usuarios', 'usuarios.id', '=', 'organizacoes.usuario_id')
            ->orderByDesc('doacoes.publicada_em');

        if ($request->filled('situacao')) $consulta->where('doacoes.situacao', strtoupper((string) $request->query('situacao')));
        if ($request->filled('categoriaId')) $consulta->where('doacoes.categoria_id', (string) $request->query('categoriaId'));
        if ($busca = trim((string) $request->query('busca'))) {
            $consulta->where(function ($q) use ($busca) {
                $q->where('doacoes.titulo', 'like', '%' . $busca . '%')
                    ->orWhere('organizacoes.razao_social', 'like', '%' . $busca . '%');
            });
        }

        $linhas = $consulta->limit(300)->get(['doacoes.*', 'categorias.nome as categoria_nome', 'organizacoes.razao_social', 'usuarios.email', 'usuarios.perfil']);
        $ids = $linhas->pluck('id')->all();
        $imagens = collect();
        if ($ids) {
            $imagens = DB::table('imagens_doacoes')
                ->whereIn('doacao_id', $ids)
                ->orderBy('doacao_id')
                ->orderBy('ordem')
                ->get(['id', 'doacao_id', 'url', 'tipo_mime as tipoMime', 'ordem'])
                ->groupBy('doacao_id');
        }
        return response()->json($linhas->map(fn ($d) => [
            'id' => $d->id, 'titulo' => $d->titulo, 'descricao' => $d->descricao,
            'situacao' => $d->situacao, 'cidade' => $d->cidade, 'estado' => $d->estado,
            'publicadaEm' => $d->publicada_em, 'expiraEm' => $d->expira_em,
            'category' => ['id' => $d->categoria_id, 'nome' => $d->categoria_nome],
            'doador' => ['email' => $d->email, 'perfil' => $d->perfil, 'company' => ['razaoSocial' => $d->razao_social]],
            'imagens' => $imagens->get($d->id, collect())->values()->map(fn ($imagem) => [
                'id' => $imagem->id, 'url' => $imagem->url,
                'tipoMime' => $imagem->tipoMime, 'ordem' => $imagem->ordem,
            ]),
        ]));
    }

    public function revisarDoacao(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $dados = $request->validate(['motivo' => 'required|string|min:10|max:2000']);
        $doacao = DB::table('doacoes')->where('id', $id)->first();
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada.'], 404);
        $this->alterarSituacaoModerada($request, $doacao, 'EM_REVISAO', $dados['motivo'], 'doacao.revisao', 'Publicação em revisão');
        return response()->json(['id' => $id, 'situacao' => 'EM_REVISAO', 'motivo' => $dados['motivo']]);
    }

    public function liberarDoacao(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $dados = $request->validate(['motivo' => 'nullable|string|max:2000']);
        $doacao = DB::table('doacoes')->where('id', $id)->first();
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada.'], 404);
        $motivo = $dados['motivo'] ?? 'Publicação liberada após análise administrativa.';
        $this->alterarSituacaoModerada($request, $doacao, 'DISPONIVEL', $motivo, 'doacao.liberada', 'Publicação liberada');
        return response()->json(['id' => $id, 'situacao' => 'DISPONIVEL', 'motivo' => $motivo]);
    }

    public function rejeitarDoacao(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $dados = $request->validate(['motivo' => 'required|string|min:10|max:2000']);
        $doacao = DB::table('doacoes')->where('id', $id)->first();
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada.'], 404);
        $this->alterarSituacaoModerada($request, $doacao, 'REJEITADA', $dados['motivo'], 'doacao.rejeitada', 'Publicação rejeitada');
        return response()->json(['id' => $id, 'situacao' => 'REJEITADA', 'motivo' => $dados['motivo']]);
    }

    private function alterarSituacaoModerada(Request $request, object $doacao, string $novoEstado, string $motivo, string $acao, string $titulo): void
    {
        $estadoAnterior = $doacao->situacao;
        DB::transaction(function () use ($request, $doacao, $estadoAnterior, $novoEstado, $motivo, $acao, $titulo): void {
            DB::table('doacoes')->where('id', $doacao->id)->update(['situacao' => $novoEstado]);
            DB::table('historico_doacoes')->insert([
                'id' => (string) Str::uuid(), 'doacao_id' => $doacao->id,
                'usuario_id' => $request->user()->id, 'acao' => $novoEstado,
                'detalhes' => json_encode([
                    'estadoAnterior' => $estadoAnterior, 'novoEstado' => $novoEstado,
                    'motivo' => $motivo, 'administradorId' => $request->user()->id,
                    'administradorEmail' => $request->user()->email, 'criadoEm' => now()->toIso8601String(),
                ], JSON_UNESCAPED_UNICODE), 'criado_em' => now(),
            ]);
            $this->registrarAcao($request, $acao, ['doacaoId' => $doacao->id, 'motivo' => $motivo]);
            DB::table('notificacoes_internas')->insert([
                'id' => (string) Str::uuid(), 'organizacao_id' => $doacao->organizacao_id,
                'doacao_id' => $doacao->id, 'titulo' => $titulo,
                'mensagem' => $motivo, 'lida' => 0, 'criada_em' => now(),
            ]);
        });
    }

    public function cancelarDoacao(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $dados = $request->validate(['motivo' => 'nullable|string|min:10|max:2000']);
        $doacao = DB::table('doacoes')->where('id', $id)->first();
        if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada.'], 404);
        $motivo = trim((string) ($dados['motivo'] ?? 'Cancelamento administrativo sem justificativa adicional.'));
        DB::transaction(function () use ($request, $doacao, $motivo): void {
            DB::table('doacoes')->where('id', $doacao->id)->update(['situacao' => 'CANCELADA']);
            DB::table('historico_doacoes')->insert([
                'id' => (string) Str::uuid(), 'doacao_id' => $doacao->id,
                'usuario_id' => $request->user()->id, 'acao' => 'CANCELADA',
                'detalhes' => json_encode([
                    'estadoAnterior' => $doacao->situacao,
                    'novoEstado' => 'CANCELADA',
                    'motivo' => $motivo,
                    'administradorId' => $request->user()->id,
                    'administradorEmail' => $request->user()->email,
                    'criadoEm' => now()->toIso8601String(),
                ], JSON_UNESCAPED_UNICODE), 'criado_em' => now(),
            ]);
            $this->registrarAcao($request, 'doacao.cancelada', ['doacaoId' => $doacao->id, 'motivo' => $motivo]);
        });
        return response()->json(['id' => $id, 'situacao' => 'CANCELADA']);
    }

    public function resumo(Request $request): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        return response()->json([
            'usuarios' => DB::table('usuarios')->count(), 'organizacoes' => DB::table('organizacoes')->count(),
            'categorias' => DB::table('categorias')->count(), 'doacoes' => DB::table('doacoes')->count(),
            'solicitacoes' => DB::table('solicitacoes')->count(), 'notificacoesEmail' => DB::table('notificacoes')->count(),
        ]);
    }

    public function logs(Request $request): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $linhas = DB::table('logs_administrativos')->leftJoin('usuarios', 'usuarios.id', '=', 'logs_administrativos.administrador_id')->orderByDesc('criado_em')->limit(100)->get(['logs_administrativos.*', 'usuarios.nome as administrador_nome', 'usuarios.email as administrador_email']);
        return response()->json($linhas->map(fn ($l) => ['id' => $l->id, 'acao' => $l->acao, 'detalhes' => $l->detalhes, 'criadoEm' => $l->criado_em, 'administrador' => $l->administrador_nome ? ['nome' => $l->administrador_nome, 'email' => $l->administrador_email] : null]));
    }

    public function notificacoes(Request $request): JsonResponse
    {
        if ($negado = $this->negar($request)) return $negado;
        $linhas = DB::table('notificacoes')->leftJoin('organizacoes', 'organizacoes.id', '=', 'notificacoes.organizacao_id')->leftJoin('doacoes', 'doacoes.id', '=', 'notificacoes.doacao_id')->leftJoin('categorias', 'categorias.id', '=', 'doacoes.categoria_id')->orderByDesc('notificacoes.criado_em')->get(['notificacoes.*', 'organizacoes.razao_social', 'doacoes.titulo', 'doacoes.situacao', 'categorias.nome as categoria_nome']);
        return response()->json($linhas->map(fn ($n) => ['id' => $n->id, 'destinatarioEmail' => $n->destinatario_email, 'tentativa' => $n->tentativa, 'resultado' => $n->resultado, 'erro' => $n->erro, 'criadoEm' => $n->criado_em, 'company' => ['razaoSocial' => $n->razao_social ?: 'Organização'], 'donation' => ['id' => $n->doacao_id, 'titulo' => $n->titulo, 'situacao' => $n->situacao, 'category' => ['nome' => $n->categoria_nome ?: 'Outros']]]));
    }
}
