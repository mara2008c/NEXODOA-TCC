<?php

namespace App\Http\Controllers\Api;

use App\Models\Doacao;
use App\Models\Organizacao;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class SolicitacoesMensagensControlador extends Controller
{
    public function criar(Request $request, string $doacaoId): JsonResponse
    {
        $dados = $request->validate([
            'quantidadeSolicitada' => 'required|integer|min:1',
            'mensagem' => 'nullable|string|max:1000',
        ]);
        $usuario = $request->user();
        if ($usuario->perfil !== 'ORGANIZACAO_RECEPTORA') {
            return response()->json(['mensagem' => 'Somente organizações receptoras podem solicitar.'], 403);
        }
        $organizacao = Organizacao::where('usuario_id', $usuario->id)->first();
        $doacao = Doacao::find($doacaoId);
        if (! $organizacao || ! $doacao) return response()->json(['mensagem' => 'Organização ou doação não encontrada.'], 404);
        if (! in_array($doacao->situacao, ['DISPONIVEL', 'EM_NEGOCIACAO'], true) || $doacao->organizacao_id === $organizacao->id) {
            return response()->json(['mensagem' => 'Esta doação não pode receber solicitações.'], 422);
        }
        $disponivel = $this->quantidadeDisponivel($doacao->quantidade);
        if ($disponivel === null) return response()->json(['mensagem' => 'Esta doação não possui quantidade numérica disponível.'], 400);
        if ($dados['quantidadeSolicitada'] > $disponivel - $this->quantidadeAprovada($doacaoId)) {
            return response()->json(['mensagem' => 'Quantidade solicitada excede a disponibilidade.'], 409);
        }

        $existente = DB::table('solicitacoes')->where('doacao_id', $doacaoId)->where('solicitante_org_id', $organizacao->id)
            ->whereIn('situacao', ['PENDENTE', 'APROVADA', 'RECEBIDA'])->exists();
        if ($existente) return response()->json(['mensagem' => 'Já existe uma solicitação ativa.'], 409);

        $id = (string) Str::uuid();
        DB::transaction(function () use ($dados, $doacao, $id, $organizacao, $usuario): void {
            DB::table('solicitacoes')->insert([
                'id' => $id, 'doacao_id' => $doacao->id, 'solicitante_org_id' => $organizacao->id,
                'quantidade' => (string) $dados['quantidadeSolicitada'], 'mensagem' => $dados['mensagem'] ?? '',
                'situacao' => 'PENDENTE', 'criada_em' => now(), 'quantidade_solicitada' => $dados['quantidadeSolicitada'],
                'atualizada_em' => now(), 'confirmada_recebimento_em' => null,
            ]);
            $this->registrarHistorico($doacao->id, $usuario->id, 'SOLICITACAO_CRIADA', 'Solicitação de ' . $dados['quantidadeSolicitada']);
            $this->criarNotificacaoInterna(
                $doacao->organizacao_id,
                $doacao->id,
                'Nova solicitação',
                $organizacao->razao_social . ' solicitou ' . $dados['quantidadeSolicitada'] . ' unidade(s).',
            );
        });
        return response()->json($this->mapearSolicitacao($id), 201);
    }

    public function listar(Request $request): JsonResponse
    {
        $organizacao = Organizacao::where('usuario_id', $request->user()->id)->first();
        if (! $organizacao) return response()->json([]);
        $linhas = DB::table('solicitacoes')->join('doacoes', 'doacoes.id', '=', 'solicitacoes.doacao_id')
            ->where(function ($q) use ($organizacao) {
                $q->where('solicitacoes.solicitante_org_id', $organizacao->id)
                    ->orWhere('doacoes.organizacao_id', $organizacao->id);
            })->orderByDesc('solicitacoes.criada_em')->pluck('solicitacoes.id');
        return response()->json($linhas->map(fn ($id) => $this->mapearSolicitacao($id))->filter()->values());
    }

    public function situacao(Request $request, string $id): JsonResponse
    {
        $dados = $request->validate(['situacao' => 'required|in:PENDENTE,APROVADA,RECUSADA,CANCELADA,RECEBIDA,CONCLUIDA']);
        return DB::transaction(function () use ($dados, $id, $request): JsonResponse {
            $solicitacao = DB::table('solicitacoes')->where('id', $id)->lockForUpdate()->first();
            if (! $solicitacao) return response()->json(['mensagem' => 'Solicitação não encontrada.'], 404);

            $doacao = Doacao::whereKey($solicitacao->doacao_id)->lockForUpdate()->first();
            if (! $doacao) return response()->json(['mensagem' => 'Doação não encontrada.'], 404);
            $minhaOrg = Organizacao::where('usuario_id', $request->user()->id)->first();
            $souDoadora = $minhaOrg && $doacao->organizacao_id === $minhaOrg->id;
            $souSolicitante = $minhaOrg && $solicitacao->solicitante_org_id === $minhaOrg->id;
            $admin = $request->user()->perfil === 'ADMIN';
            if (! $admin && ! $souDoadora && ! $souSolicitante) return response()->json(['mensagem' => 'Permissão negada.'], 403);

            $nova = $dados['situacao'];
            if (in_array($nova, ['APROVADA', 'RECUSADA', 'CONCLUIDA'], true) && ! $souDoadora && ! $admin) {
                return response()->json(['mensagem' => 'Somente a empresa doadora pode realizar esta ação.'], 403);
            }
            if ($nova === 'APROVADA') {
                if ($solicitacao->situacao !== 'PENDENTE') {
                    return response()->json(['mensagem' => 'Somente solicitações pendentes podem ser aprovadas.'], 400);
                }
                $disponivel = $this->quantidadeDisponivel($doacao->quantidade);
                if ($disponivel === null) return response()->json(['mensagem' => 'Quantidade da doação não é numérica.'], 400);
                if ($this->quantidadeAprovada($doacao->id) + (int) $solicitacao->quantidade_solicitada > $disponivel) {
                    return response()->json(['mensagem' => 'A quantidade aprovada excederia a disponibilidade.'], 409);
                }
            } elseif ($nova === 'RECEBIDA') {
                if (! $souSolicitante) return response()->json(['mensagem' => 'Somente a organização receptora confirma o recebimento.'], 403);
                if ($solicitacao->situacao !== 'APROVADA') {
                    return response()->json(['mensagem' => 'Somente solicitações aprovadas podem ser recebidas.'], 400);
                }
            } elseif ($nova === 'CONCLUIDA' && $solicitacao->situacao !== 'RECEBIDA') {
                return response()->json(['mensagem' => 'A organização receptora deve confirmar o recebimento primeiro.'], 400);
            }

            DB::table('solicitacoes')->where('id', $id)->update([
                'situacao' => $nova, 'atualizada_em' => now(),
                'confirmada_recebimento_em' => $nova === 'RECEBIDA' ? now() : $solicitacao->confirmada_recebimento_em,
            ]);
            $this->registrarHistorico($doacao->id, $request->user()->id, 'SOLICITACAO_' . $nova, 'Solicitação alterada para ' . $nova);
            $organizacaoDestino = $souSolicitante ? $doacao->organizacao_id : $solicitacao->solicitante_org_id;
            $this->criarNotificacaoInterna($organizacaoDestino, $doacao->id, 'Atualização da solicitação', 'A solicitação foi atualizada para ' . $nova . '.');

            if ($nova === 'APROVADA') {
                $doacao->update(['situacao' => 'EM_NEGOCIACAO']);
            } elseif ($nova === 'CONCLUIDA') {
                $pendentes = DB::table('solicitacoes')->where('doacao_id', $doacao->id)
                    ->whereNotIn('situacao', ['CONCLUIDA', 'RECUSADA', 'CANCELADA'])->count();
                if ($pendentes === 0) $doacao->update(['situacao' => 'CONCLUIDA']);
            }

            return response()->json($this->mapearSolicitacao($id));
        });
    }

    public function mensagens(Request $request, string $id): JsonResponse
    {
        $solicitacao = DB::table('solicitacoes')->where('id', $id)->first();
        if (! $solicitacao) return response()->json(['mensagem' => 'Solicitação não encontrada.'], 404);
        if (! $this->participacao($request, $solicitacao)) return response()->json(['mensagem' => 'Permissão negada.'], 403);
        $mensagens = DB::table('mensagens_solicitacao')->join('usuarios', 'usuarios.id', '=', 'mensagens_solicitacao.autor_usuario_id')
            ->where('solicitacao_id', $id)->orderBy('mensagens_solicitacao.criada_em')->get([
                'mensagens_solicitacao.id', 'mensagem', 'mensagens_solicitacao.criada_em', 'usuarios.nome as autor',
            ]);
        return response()->json($mensagens);
    }

    public function enviarMensagem(Request $request, string $id): JsonResponse
    {
        $dados = $request->validate(['mensagem' => 'required|string|max:1000']);
        $solicitacao = DB::table('solicitacoes')->where('id', $id)->first();
        if (! $solicitacao) return response()->json(['mensagem' => 'Solicitação não encontrada.'], 404);
        if (! $this->participacao($request, $solicitacao)) return response()->json(['mensagem' => 'Permissão negada.'], 403);
        $mensagemId = (string) Str::uuid();
        DB::table('mensagens_solicitacao')->insert([
            'id' => $mensagemId, 'solicitacao_id' => $id, 'autor_usuario_id' => $request->user()->id,
            'mensagem' => $dados['mensagem'], 'criada_em' => now(),
        ]);
        return response()->json(['id' => $mensagemId, 'mensagem' => $dados['mensagem'], 'criadaEm' => now(), 'autor' => $request->user()->nome], 201);
    }

    private function participacao(Request $request, object $solicitacao): bool
    {
        if ($request->user()->perfil === 'ADMIN') return true;
        $organizacao = Organizacao::where('usuario_id', $request->user()->id)->first();
        if (! $organizacao) return false;
        $doacao = Doacao::find($solicitacao->doacao_id);
        return $solicitacao->solicitante_org_id === $organizacao->id || ($doacao && $doacao->organizacao_id === $organizacao->id);
    }

    private function mapearSolicitacao(string $id): ?array
    {
        $linha = DB::table('solicitacoes')->join('doacoes', 'doacoes.id', '=', 'solicitacoes.doacao_id')
            ->join('organizacoes as solicitante', 'solicitante.id', '=', 'solicitacoes.solicitante_org_id')
            ->join('organizacoes as doadora', 'doadora.id', '=', 'doacoes.organizacao_id')
            ->where('solicitacoes.id', $id)->first([
                'solicitacoes.*', 'doacoes.titulo as doacaoTitulo', 'solicitante.razao_social as solicitante', 'doadora.razao_social as doadora',
            ]);
        if (! $linha) return null;
        return [
            'id' => $linha->id, 'doacaoId' => $linha->doacao_id, 'solicitanteOrganizacaoId' => $linha->solicitante_org_id,
            'solicitante' => $linha->solicitante, 'doadora' => $linha->doadora, 'doacaoTitulo' => $linha->doacaoTitulo,
            'quantidade' => $linha->quantidade_solicitada, 'quantidadeSolicitada' => $linha->quantidade_solicitada,
            'mensagem' => $linha->mensagem, 'situacao' => $linha->situacao, 'criadaEm' => $linha->criada_em,
            'atualizadaEm' => $linha->atualizada_em, 'confirmadaRecebimentoEm' => $linha->confirmada_recebimento_em,
        ];
    }

    private function quantidadeDisponivel(string $quantidade): ?int
    {
        return preg_match('/\d+/', $quantidade, $correspondencia) ? (int) $correspondencia[0] : null;
    }

    private function quantidadeAprovada(string $doacaoId): int
    {
        return (int) DB::table('solicitacoes')->where('doacao_id', $doacaoId)
            ->whereIn('situacao', ['APROVADA', 'RECEBIDA', 'CONCLUIDA'])
            ->sum('quantidade_solicitada');
    }

    private function registrarHistorico(string $doacaoId, string $usuarioId, string $acao, string $detalhes): void
    {
        DB::table('historico_doacoes')->insert([
            'id' => (string) Str::uuid(), 'doacao_id' => $doacaoId, 'usuario_id' => $usuarioId,
            'acao' => $acao, 'detalhes' => $detalhes, 'criado_em' => now(),
        ]);
    }

    private function criarNotificacaoInterna(string $organizacaoId, string $doacaoId, string $titulo, string $mensagem): void
    {
        DB::table('notificacoes_internas')->insert([
            'id' => (string) Str::uuid(), 'organizacao_id' => $organizacaoId, 'doacao_id' => $doacaoId,
            'titulo' => $titulo, 'mensagem' => $mensagem, 'lida' => false, 'criada_em' => now(),
        ]);
    }
}
