<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class GestaoPerfilDoacoesTest extends TestCase
{
    use RefreshDatabase;

    public function test_empresa_consulta_e_atualiza_apenas_propria_organizacao(): void
    {
        $usuarioA = $this->usuario('EMPRESA_DOADORA', 'perfil-a@exemplo.invalid');
        $usuarioB = $this->usuario('EMPRESA_DOADORA', 'perfil-b@exemplo.invalid');
        $orgA = $this->organizacao($usuarioA, 'Empresa A');
        $this->organizacao($usuarioB, 'Empresa B');

        Sanctum::actingAs($usuarioA);
        $this->getJson('/api/empresas/me')->assertOk()->assertJsonPath('id', $orgA->id)->assertJsonPath('razaoSocial', 'Empresa A');
        $this->patchJson('/api/empresas/me', ['razaoSocial' => 'Empresa A atualizada', 'cidade' => 'Recife'])->assertOk()
            ->assertJsonPath('razaoSocial', 'Empresa A atualizada');
        $this->assertDatabaseHas('organizacoes', ['id' => $orgA->id, 'razao_social' => 'Empresa A atualizada', 'cidade' => 'Recife']);
        $this->assertDatabaseHas('organizacoes', ['razao_social' => 'Empresa B']);
    }

    public function test_empresa_nao_edita_situacao_ou_exclui_doacao_da_outra_empresa(): void
    {
        DB::table('categorias')->insert(['id' => 'cat-gestao', 'nome' => 'Gestão', 'descricao' => null, 'ativa' => 1]);
        $usuarioA = $this->usuario('EMPRESA_DOADORA', 'gestao-a@exemplo.invalid');
        $usuarioB = $this->usuario('EMPRESA_DOADORA', 'gestao-b@exemplo.invalid');
        $orgA = $this->organizacao($usuarioA, 'Empresa A');
        $orgB = $this->organizacao($usuarioB, 'Empresa B');
        $doacaoA = $this->doacao($orgA->id, 'Doação A');
        $doacaoB = $this->doacao($orgB->id, 'Doação B');

        Sanctum::actingAs($usuarioA);
        $this->getJson('/api/doacoes/minhas')->assertOk();
        $this->assertCount(1, $this->getJson('/api/doacoes/minhas')->json());
        $this->patchJson("/api/doacoes/{$doacaoB}/situacao", ['situacao' => 'CANCELADA'])->assertStatus(404);
        $this->patchJson("/api/doacoes/{$doacaoB}", ['titulo' => 'Alterada indevidamente'])->assertStatus(404);
        $this->deleteJson("/api/doacoes/{$doacaoB}")->assertStatus(404);
        $this->assertDatabaseHas('doacoes', ['id' => $doacaoB, 'titulo' => 'Doação B', 'situacao' => 'DISPONIVEL']);

        $this->patchJson("/api/doacoes/{$doacaoA}/situacao", ['situacao' => 'CANCELADA'])->assertOk();
        $this->assertDatabaseHas('doacoes', ['id' => $doacaoA, 'situacao' => 'CANCELADA']);
        $this->deleteJson("/api/doacoes/{$doacaoA}")->assertOk();
    }

    private function usuario(string $perfil, string $email): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => $perfil, 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }

    private function organizacao(Usuario $usuario, string $nome): Organizacao
    {
        return Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $usuario->id,
            'tipo' => 'EMPRESA', 'razao_social' => $nome, 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
    }

    private function doacao(string $organizacaoId, string $titulo): string
    {
        $id = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $id, 'organizacao_id' => $organizacaoId, 'categoria_id' => 'cat-gestao',
            'titulo' => $titulo, 'descricao' => 'Descrição teste', 'quantidade' => '1 unidade',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(), 'expira_em' => null, 'enviar_notificacao' => 0,
        ]);
        return $id;
    }
}
