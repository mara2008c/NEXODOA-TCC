<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use JsonException;

class PreferenciasUsuarioControlador extends Controller
{
    private const CATEGORIAS_NOTIFICACAO = [
        'novasMensagens', 'atualizacoesPublicacoes', 'comentariosInteracoes', 'doacoesRecebidas',
        'atualizacoesCampanhas', 'avisosPlataforma', 'segurancaConta', 'novidades',
    ];

    private const CANAIS = ['email', 'plataforma'];

    public function mostrar(Request $request): JsonResponse
    {
        $usuario = $request->user();
        $linha = DB::table('preferencias_usuario')->where('usuario_id', $usuario->id)->first();
        try {
            $armazenadas = $linha ? json_decode($linha->configuracoes_json, true, 512, JSON_THROW_ON_ERROR) : [];
        } catch (JsonException) {
            return response()->json([
                'codigo' => 'PREFERENCIAS_INVALIDAS',
                'mensagem' => 'Não foi possível ler as preferências salvas. Nenhuma alteração foi aplicada.',
            ], 500);
        }

        $preferencias = $this->mesclar(is_array($armazenadas) ? $armazenadas : [], $this->padroes());
        $organizacao = DB::table('organizacoes')->where('usuario_id', $usuario->id)->first();
        if ($organizacao) {
            $canais = DB::table('preferencias_notificacao')->where('organizacao_id', $organizacao->id)->first();
            if ($canais) {
                $preferencias['notificacoes']['canais']['email'] = (bool) $canais->email_ativo;
                $preferencias['notificacoes']['canais']['plataforma'] = (bool) $canais->interna_ativa;
            }
        }

        return response()->json([
            'configuracoes' => $preferencias,
            'onboarding' => $preferencias['onboarding'] ?? [
                'concluido' => false,
                'dispensado' => false,
                'exibidoEm' => null,
            ],
            'emailVerificado' => (bool) $usuario->email_verificado,
            'suporteDisponivel' => filled(config('services.support.email')) && $this->smtpConfigurado(),
            'atualizadoEm' => $linha?->atualizado_em,
        ]);
    }

    public function atualizar(Request $request): JsonResponse
    {
        $entrada = $request->input('configuracoes');
        if (! is_array($entrada)) {
            return response()->json(['mensagem' => 'As preferências enviadas são inválidas.'], 400);
        }

        $atuais = $this->mostrar($request);
        if ($atuais->getStatusCode() !== 200) {
            return $atuais;
        }
        $base = $atuais->getData(true)['configuracoes'];
        $preferencias = $this->mesclar($entrada, $base);
        $onboardingEntrada = is_array($entrada['onboarding'] ?? null) ? $entrada['onboarding'] : [];
        $onboardingAtual = is_array($preferencias['onboarding'] ?? null) ? $preferencias['onboarding'] : [];
        if (array_key_exists('concluido', $onboardingEntrada)) $onboardingAtual['concluido'] = (bool) $onboardingEntrada['concluido'];
        if (array_key_exists('dispensado', $onboardingEntrada)) $onboardingAtual['dispensado'] = (bool) $onboardingEntrada['dispensado'];
        if (array_key_exists('exibidoEm', $onboardingEntrada) && is_string($onboardingEntrada['exibidoEm'])) $onboardingAtual['exibidoEm'] = $onboardingEntrada['exibidoEm'];
        $preferencias['onboarding'] = [
            'concluido' => (bool) ($onboardingAtual['concluido'] ?? false),
            'dispensado' => (bool) ($onboardingAtual['dispensado'] ?? false),
            'exibidoEm' => $onboardingAtual['exibidoEm'] ?? null,
        ];
        $canais = $preferencias['notificacoes']['canais'];

        $usuarioId = $request->user()->id;
        $organizacao = DB::table('organizacoes')->where('usuario_id', $usuarioId)->first();
        $atualizadoEm = now();
        DB::transaction(function () use ($usuarioId, $preferencias, $organizacao, $canais, $atualizadoEm): void {
            DB::table('preferencias_usuario')->updateOrInsert(
                ['usuario_id' => $usuarioId],
                [
                    'configuracoes_json' => json_encode($preferencias, JSON_THROW_ON_ERROR),
                    'atualizado_em' => $atualizadoEm,
                ],
            );

            if ($organizacao) {
                DB::table('preferencias_notificacao')->updateOrInsert(
                    ['organizacao_id' => $organizacao->id],
                    [
                        'ativo' => $canais['email'] || $canais['plataforma'],
                        'email_ativo' => $canais['email'],
                        'interna_ativa' => $canais['plataforma'],
                    ],
                );
            }
        });

        return response()->json([
            'configuracoes' => $preferencias,
            'atualizadoEm' => $atualizadoEm->toIso8601String(),
        ]);
    }

    private function padroes(): array
    {
        $canais = ['email' => false, 'plataforma' => true];
        return [
            'notificacoes' => [
                'canais' => $canais,
                'categorias' => array_fill_keys(self::CATEGORIAS_NOTIFICACAO, $canais),
            ],
            'onboarding' => [
                'concluido' => false,
                'dispensado' => false,
                'exibidoEm' => null,
            ],
            'acessibilidade' => [
                'tamanhoFonte' => 'padrao', 'altoContraste' => false,
                'reduzirAnimacoes' => false, 'legibilidade' => false,
            ],
            'aparencia' => ['tema' => 'escuro'],
            'privacidade' => ['compartilharTelefone' => true],
            'gerais' => ['lembrarCategoria' => true, 'categoriaInicial' => 'conta'],
        ];
    }

    private function mesclar(array $entrada, array $base): array
    {
        $notificacoes = is_array($entrada['notificacoes'] ?? null) ? $entrada['notificacoes'] : [];
        $canaisEntrada = is_array($notificacoes['canais'] ?? null) ? $notificacoes['canais'] : [];
        foreach (self::CANAIS as $canal) {
            if (is_bool($canaisEntrada[$canal] ?? null)) {
                $base['notificacoes']['canais'][$canal] = $canaisEntrada[$canal];
            }
        }

        $onboardingEntrada = is_array($entrada['onboarding'] ?? null) ? $entrada['onboarding'] : [];
        if (array_key_exists('concluido', $onboardingEntrada)) $base['onboarding']['concluido'] = (bool) $onboardingEntrada['concluido'];
        if (array_key_exists('dispensado', $onboardingEntrada)) $base['onboarding']['dispensado'] = (bool) $onboardingEntrada['dispensado'];
        if (array_key_exists('exibidoEm', $onboardingEntrada) && is_string($onboardingEntrada['exibidoEm'])) $base['onboarding']['exibidoEm'] = $onboardingEntrada['exibidoEm'];

        $categoriasEntrada = is_array($notificacoes['categorias'] ?? null) ? $notificacoes['categorias'] : [];
        foreach (self::CATEGORIAS_NOTIFICACAO as $categoria) {
            $canaisCategoria = is_array($categoriasEntrada[$categoria] ?? null) ? $categoriasEntrada[$categoria] : [];
            foreach (self::CANAIS as $canal) {
                if (is_bool($canaisCategoria[$canal] ?? null)) {
                    $base['notificacoes']['categorias'][$categoria][$canal] = $canaisCategoria[$canal];
                }
            }
        }

        $acessibilidade = is_array($entrada['acessibilidade'] ?? null) ? $entrada['acessibilidade'] : [];
        if (in_array($acessibilidade['tamanhoFonte'] ?? null, ['menor', 'padrao', 'maior'], true)) {
            $base['acessibilidade']['tamanhoFonte'] = $acessibilidade['tamanhoFonte'];
        }
        foreach (['altoContraste', 'reduzirAnimacoes', 'legibilidade'] as $campo) {
            if (is_bool($acessibilidade[$campo] ?? null)) {
                $base['acessibilidade'][$campo] = $acessibilidade[$campo];
            }
        }

        $aparencia = is_array($entrada['aparencia'] ?? null) ? $entrada['aparencia'] : [];
        if (in_array($aparencia['tema'] ?? null, ['escuro', 'claro', 'sistema'], true)) {
            $base['aparencia']['tema'] = $aparencia['tema'];
        }
        $privacidade = is_array($entrada['privacidade'] ?? null) ? $entrada['privacidade'] : [];
        if (is_bool($privacidade['compartilharTelefone'] ?? null)) {
            $base['privacidade']['compartilharTelefone'] = $privacidade['compartilharTelefone'];
        }

        $gerais = is_array($entrada['gerais'] ?? null) ? $entrada['gerais'] : [];
        if (is_bool($gerais['lembrarCategoria'] ?? null)) {
            $base['gerais']['lembrarCategoria'] = $gerais['lembrarCategoria'];
        }
        if (in_array($gerais['categoriaInicial'] ?? null, ['conta', 'notificacoes', 'privacidade', 'acessibilidade', 'aparencia', 'ajuda', 'gerais'], true)) {
            $base['gerais']['categoriaInicial'] = $gerais['categoriaInicial'];
        }

        return $base;
    }

    private function smtpConfigurado(): bool
    {
        $smtp = config('mail.mailers.smtp');
        return config('mail.default') === 'smtp'
            && filled($smtp['host'] ?? null)
            && filled($smtp['username'] ?? null)
            && filled($smtp['password'] ?? null)
            && filled(config('mail.from.address'));
    }
}