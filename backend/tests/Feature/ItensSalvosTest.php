<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ItensSalvosTest extends TestCase
{
    use RefreshDatabase;

    public function test_salvos_sao_isolados_por_usuario_e_operacoes_sao_idempotentes(): void
    {
        [$doador, $doacaoId] = $this->doacao();
        $usuarioA = $this->usuario('a@exemplo.invalid');
        $usuarioB = $this->usuario('b@exemplo.invalid');

        Sanctum::actingAs($usuarioA);
        $this->postJson('/api/salvos', ['doacaoId' => $doacaoId])->assertCreated()->assertJson(['salvo' => true]);
        $this->postJson('/api/salvos', ['doacaoId' => $doacaoId])->assertOk()->assertJson(['salvo' => true]);
        $this->getJson('/api/salvos')->assertOk()->assertJsonCount(1)->assertJsonPath('0.id', $doacaoId);

        Sanctum::actingAs($usuarioB);
        $this->getJson('/api/salvos')->assertOk()->assertExactJson([]);
        $this->deleteJson("/api/salvos/{$doacaoId}")->assertNoContent();

        Sanctum::actingAs($usuarioA);
        $this->getJson('/api/salvos')->assertJsonCount(1);
        $this->deleteJson("/api/salvos/{$doacaoId}")->assertNoContent();
        $this->deleteJson("/api/salvos/{$doacaoId}")->assertNoContent();
        $this->getJson('/api/salvos')->assertOk()->assertExactJson([]);
    }

    public function test_salvar_requer_autenticacao_e_rejeita_doacao_inexistente(): void
    {
        $this->getJson('/api/salvos')->assertUnauthorized();
        $this->postJson('/api/salvos', ['doacaoId' => 'inexistente'])->assertUnauthorized();

        Sanctum::actingAs($this->usuario('autenticado@exemplo.invalid'));
        $this->postJson('/api/salvos', ['doacaoId' => 'inexistente'])
            ->assertNotFound()
            ->assertJsonPath('mensagem', 'A doação não foi encontrada.');
        $this->postJson('/api/salvos', [])->assertUnprocessable();
    }

    private function doacao(): array
    {
        $doador = $this->usuario('doador@exemplo.invalid', 'EMPRESA_DOADORA');
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $doador->id,
            'tipo' => 'EMPRESA', 'razao_social' => 'Doadora teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
        $categoriaId = (string) Str::uuid();
        DB::table('categorias')->insert([
            'id' => $categoriaId, 'nome' => 'Categoria salva', 'descricao' => null, 'ativa' => true,
        ]);
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $organizacao->id, 'categoria_id' => $categoriaId,
            'titulo' => 'Doação salva', 'descricao' => 'Descrição', 'quantidade' => '1 unidade',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'CANCELADA',
            'publicada_em' => now(), 'expira_em' => null,
        ]);

        return [$doador, $doacaoId];
    }

    private function usuario(string $email, string $perfil = 'ORGANIZACAO_RECEPTORA'): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => $perfil, 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }
}