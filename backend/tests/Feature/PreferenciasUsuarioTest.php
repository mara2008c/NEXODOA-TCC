<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PreferenciasUsuarioTest extends TestCase
{
    use RefreshDatabase;

    public function test_preferencias_padrao_sao_lidas_e_as_alteracoes_sao_persistidas(): void
    {
        [$usuario, $organizacao] = $this->usuarioComOrganizacao();
        Sanctum::actingAs($usuario);

        $this->getJson('/api/usuarios/me/preferencias')
            ->assertOk()->assertJsonPath('configuracoes.aparencia.tema', 'escuro')
            ->assertJsonPath('configuracoes.notificacoes.categorias.atualizacoesCampanhas.email', false)
            ->assertJsonPath('onboarding.concluido', false);

        $this->putJson('/api/usuarios/me/preferencias', ['configuracoes' => [
            'aparencia' => ['tema' => 'claro'],
            'acessibilidade' => ['altoContraste' => true],
            'notificacoes' => ['canais' => ['email' => false]],
            'gerais' => ['categoriaInicial' => 'privacidade'],
            'campoDesconhecido' => 'ignorado',
        ]])->assertOk()
            ->assertJsonPath('configuracoes.aparencia.tema', 'claro')
            ->assertJsonPath('configuracoes.acessibilidade.altoContraste', true)
            ->assertJsonPath('configuracoes.notificacoes.canais.email', false)
            ->assertJsonPath('configuracoes.notificacoes.canais.plataforma', true)
            ->assertJsonPath('configuracoes.gerais.categoriaInicial', 'privacidade')
            ->assertJsonMissingPath('configuracoes.campoDesconhecido');

        $this->assertDatabaseHas('preferencias_usuario', ['usuario_id' => $usuario->id]);
        $this->assertDatabaseHas('preferencias_notificacao', [
            'organizacao_id' => $organizacao->id, 'email_ativo' => 0, 'interna_ativa' => 1,
        ]);
        $this->getJson('/api/usuarios/me/preferencias')->assertJsonPath('configuracoes.aparencia.tema', 'claro');
    }

    public function test_onboarding_e_autorizacao_sao_persistidos_por_conta(): void
    {
        [$usuario, $organizacao] = $this->usuarioComOrganizacao();
        Sanctum::actingAs($usuario);

        $this->getJson('/api/usuarios/me/preferencias')
            ->assertOk()
            ->assertJsonPath('onboarding.concluido', false);

        $this->putJson('/api/usuarios/me/preferencias', ['configuracoes' => [
            'notificacoes' => ['canais' => ['email' => true, 'plataforma' => true]],
            'onboarding' => [
                'concluido' => true,
                'dispensado' => false,
                'exibidoEm' => '2026-12-18T15:00:00Z',
            ],
        ]])->assertOk()
            ->assertJsonPath('configuracoes.onboarding.concluido', true)
            ->assertJsonPath('configuracoes.notificacoes.canais.email', true);

        $this->getJson('/api/usuarios/me/preferencias')
            ->assertOk()
            ->assertJsonPath('onboarding.concluido', true)
            ->assertJsonPath('onboarding.dispensado', false);

        $this->putJson('/api/usuarios/me/preferencias', ['configuracoes' => [
            'notificacoes' => ['canais' => ['email' => false]],
            'onboarding' => [
                'concluido' => true,
                'dispensado' => true,
                'exibidoEm' => '2026-12-18T15:00:00Z',
            ],
        ]])->assertOk()
            ->assertJsonPath('configuracoes.notificacoes.canais.email', false)
            ->assertJsonPath('configuracoes.onboarding.dispensado', true);

        $this->assertDatabaseHas('preferencias_usuario', ['usuario_id' => $usuario->id]);
        $this->assertDatabaseHas('preferencias_notificacao', ['organizacao_id' => $organizacao->id, 'email_ativo' => 0]);
    }

    private function usuarioComOrganizacao(): array
    {
        $usuario = Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => 'preferencias@exemplo.invalid',
            'senha_hash' => 'hash-teste', 'perfil' => 'ORGANIZACAO_RECEPTORA', 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $usuario->id,
            'tipo' => 'ONG', 'razao_social' => 'ONG teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
        DB::table('preferencias_notificacao')->insert([
            'organizacao_id' => $organizacao->id, 'ativo' => true, 'email_ativo' => true,
            'interna_ativa' => true, 'whatsapp_ativo' => false, 'whatsapp_consentimento' => false,
            'whatsapp_numero' => '',
        ]);

        return [$usuario, $organizacao];
    }
}