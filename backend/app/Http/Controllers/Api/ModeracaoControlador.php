<?php

namespace App\Http\Controllers\Api;

use App\Models\Usuario;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class ModeracaoControlador extends Controller
{
    private const TIPOS_PENALIDADE = ['ADVERTENCIA', 'RESTRICAO_TEMPORARIA', 'SUSPENSAO_TEMPORARIA', 'BANIMENTO_DEFINITIVO'];

    private const CATEGORIAS_VIOLACAO = [
        'VIOLENCIA_SEXUAL', 'ASSEDIO_SEXUAL', 'IMPORTUNACAO_SEXUAL', 'PERSEGUICAO_STALKING',
        'AMEACAS_INTIMIDACAO', 'VIOLENCIA_FISICA', 'DISCURSO_DE_ODIO_DISCRIMINACAO',
        'EXPLORACAO_ABUSO_MENORES', 'EXTORSAO_CHANTAGEM', 'DIVULGACAO_INTIMA_NAO_CONSENTIDA',
        'FRAUDE_GOLPES', 'ASSEDIO_PERSISTENTE', 'OUTRAS_VIOLACOES_GRAVES',
    ];

    public function denuncias(Request $request): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;

        $linhas = DB::table('denuncias_usuarios as r')
            ->leftJoin('doacoes as d', 'd.id', '=', 'r.doacao_id')
            ->join('usuarios as alvo', 'alvo.id', '=', 'r.denunciado_id')
            ->leftJoin('usuarios as autor', 'autor.id', '=', 'r.denunciante_id')
            ->orderByDesc('r.criada_em')->limit(300)
            ->get([
                'r.*', 'd.titulo as doacao_titulo', 'alvo.nome as alvo_nome', 'alvo.email as alvo_email',
                'alvo.perfil as alvo_perfil', 'autor.nome as autor_nome', 'autor.email as autor_email',
            ]);

        return response()->json($linhas->map(fn ($linha) => $this->mapearDenuncia($linha)));
    }

    public function denuncia(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        $denuncia = $this->linhaDenuncia($id);
        if (! $denuncia) return response()->json(['mensagem' => 'Denúncia não encontrada.'], 404);

        $evidencias = DB::table('denuncias_evidencias')->where('denuncia_id', $id)->orderBy('criada_em')->get();
        $relacionadas = DB::table('denuncias_usuarios')->where('denunciado_id', $denuncia->denunciado_id)
            ->orderByDesc('criada_em')->limit(50)->get(['id', 'categoria', 'situacao', 'criada_em as criadaEm']);
        $historico = DB::table('moderacao_auditoria as a')->leftJoin('usuarios as u', 'u.id', '=', 'a.ator_id')
            ->where('a.denuncia_id', $id)->orderByDesc('a.criado_em')
            ->get(['a.id', 'a.acao', 'a.detalhes', 'a.criado_em as criadaEm', 'u.nome as administrador']);

        return response()->json(array_merge($this->mapearDenuncia($denuncia, false), [
            'evidencias' => $evidencias->map(fn ($evidencia) => [
                'id' => $evidencia->id,
                'nome' => $evidencia->nome_original,
                'tipo' => $evidencia->tipo_mime,
                'tamanhoBytes' => (int) $evidencia->tamanho_bytes,
                'criadaEm' => $evidencia->criada_em,
                'retencaoAte' => $evidencia->retencao_ate,
                'preservada' => (bool) $evidencia->preservacao_legal,
                'motivoPreservacao' => $evidencia->motivo_preservacao,
                'preservadaPor' => $evidencia->preservada_por,
                'url' => '/api/admin/moderacao/evidencias/' . $evidencia->id,
            ]),
            'relacionadas' => $relacionadas,
            'historico' => $historico->map(fn ($evento) => array_merge((array) $evento, [
                'administrador' => $evento->administrador,
            ])),
        ]));
    }

    public function evidencia(Request $request, string $id): BinaryFileResponse|JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        $evidencia = DB::table('denuncias_evidencias')->where('id', $id)->first();
        if (! $evidencia) return response()->json(['mensagem' => 'Evidência não encontrada.'], 404);
        $diretorio = realpath(config('filesystems.moderation_evidence'));
        $arquivo = realpath(config('filesystems.moderation_evidence') . DIRECTORY_SEPARATOR . basename($evidencia->arquivo_nome));
        if (! $diretorio || ! $arquivo || ! str_starts_with($arquivo, $diretorio . DIRECTORY_SEPARATOR) || ! is_file($arquivo)) {
            return response()->json(['mensagem' => 'O arquivo da evidência não está disponível.'], 404);
        }

        return response()->download($arquivo, $evidencia->nome_original, [
            'Content-Security-Policy' => "default-src 'none'; sandbox",
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function preservarEvidencia(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        if ($limitado = $this->limitarAdmin($request)) return $limitado;
        $preservar = $request->input('preservar');
        $motivo = trim((string) $request->input('motivo', ''));
        if (! is_bool($preservar)) return response()->json(['mensagem' => 'Informe se a evidência deve ser preservada legalmente.'], 400);
        if (mb_strlen($motivo) < 10 || mb_strlen($motivo) > 1000) return response()->json(['mensagem' => 'Informe uma justificativa com pelo menos 10 caracteres.'], 400);
        $evidencia = DB::table('denuncias_evidencias')->where('id', $id)->first();
        if (! $evidencia) return response()->json(['mensagem' => 'Evidência não encontrada.'], 404);
        $retencao = $preservar ? null : now()->addDays(180);

        DB::transaction(function () use ($request, $evidencia, $preservar, $motivo, $retencao): void {
            DB::table('denuncias_evidencias')->where('id', $evidencia->id)->update([
                'preservacao_legal' => $preservar,
                'motivo_preservacao' => $motivo,
                'preservada_por' => $request->user()->id,
                'retencao_ate' => $retencao,
            ]);
            $this->auditar($request->user()->id, null, $evidencia->denuncia_id, null, null,
                $preservar ? 'EVIDENCIA_PRESERVADA' : 'PRESERVACAO_EVIDENCIA_ENCERRADA',
                ($preservar ? 'Preservação legal iniciada. ' : 'Preservação encerrada. ') . $motivo);
        });

        return response()->json([
            'id' => $id,
            'preservada' => $preservar,
            'motivoPreservacao' => $motivo,
            'retencaoAte' => $retencao?->toIso8601String(),
        ]);
    }

    public function atualizarDenuncia(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        if ($limitado = $this->limitarAdmin($request)) return $limitado;
        $denuncia = DB::table('denuncias_usuarios')->where('id', $id)->first();
        if (! $denuncia) return response()->json(['mensagem' => 'Denúncia não encontrada.'], 404);
        $situacao = strtoupper(trim((string) $request->input('situacao', '')));
        $decisao = trim((string) $request->input('decisao', ''));
        if (! in_array($situacao, ['ABERTA', 'EM_INVESTIGACAO', 'CONFIRMADA', 'IMPROCEDENTE', 'ARQUIVADA'], true)) {
            return response()->json(['mensagem' => 'Situação de investigação inválida.'], 400);
        }
        if (mb_strlen($decisao) > 2000 || (in_array($situacao, ['CONFIRMADA', 'IMPROCEDENTE', 'ARQUIVADA'], true) && mb_strlen($decisao) < 10)) {
            return response()->json(['mensagem' => 'Registre a fundamentação da decisão antes de concluir a denúncia.'], 400);
        }

        DB::transaction(function () use ($request, $denuncia, $situacao, $decisao): void {
            DB::table('denuncias_usuarios')->where('id', $denuncia->id)->update([
                'situacao' => $situacao, 'decisao' => $decisao ?: null,
                'decisao_admin_id' => in_array($situacao, ['CONFIRMADA', 'IMPROCEDENTE', 'ARQUIVADA'], true) ? $request->user()->id : null,
                'atualizada_em' => now(),
            ]);
            $this->renovarRetencaoEvidencias($denuncia->id, $situacao);
            $this->auditar($request->user()->id, $denuncia->denunciado_id, $denuncia->id, null, null,
                'DENUNCIA_ATUALIZADA', "Situação {$situacao}; {$decisao}");
        });

        return response()->json(['id' => $id, 'situacao' => $situacao, 'decisao' => $decisao ?: null]);
    }

    public function penalidades(Request $request): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        $linhas = DB::table('moderacao_penalidades as p')
            ->join('usuarios as u', 'u.id', '=', 'p.usuario_id')
            ->join('usuarios as a', 'a.id', '=', 'p.administrador_id')
            ->leftJoin('denuncias_usuarios as d', 'd.id', '=', 'p.denuncia_id')
            ->orderByDesc('p.criada_em')->limit(300)
            ->get(['p.*', 'u.nome as usuario_nome', 'u.email as usuario_email', 'a.nome as administrador_nome']);

        return response()->json($linhas->map(fn ($p) => [
            'id' => $p->id,
            'usuario' => ['id' => $p->usuario_id, 'nome' => $p->usuario_nome, 'email' => $p->usuario_email],
            'administrador' => $p->administrador_nome,
            'denunciaId' => $p->denuncia_id,
            'tipo' => $p->tipo,
            'categoria' => $p->categoria,
            'motivo' => $p->motivo,
            'observacoes' => $p->observacoes,
            'criadaEm' => $p->criada_em,
            'expiraEm' => $p->expira_em,
            'situacao' => $p->situacao,
            'removidaEm' => $p->removida_em,
            'motivoRemocao' => $p->motivo_remocao,
        ]));
    }

    public function aplicarPenalidade(Request $request): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        if ($limitado = $this->limitarAdmin($request)) return $limitado;
        $usuarioId = trim((string) $request->input('usuarioId', ''));
        $tipo = strtoupper(trim((string) $request->input('tipo', '')));
        $categoria = strtoupper(trim((string) $request->input('categoria', '')));
        $motivo = trim((string) $request->input('motivo', ''));
        $observacoes = trim((string) $request->input('observacoes', ''));
        $denunciaId = trim((string) $request->input('denunciaId', '')) ?: null;
        $duracaoHoras = $request->input('duracaoHoras');
        $usuario = Usuario::where('id', $usuarioId)->whereNull('excluido_em')->first();
        if (! $usuario) return response()->json(['mensagem' => 'Usuário ativo não encontrado.'], 404);
        if ($usuario->perfil === 'ADMIN') return response()->json(['mensagem' => 'Ações de moderação não podem ser aplicadas a contas administrativas.'], 400);
        if (! in_array($tipo, self::TIPOS_PENALIDADE, true)) return response()->json(['mensagem' => 'Selecione uma medida administrativa válida.'], 400);
        if (! in_array($categoria, self::CATEGORIAS_VIOLACAO, true)) return response()->json(['mensagem' => 'Selecione uma categoria de violação válida.'], 400);
        if (mb_strlen($motivo) < 10 || mb_strlen($motivo) > 1000 || mb_strlen($observacoes) > 2000) return response()->json(['mensagem' => 'A fundamentação deve ter pelo menos 10 caracteres.'], 400);
        if (in_array($tipo, ['RESTRICAO_TEMPORARIA', 'SUSPENSAO_TEMPORARIA'], true)
            && (! is_numeric($duracaoHoras) || (int) $duracaoHoras != $duracaoHoras || (int) $duracaoHoras < 1 || (int) $duracaoHoras > 8760)) {
            return response()->json(['mensagem' => 'Informe uma duração entre 1 hora e 365 dias.'], 400);
        }
        if ($denunciaId) {
            $denuncia = DB::table('denuncias_usuarios')->where('id', $denunciaId)->first();
            if (! $denuncia || $denuncia->denunciado_id !== $usuario->id) return response()->json(['mensagem' => 'A denúncia relacionada não corresponde ao usuário selecionado.'], 400);
            if ($denuncia->situacao !== 'CONFIRMADA') return response()->json(['mensagem' => 'Conclua a análise e confirme a violação antes de aplicar esta medida.'], 409);
        }

        $id = (string) Str::uuid();
        $expiraEm = in_array($tipo, ['RESTRICAO_TEMPORARIA', 'SUSPENSAO_TEMPORARIA'], true)
            ? now()->addHours((int) $duracaoHoras)
            : null;
        DB::transaction(function () use ($request, $usuario, $id, $denunciaId, $tipo, $categoria, $motivo, $observacoes, $expiraEm): void {
            DB::table('moderacao_penalidades')->insert([
                'id' => $id, 'usuario_id' => $usuario->id, 'administrador_id' => $request->user()->id,
                'denuncia_id' => $denunciaId, 'tipo' => $tipo, 'categoria' => $categoria, 'motivo' => $motivo,
                'observacoes' => $observacoes ?: null, 'criada_em' => now(), 'expira_em' => $expiraEm,
                'situacao' => 'ATIVA',
            ]);
            $this->auditar($request->user()->id, $usuario->id, $denunciaId, $id, null, 'PENALIDADE_APLICADA',
                "{$tipo}; categoria {$categoria}; motivo {$motivo}; expira " . ($expiraEm?->toIso8601String() ?? 'sem expiração') . '.');
            if (in_array($tipo, ['BANIMENTO_DEFINITIVO', 'SUSPENSAO_TEMPORARIA'], true)) {
                DB::table('usuarios')->where('id', $usuario->id)->update(['bloqueado' => true]);
                DB::table('personal_access_tokens')->where('tokenable_id', $usuario->id)->delete();
                DB::table('sessoes')->where('usuario_id', $usuario->id)->delete();
            }
        });

        return response()->json(['id' => $id, 'tipo' => $tipo, 'situacao' => 'ATIVA', 'expiraEm' => $expiraEm?->toIso8601String()], 201);
    }

    public function removerPenalidade(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        if ($limitado = $this->limitarAdmin($request)) return $limitado;
        $motivo = trim((string) $request->input('motivo', ''));
        if (mb_strlen($motivo) < 10 || mb_strlen($motivo) > 1000) return response()->json(['mensagem' => 'Informe o motivo da remoção da penalidade.'], 400);
        $penalidade = DB::table('moderacao_penalidades')->where('id', $id)->first();
        if (! $penalidade || $penalidade->situacao !== 'ATIVA') return response()->json(['mensagem' => 'Penalidade ativa não encontrada.'], 404);

        DB::transaction(function () use ($request, $penalidade, $motivo): void {
            DB::table('moderacao_penalidades')->where('id', $penalidade->id)->update([
                'situacao' => 'REMOVIDA', 'removida_em' => now(), 'removida_por' => $request->user()->id,
                'motivo_remocao' => $motivo,
            ]);
            $this->sincronizarBloqueio($penalidade->usuario_id);
            $this->renovarRetencaoEvidencias($penalidade->denuncia_id);
            $this->auditar($request->user()->id, $penalidade->usuario_id, $penalidade->denuncia_id,
                $penalidade->id, null, 'PENALIDADE_REMOVIDA', $motivo);
        });

        return response()->json(['id' => $id, 'situacao' => 'REMOVIDA']);
    }

    public function enviarRecurso(Request $request): JsonResponse
    {
        $email = strtolower(trim((string) $request->input('email', '')));
        $senha = $request->input('senha');
        $informacao = trim((string) $request->input('informacao', ''));
        if (! filter_var($email, FILTER_VALIDATE_EMAIL) || ! is_string($senha)) return response()->json(['mensagem' => 'E-mail ou senha inválidos.'], 401);
        if ($limitado = $this->limitarRecurso($email, $request->ip())) return $limitado;
        if (mb_strlen($informacao) < 20 || mb_strlen($informacao) > 4000) return response()->json(['mensagem' => 'Explique os motivos do recurso com pelo menos 20 caracteres.'], 400);
        $usuario = Usuario::where('email', $email)->whereNull('excluido_em')->first();
        if (! $usuario || ! Hash::check($senha, $usuario->senha_hash)) return response()->json(['mensagem' => 'E-mail ou senha inválidos.'], 401);
        $penalidade = DB::table('moderacao_penalidades')->where('usuario_id', $usuario->id)->where('situacao', 'ATIVA')
            ->whereIn('tipo', ['SUSPENSAO_TEMPORARIA', 'BANIMENTO_DEFINITIVO'])
            ->where(fn ($q) => $q->whereNull('expira_em')->orWhere('expira_em', '>', now()))
            ->orderByDesc('criada_em')->first();
        if (! $penalidade) return response()->json(['mensagem' => 'Não há uma suspensão ou banimento ativo para contestar.'], 404);
        if (DB::table('moderacao_recursos')->where('penalidade_id', $penalidade->id)->exists()) return response()->json(['mensagem' => 'Já existe um recurso registrado para esta penalidade.'], 409);

        $id = (string) Str::uuid();
        $token = Str::random(64);
        DB::transaction(function () use ($id, $token, $informacao, $usuario, $penalidade): void {
            DB::table('moderacao_recursos')->insert([
                'id' => $id, 'penalidade_id' => $penalidade->id, 'usuario_id' => $usuario->id,
                'token_hash' => hash('sha256', $token), 'informacao_adicional' => $informacao,
                'situacao' => 'PENDENTE', 'criada_em' => now(), 'expira_em' => now()->addDays(90),
            ]);
            $this->auditar($usuario->id, $usuario->id, null, $penalidade->id, $id,
                'RECURSO_ENVIADO', 'Usuário solicitou revisão da penalidade.');
        });

        return response()->json([
            'id' => $id, 'token' => $token, 'situacao' => 'PENDENTE',
            'mensagem' => 'Recurso enviado para análise independente. Guarde o código para consultar o andamento.',
        ], 201);
    }

    public function consultarRecurso(Request $request, string $id): JsonResponse
    {
        $token = $request->input('token');
        if (! is_string($token)) return response()->json(['mensagem' => 'Código de consulta inválido ou expirado.'], 404);
        $recurso = DB::table('moderacao_recursos')->where('id', $id)
            ->where('token_hash', hash('sha256', $token))->where('expira_em', '>', now())->first();
        if (! $recurso) return response()->json(['mensagem' => 'Código de consulta inválido ou expirado.'], 404);

        return response()->json([
            'id' => $recurso->id, 'situacao' => $recurso->situacao,
            'decisao' => $recurso->decisao, 'decididaEm' => $recurso->decidida_em,
        ]);
    }

    public function recursos(Request $request): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        $linhas = DB::table('moderacao_recursos as r')
            ->join('usuarios as u', 'u.id', '=', 'r.usuario_id')
            ->join('moderacao_penalidades as p', 'p.id', '=', 'r.penalidade_id')
            ->orderByDesc('r.criada_em')->limit(200)
            ->get(['r.*', 'u.nome as usuario_nome', 'u.email as usuario_email', 'p.tipo as penalidade_tipo', 'p.motivo as penalidade_motivo', 'p.administrador_id']);

        return response()->json($linhas->map(fn ($r) => [
            'id' => $r->id,
            'usuario' => ['id' => $r->usuario_id, 'nome' => $r->usuario_nome, 'email' => $r->usuario_email],
            'penalidadeId' => $r->penalidade_id,
            'penalidade' => ['tipo' => $r->penalidade_tipo, 'motivo' => $r->penalidade_motivo],
            'informacao' => $r->informacao_adicional,
            'situacao' => $r->situacao,
            'criadaEm' => $r->criada_em,
            'expiraEm' => $r->expira_em,
            'decisao' => $r->decisao,
            'decididaEm' => $r->decidida_em,
            'podeRevisar' => $r->administrador_id !== $request->user()->id,
        ]));
    }

    public function decidirRecurso(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        if ($limitado = $this->limitarAdmin($request)) return $limitado;
        $decisao = strtoupper(trim((string) $request->input('decisao', '')));
        $motivo = trim((string) $request->input('motivo', ''));
        if (! in_array($decisao, ['MANTER_PENALIDADE', 'REMOVER_PENALIDADE'], true)) return response()->json(['mensagem' => 'Selecione uma decisão válida para o recurso.'], 400);
        if (mb_strlen($motivo) < 10 || mb_strlen($motivo) > 2000) return response()->json(['mensagem' => 'Registre a fundamentação da decisão.'], 400);
        $recurso = DB::table('moderacao_recursos as r')->join('moderacao_penalidades as p', 'p.id', '=', 'r.penalidade_id')
            ->where('r.id', $id)->first(['r.*', 'p.administrador_id', 'p.usuario_id as alvo_id', 'p.denuncia_id', 'p.situacao as penalidade_situacao']);
        if (! $recurso || $recurso->situacao !== 'PENDENTE') return response()->json(['mensagem' => 'Recurso pendente não encontrado.'], 404);
        if ($recurso->administrador_id === $request->user()->id) return response()->json(['mensagem' => 'A revisão deve ser realizada por um administrador diferente de quem aplicou a penalidade.'], 409);
        if ($recurso->penalidade_situacao !== 'ATIVA') return response()->json(['mensagem' => 'A penalidade já não está ativa; atualize o recurso antes de decidir.'], 409);

        $removida = $decisao === 'REMOVER_PENALIDADE';
        DB::transaction(function () use ($request, $recurso, $decisao, $motivo, $removida): void {
            DB::table('moderacao_recursos')->where('id', $recurso->id)->update([
                'situacao' => $removida ? 'REMOVIDA' : 'MANTIDA', 'decisao' => $motivo,
                'revisor_admin_id' => $request->user()->id, 'decidida_em' => now(),
            ]);
            if ($removida) {
                DB::table('moderacao_penalidades')->where('id', $recurso->penalidade_id)->update([
                    'situacao' => 'REMOVIDA', 'removida_em' => now(), 'removida_por' => $request->user()->id,
                    'motivo_remocao' => 'Recurso deferido: ' . $motivo,
                ]);
                $this->sincronizarBloqueio($recurso->alvo_id);
                $this->renovarRetencaoEvidencias($recurso->denuncia_id);
            }
            $this->auditar($request->user()->id, $recurso->alvo_id, $recurso->denuncia_id,
                $recurso->penalidade_id, $recurso->id, $removida ? 'RECURSO_DEFERIDO' : 'RECURSO_INDEFERIDO', $motivo);
        });

        return response()->json([
            'id' => $recurso->id, 'situacao' => $removida ? 'REMOVIDA' : 'MANTIDA', 'decisao' => $motivo,
        ]);
    }

    public function auditoria(Request $request): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        $linhas = DB::table('moderacao_auditoria as a')
            ->leftJoin('usuarios as ator', 'ator.id', '=', 'a.ator_id')
            ->leftJoin('usuarios as alvo', 'alvo.id', '=', 'a.alvo_id')
            ->orderByDesc('a.criado_em')->limit(500)
            ->get(['a.*', 'ator.nome as ator_nome', 'alvo.nome as alvo_nome']);

        return response()->json($linhas->map(fn ($e) => [
            'id' => $e->id, 'acao' => $e->acao, 'detalhes' => $e->detalhes,
            'criadaEm' => $e->criado_em, 'ator' => $e->ator_nome ?: 'Conta removida',
            'alvo' => $e->alvo_nome, 'denunciaId' => $e->denuncia_id,
            'penalidadeId' => $e->penalidade_id, 'recursoId' => $e->recurso_id,
        ]));
    }

    public function reincidencias(Request $request): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) return $negado;
        $linhas = DB::table('usuarios as u')
            ->whereNull('u.excluido_em')
            ->where(function ($q) {
                $q->whereRaw("(SELECT COUNT(*) FROM denuncias_usuarios r WHERE r.denunciado_id=u.id AND r.situacao='CONFIRMADA') >= 2")
                    ->orWhereRaw('(SELECT COUNT(*) FROM moderacao_penalidades p WHERE p.usuario_id=u.id) >= 2');
            })
            ->orderByDesc(DB::raw('(SELECT COUNT(*) FROM denuncias_usuarios r WHERE r.denunciado_id=u.id AND r.situacao=\'CONFIRMADA\')'))
            ->limit(200)->get(['u.id', 'u.nome', 'u.email']);

        return response()->json($linhas->map(fn ($u) => [
            'id' => $u->id, 'nome' => $u->nome, 'email' => $u->email,
            'denuncias' => DB::table('denuncias_usuarios')->where('denunciado_id', $u->id)->count(),
            'confirmadas' => DB::table('denuncias_usuarios')->where('denunciado_id', $u->id)->where('situacao', 'CONFIRMADA')->count(),
            'penalidades' => DB::table('moderacao_penalidades')->where('usuario_id', $u->id)->count(),
        ]));
    }

    private function mapearDenuncia(object $linha, bool $contagens = true): array
    {
        $contagemDenuncias = $contagens
            ? DB::table('denuncias_usuarios')->where('denunciado_id', $linha->denunciado_id)->count()
            : null;
        return [
            'id' => $linha->id, 'categoria' => $linha->categoria, 'descricao' => $linha->descricao,
            'ocorridoEm' => $linha->ocorrido_em, 'situacao' => $linha->situacao, 'decisao' => $linha->decisao,
            'criadaEm' => $linha->criada_em, 'atualizadaEm' => $linha->atualizada_em,
            'referencia' => $linha->doacao_id ? ['tipo' => 'DOACAO', 'id' => $linha->doacao_id, 'titulo' => $linha->doacao_titulo] : null,
            'denunciado' => ['id' => $linha->denunciado_id, 'nome' => $linha->alvo_nome, 'email' => $linha->alvo_email, 'perfil' => $linha->alvo_perfil],
            'denunciante' => $linha->autor_nome ? ['nome' => $linha->autor_nome, 'email' => $linha->autor_email] : null,
            'denunciasRelacionadas' => $contagemDenuncias,
            'evidencias' => $contagens ? DB::table('denuncias_evidencias')->where('denuncia_id', $linha->id)->count() : [],
        ];
    }

    private function linhaDenuncia(string $id): ?object
    {
        return DB::table('denuncias_usuarios as r')
            ->leftJoin('doacoes as d', 'd.id', '=', 'r.doacao_id')
            ->join('usuarios as alvo', 'alvo.id', '=', 'r.denunciado_id')
            ->leftJoin('usuarios as autor', 'autor.id', '=', 'r.denunciante_id')
            ->where('r.id', $id)
            ->first(['r.*', 'd.titulo as doacao_titulo', 'alvo.nome as alvo_nome', 'alvo.email as alvo_email', 'alvo.perfil as alvo_perfil', 'autor.nome as autor_nome', 'autor.email as autor_email']);
    }

    private function negarSeNaoAdmin(Request $request): ?JsonResponse
    {
        return $request->user()?->perfil === 'ADMIN' ? null : response()->json(['mensagem' => 'Acesso administrativo negado.'], 403);
    }

    private function limitarAdmin(Request $request): ?JsonResponse
    {
        $chave = 'moderacao:' . $request->user()->id;
        if (RateLimiter::tooManyAttempts($chave, 60)) return response()->json(['mensagem' => 'Muitas tentativas. Aguarde antes de continuar.'], 429);
        RateLimiter::hit($chave, 3600);
        return null;
    }

    private function limitarRecurso(string $email, string $ip): ?JsonResponse
    {
        foreach ([['recurso-ip:' . $ip, 20], ['recurso-email:' . $email, 5]] as [$chave, $limite]) {
            if (RateLimiter::tooManyAttempts($chave, $limite)) return response()->json(['mensagem' => 'Muitas tentativas. Aguarde antes de tentar novamente.'], 429);
        }
        RateLimiter::hit('recurso-ip:' . $ip, 86400);
        RateLimiter::hit('recurso-email:' . $email, 86400);
        return null;
    }

    private function auditar(?string $atorId, ?string $alvoId, ?string $denunciaId, ?string $penalidadeId, ?string $recursoId, string $acao, string $detalhes): void
    {
        DB::table('moderacao_auditoria')->insert([
            'id' => (string) Str::uuid(), 'ator_id' => $atorId, 'alvo_id' => $alvoId,
            'denuncia_id' => $denunciaId, 'penalidade_id' => $penalidadeId, 'recurso_id' => $recursoId,
            'acao' => $acao, 'detalhes' => mb_substr($detalhes, 0, 2000), 'criado_em' => now(),
        ]);
    }

    private function renovarRetencaoEvidencias(?string $denunciaId, ?string $situacao = null): void
    {
        if (! $denunciaId) return;
        $denuncia = DB::table('denuncias_usuarios')->where('id', $denunciaId)->first();
        $situacao ??= $denuncia?->situacao;
        $retencao = in_array($situacao, ['CONFIRMADA', 'IMPROCEDENTE', 'ARQUIVADA'], true) ? now()->addDays(180) : null;
        DB::table('denuncias_evidencias')->where('denuncia_id', $denunciaId)
            ->where('preservacao_legal', false)->update(['retencao_ate' => $retencao]);
    }

    private function sincronizarBloqueio(string $usuarioId): void
    {
        $usuario = Usuario::find($usuarioId);
        if (! $usuario) return;
        DB::table('moderacao_penalidades')->where('usuario_id', $usuarioId)->where('situacao', 'ATIVA')
            ->whereNotNull('expira_em')->where('expira_em', '<=', now())->update(['situacao' => 'EXPIRADA']);
        $bloqueioModeracao = DB::table('moderacao_penalidades')->where('usuario_id', $usuarioId)
            ->where('situacao', 'ATIVA')->whereIn('tipo', ['SUSPENSAO_TEMPORARIA', 'BANIMENTO_DEFINITIVO'])
            ->where(fn ($q) => $q->whereNull('expira_em')->orWhere('expira_em', '>', now()))->exists();
        $organizacao = DB::table('organizacoes')->where('usuario_id', $usuarioId)->first();
        $bloqueado = $bloqueioModeracao || ($organizacao && ! $organizacao->ativa)
            || (! $organizacao && $usuario->perfil !== 'ADMIN' && $usuario->bloqueado);
        DB::table('usuarios')->where('id', $usuarioId)->update(['bloqueado' => (bool) $bloqueado]);
    }
}