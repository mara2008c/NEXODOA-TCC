<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NotificacoesInternasTest extends TestCase
{
    use RefreshDatabase;

    public function test_notificacoes_sao_visiveis_e_alteraveis_somente_pela_propria_organizacao(): void
    {
        [$usuarioA, $organizacaoA] = $this->usuarioComOrganizacao('a@exemplo.invalid');
        [$usuarioB] = $this->usuarioComOrganizacao('b@exemplo.invalid', 'EMPRESA_DOADORA');
        $notificacaoId = $this->notificacao($organizacaoA->id, 'Aviso individual');
        $this->notificacao($organizacaoA->id, 'Aviso geral');

        Sanctum::actingAs($usuarioA);
        $this->getJson('/api/notificacoes/internas')
            ->assertOk()->assertJsonCount(2)->assertJsonPath('0.lida', false);
        $this->patchJson("/api/notificacoes/internas/{$notificacaoId}/lida", [])
            ->assertOk()->assertJson(['id' => $notificacaoId, 'lida' => true]);
        $this->patchJson("/api/notificacoes/internas/{$notificacaoId}/lida", [])
            ->assertOk()->assertJson(['id' => $notificacaoId, 'lida' => true]);
        $this->patchJson('/api/notificacoes/internas/lidas', [])->assertOk()->assertJson(['lidas' => true]);
        $this->assertDatabaseHas('notificacoes_internas', ['organizacao_id' => $organizacaoA->id, 'lida' => 1]);

        Sanctum::actingAs($usuarioB);
        $this->getJson('/api/notificacoes/internas')->assertOk()->assertExactJson([]);
        $this->patchJson("/api/notificacoes/internas/{$notificacaoId}/lida", [])->assertNotFound();
        $this->assertDatabaseHas('notificacoes_internas', ['id' => $notificacaoId, 'organizacao_id' => $organizacaoA->id]);
    }

    public function test_admin_recebe_lista_vazia_e_perfis_nao_autorizados_sao_bloqueados(): void
    {
        Sanctum::actingAs($this->usuario('admin@exemplo.invalid', 'ADMIN'));
        $this->getJson('/api/notificacoes/internas')->assertOk()->assertExactJson([]);

        Sanctum::actingAs($this->usuario('pessoa@exemplo.invalid', 'PESSOA'));
        $this->getJson('/api/notificacoes/internas')->assertForbidden();
        $this->patchJson('/api/notificacoes/internas/lidas', [])->assertForbidden();
    }

    private function usuarioComOrganizacao(string $email, string $perfil = 'ORGANIZACAO_RECEPTORA'): array
    {
        $usuario = $this->usuario($email, $perfil);
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $usuario->id,
            'tipo' => $perfil === 'EMPRESA_DOADORA' ? 'EMPRESA' : 'ONG',
            'razao_social' => 'Organização teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);

        return [$usuario, $organizacao];
    }

    private function usuario(string $email, string $perfil): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => $perfil, 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }

    private function notificacao(string $organizacaoId, string $titulo): string
    {
        $id = (string) Str::uuid();
        DB::table('notificacoes_internas')->insert([
            'id' => $id, 'organizacao_id' => $organizacaoId, 'doacao_id' => null,
            'titulo' => $titulo, 'mensagem' => 'Mensagem teste', 'lida' => false, 'criada_em' => now(),
        ]);

        return $id;
    }
}