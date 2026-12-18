<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AutorizacaoNotificacoesTest extends TestCase
{
    use RefreshDatabase;

    public function test_perfil_nao_receptor_nao_acessa_interesses_preferencias_e_historico(): void
    {
        $usuario = Usuario::create([
            'id' => (string) Str::uuid(),
            'nome' => 'Doadora autorização',
            'email' => 'doadora-autorizacao@exemplo.invalid',
            'senha_hash' => 'hash-teste',
            'perfil' => 'EMPRESA_DOADORA',
            'telefone' => '',
            'foto' => null,
            'email_verificado' => true,
            'bloqueado' => false,
            'aceitou_termos' => true,
            'criado_em' => now(),
        ]);
        Organizacao::create([
            'id' => (string) Str::uuid(),
            'usuario_id' => $usuario->id,
            'tipo' => 'EMPRESA',
            'razao_social' => 'Doadora autorização',
            'cnpj' => 'teste',
            'responsavel' => $usuario->nome,
            'criado_em' => now(),
        ]);

        Sanctum::actingAs($usuario);

        $this->getJson('/api/empresas/meus-interesses')->assertForbidden();
        $this->putJson('/api/empresas/meus-interesses', ['categoriasIds' => []])->assertForbidden();
        $this->getJson('/api/empresas/preferencias-notificacao')->assertForbidden();
        $this->putJson('/api/empresas/preferencias-notificacao', ['emailAtivo' => true])->assertForbidden();
        $this->getJson('/api/empresas/notificacoes/historico')->assertForbidden();
    }
}
