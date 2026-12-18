<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\File\UploadedFile;

class DenunciasControlador extends Controller
{
    private const CATEGORIAS_VIOLACAO = [
        'VIOLENCIA_SEXUAL', 'ASSEDIO_SEXUAL', 'IMPORTUNACAO_SEXUAL', 'PERSEGUICAO_STALKING',
        'AMEACAS_INTIMIDACAO', 'VIOLENCIA_FISICA', 'DISCURSO_DE_ODIO_DISCRIMINACAO',
        'EXPLORACAO_ABUSO_MENORES', 'EXTORSAO_CHANTAGEM', 'DIVULGACAO_INTIMA_NAO_CONSENTIDA',
        'FRAUDE_GOLPES', 'ASSEDIO_PERSISTENTE', 'OUTRAS_VIOLACOES_GRAVES',
    ];

    public function registrar(Request $request): JsonResponse
    {
        $motivo = $request->input('motivo');
        $doacaoId = $request->input('doacaoId');
        $descricao = $request->input('descricao');
        if (! is_string($motivo) || trim($motivo) === '' || mb_strlen(trim($motivo)) > 120) {
            return response()->json(['mensagem' => 'Informe o motivo da denúncia.'], 400);
        }
        if (! is_string($doacaoId) || trim($doacaoId) === '' || mb_strlen($doacaoId) > 191) {
            return response()->json(['mensagem' => 'Informe uma doação válida.'], 400);
        }
        if ($descricao !== null && ! is_string($descricao)) {
            return response()->json(['mensagem' => 'A descrição da denúncia é inválida.'], 400);
        }

        if (! DB::table('doacoes')->where('id', $doacaoId)->exists()) {
            return response()->json(['mensagem' => 'Doação não encontrada.'], 404);
        }

        $id = (string) Str::uuid();
        DB::table('denuncias')->insert([
            'id' => $id,
            'autor_id' => $request->user()->id,
            'doacao_id' => $doacaoId,
            'motivo' => trim($motivo),
            'descricao' => $descricao !== null && trim($descricao) !== '' ? mb_substr(trim($descricao), 0, 1000) : null,
            'situacao' => 'ABERTA',
            'criado_em' => now(),
        ]);

        return response()->json(['id' => $id, 'situacao' => 'ABERTA'], 201);
    }

    public function registrarUsuario(Request $request, string $id): JsonResponse
    {
        $usuario = $request->user();
        $chavesLimite = [
            ['denuncia-usuario-ip:' . $request->ip(), 20],
            ['denuncia-usuario-conta:' . $usuario->id, 5],
        ];
        foreach ($chavesLimite as [$chave, $limite]) {
            if (RateLimiter::tooManyAttempts($chave, $limite)) {
                return response()->json(['mensagem' => 'Muitas tentativas. Aguarde antes de registrar outra denúncia.'], 429);
            }
        }
        foreach ($chavesLimite as [$chave]) {
            RateLimiter::hit($chave, 86400);
        }

        $categoria = strtoupper(trim((string) $request->input('categoria', '')));
        $descricao = trim((string) $request->input('descricao', ''));
        $ocorridoEm = trim((string) $request->input('ocorridoEm', ''));
        if (! in_array($categoria, self::CATEGORIAS_VIOLACAO, true)) {
            return response()->json(['mensagem' => 'Selecione uma categoria de denúncia válida.'], 400);
        }
        if (mb_strlen($descricao) < 20 || mb_strlen($descricao) > 5000) {
            return response()->json(['mensagem' => 'Descreva o ocorrido com pelo menos 20 caracteres.'], 400);
        }
        if ($ocorridoEm !== '' && (! strtotime($ocorridoEm) || strtotime($ocorridoEm) > time())) {
            return response()->json(['mensagem' => 'Informe uma data válida que não seja futura.'], 400);
        }

        $doacao = DB::table('doacoes')
            ->join('organizacoes', 'organizacoes.id', '=', 'doacoes.organizacao_id')
            ->where('doacoes.id', $id)
            ->first(['doacoes.id', 'organizacoes.usuario_id']);
        if (! $doacao) {
            return response()->json(['mensagem' => 'A publicação relacionada não foi encontrada.'], 404);
        }
        if ($doacao->usuario_id === $usuario->id) {
            return response()->json(['mensagem' => 'Não é possível denunciar a própria conta.'], 400);
        }
        $duplicada = DB::table('denuncias_usuarios')
            ->where('denunciante_id', $usuario->id)
            ->where('denunciado_id', $doacao->usuario_id)
            ->where('criada_em', '>=', now()->subDay())
            ->whereNotIn('situacao', ['IMPROCEDENTE', 'ARQUIVADA'])
            ->exists();
        if ($duplicada) {
            return response()->json(['mensagem' => 'Você já registrou uma denúncia recente sobre esta conta.'], 409);
        }

        $arquivos = $request->file('evidencias', []);
        if (! is_array($arquivos) || count($arquivos) > 5) {
            return response()->json([
                'codigo' => 'EVIDENCIA_INVALIDA',
                'mensagem' => 'Anexe até 5 arquivos JPEG, PNG, WebP, PDF ou TXT, com no máximo 8 MB cada.',
            ], 400);
        }
        $evidencias = [];
        foreach ($arquivos as $arquivo) {
            $mime = $arquivo->getMimeType();
            if ($arquivo->getSize() > 8 * 1024 * 1024
                || $mime !== $arquivo->getClientMimeType()
                || ! $this->evidenciaValida($arquivo, $mime)) {
                return response()->json([
                    'codigo' => 'EVIDENCIA_INVALIDA',
                    'mensagem' => 'Um ou mais arquivos não correspondem ao formato permitido.',
                ], 400);
            }
            $extensoes = [
                'image/jpeg' => '.jpg', 'image/png' => '.png', 'image/webp' => '.webp',
                'application/pdf' => '.pdf', 'text/plain' => '.txt',
            ];
            $evidencias[] = [
                'arquivo' => $arquivo,
                'mime' => $mime,
                'nomeArquivo' => (string) Str::uuid() . $extensoes[$mime],
                'nomeOriginal' => $this->nomeOriginal($arquivo->getClientOriginalName()),
                'sha256' => hash_file('sha256', $arquivo->getRealPath()),
            ];
        }

        $diretorio = config('filesystems.moderation_evidence');
        if (! is_dir($diretorio) && ! mkdir($diretorio, 0700, true) && ! is_dir($diretorio)) {
            return response()->json(['mensagem' => 'Não foi possível armazenar as evidências.'], 500);
        }
        $denunciaId = (string) Str::uuid();
        $gravados = [];
        try {
            foreach ($evidencias as &$evidencia) {
                $evidencia['arquivo']->move($diretorio, $evidencia['nomeArquivo']);
                $evidencia['caminho'] = $diretorio . DIRECTORY_SEPARATOR . $evidencia['nomeArquivo'];
                $gravados[] = $evidencia['caminho'];
            }
            unset($evidencia);

            DB::transaction(function () use ($evidencias, $denunciaId, $doacao, $usuario, $categoria, $descricao, $ocorridoEm): void {
                DB::table('denuncias_usuarios')->insert([
                    'id' => $denunciaId, 'denunciante_id' => $usuario->id, 'denunciado_id' => $doacao->usuario_id,
                    'doacao_id' => $doacao->id, 'categoria' => $categoria, 'descricao' => $descricao,
                    'ocorrido_em' => $ocorridoEm ?: null, 'referencia_tipo' => 'DOACAO',
                    'referencia_id' => $doacao->id, 'situacao' => 'ABERTA',
                    'criada_em' => now(), 'atualizada_em' => now(),
                ]);
                foreach ($evidencias as $evidencia) {
                    DB::table('denuncias_evidencias')->insert([
                        'id' => (string) Str::uuid(), 'denuncia_id' => $denunciaId,
                        'arquivo_nome' => $evidencia['nomeArquivo'], 'nome_original' => $evidencia['nomeOriginal'],
                        'tipo_mime' => $evidencia['mime'], 'tamanho_bytes' => $evidencia['arquivo']->getSize(),
                        'sha256' => $evidencia['sha256'], 'enviada_por' => $usuario->id, 'criada_em' => now(),
                    ]);
                }
                DB::table('moderacao_auditoria')->insert([
                    'id' => (string) Str::uuid(), 'ator_id' => $usuario->id, 'alvo_id' => $doacao->usuario_id,
                    'denuncia_id' => $denunciaId, 'acao' => 'DENUNCIA_USUARIO_CRIADA',
                    'detalhes' => "Categoria {$categoria}; anexos " . count($evidencias) . '.', 'criado_em' => now(),
                ]);
            });
        } catch (\Throwable $erro) {
            foreach ($gravados as $caminho) {
                if (is_file($caminho)) {
                    unlink($caminho);
                }
            }
            report($erro);
            return response()->json(['mensagem' => 'Não foi possível registrar a denúncia. Tente novamente.'], 500);
        }

        return response()->json(['id' => $denunciaId, 'situacao' => 'ABERTA'], 201);
    }

    public function listarAdministracao(Request $request): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) {
            return $negado;
        }

        $linhas = DB::table('denuncias as d')
            ->join('usuarios as u', 'u.id', '=', 'd.autor_id')
            ->join('doacoes as do', 'do.id', '=', 'd.doacao_id')
            ->join('organizacoes as o', 'o.id', '=', 'do.organizacao_id')
            ->orderByDesc('d.criado_em')
            ->get([
                'd.id', 'd.motivo', 'd.descricao', 'd.situacao', 'd.criado_em',
                'u.nome as autor_nome', 'u.email as autor_email',
                'do.id as doacao_id', 'do.titulo as doacao_titulo', 'o.razao_social as doador_nome',
            ]);

        return response()->json($linhas->map(fn ($denuncia) => [
            'id' => $denuncia->id,
            'motivo' => $denuncia->motivo,
            'descricao' => $denuncia->descricao,
            'situacao' => $denuncia->situacao,
            'criadoEm' => $denuncia->criado_em,
            'autor' => ['nome' => $denuncia->autor_nome, 'email' => $denuncia->autor_email],
            'donation' => [
                'id' => $denuncia->doacao_id,
                'titulo' => $denuncia->doacao_titulo,
                'doador' => ['email' => $denuncia->doador_nome],
            ],
        ]));
    }

    public function atualizarSituacao(Request $request, string $id): JsonResponse
    {
        if ($negado = $this->negarSeNaoAdmin($request)) {
            return $negado;
        }

        $denuncia = DB::table('denuncias')->where('id', $id)->first();
        if (! $denuncia) {
            return response()->json(['mensagem' => 'Denúncia não encontrada.'], 404);
        }
        $situacao = strtoupper((string) $request->input('situacao', ''));
        if (! in_array($situacao, ['ABERTA', 'EM_ANALISE', 'RESOLVIDA', 'REJEITADA'], true)) {
            return response()->json(['mensagem' => 'Situação inválida.'], 400);
        }

        DB::transaction(function () use ($request, $id, $situacao): void {
            DB::table('denuncias')->where('id', $id)->update(['situacao' => $situacao]);
            DB::table('logs_administrativos')->insert([
                'id' => (string) Str::uuid(),
                'administrador_id' => $request->user()->id,
                'acao' => 'DENUNCIA_ATUALIZADA',
                'detalhes' => "Denúncia {$id} atualizada para {$situacao}",
                'criado_em' => now(),
            ]);
        });

        return response()->json(['id' => $id, 'situacao' => $situacao]);
    }

    private function negarSeNaoAdmin(Request $request): ?JsonResponse
    {
        return $request->user()?->perfil === 'ADMIN'
            ? null
            : response()->json(['mensagem' => 'Acesso administrativo negado.'], 403);
    }

    private function evidenciaValida(UploadedFile $arquivo, string $mime): bool
    {
        $permitidos = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'];
        if (! in_array($mime, $permitidos, true)) {
            return false;
        }
        $conteudo = file_get_contents($arquivo->getRealPath());
        return match ($mime) {
            'image/jpeg' => strlen($conteudo) >= 3 && substr($conteudo, 0, 3) === "\xFF\xD8\xFF",
            'image/png' => strlen($conteudo) >= 8 && substr($conteudo, 0, 8) === "\x89PNG\r\n\x1A\n",
            'image/webp' => strlen($conteudo) >= 12 && substr($conteudo, 0, 4) === 'RIFF' && substr($conteudo, 8, 4) === 'WEBP',
            'application/pdf' => str_starts_with($conteudo, '%PDF-'),
            'text/plain' => ! str_contains($conteudo, "\0"),
            default => false,
        };
    }

    private function nomeOriginal(string $nome): string
    {
        $nome = basename($nome);
        $nome = preg_replace('/[\x00-\x1F\x7F]/u', '', $nome) ?: 'evidencia';
        return mb_substr($nome, 0, 160) ?: 'evidencia';
    }
}