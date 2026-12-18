<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DenunciasDoacaoTest extends TestCase
{
    use RefreshDatabase;

    public function test_denuncia_pode_ser_criada_e_so_admin_pode_consultar_e_alterar(): void
    {
        [$doacaoId] = $this->doacao();
        $denunciante = $this->usuario('ORGANIZACAO_RECEPTORA', 'denunciante@exemplo.invalid');
        Sanctum::actingAs($denunciante);

        $denunciaId = $this->postJson('/api/denuncias', [
            'doacaoId' => $doacaoId, 'motivo' => 'Informação incorreta', 'descricao' => 'A quantidade descrita não corresponde.',
        ])->assertCreated()->assertJsonPath('situacao', 'ABERTA')->json('id');
        $this->assertDatabaseHas('denuncias', [
            'id' => $denunciaId, 'autor_id' => $denunciante->id, 'doacao_id' => $doacaoId, 'situacao' => 'ABERTA',
        ]);
        $this->getJson('/api/admin/denuncias')->assertForbidden();
        $this->patchJson("/api/admin/denuncias/{$denunciaId}/situacao", ['situacao' => 'RESOLVIDA'])->assertForbidden();

        $admin = $this->usuario('ADMIN', 'admin-denuncias@exemplo.invalid');
        Sanctum::actingAs($admin);
        $this->getJson('/api/admin/denuncias')->assertOk()
            ->assertJsonPath('0.id', $denunciaId)
            ->assertJsonPath('0.autor.email', 'denunciante@exemplo.invalid')
            ->assertJsonPath('0.donation.titulo', 'Publicação de teste');
        $this->patchJson("/api/admin/denuncias/{$denunciaId}/situacao", ['situacao' => 'resolvida'])
            ->assertOk()->assertJsonPath('situacao', 'RESOLVIDA');
        $this->assertDatabaseHas('logs_administrativos', [
            'administrador_id' => $admin->id, 'acao' => 'DENUNCIA_ATUALIZADA',
        ]);
        $this->patchJson("/api/admin/denuncias/{$denunciaId}/situacao", ['situacao' => 'DESCONHECIDA'])
            ->assertBadRequest();
    }

    public function test_denuncia_rejeita_motivo_e_publicacao_invalidos(): void
    {
        Sanctum::actingAs($this->usuario('ORGANIZACAO_RECEPTORA', 'validacao@exemplo.invalid'));
        $this->postJson('/api/denuncias', ['doacaoId' => 'nao-existe', 'motivo' => 'Spam'])->assertNotFound();
        $this->postJson('/api/denuncias', ['doacaoId' => 'id', 'motivo' => ''])->assertBadRequest();
    }

    private function doacao(): array
    {
        $doador = $this->usuario('EMPRESA_DOADORA', 'doadora-denuncia@exemplo.invalid');
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $doador->id,
            'tipo' => 'EMPRESA', 'razao_social' => 'Doadora teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
        $categoriaId = (string) Str::uuid();
        DB::table('categorias')->insert(['id' => $categoriaId, 'nome' => 'Denúncia', 'ativa' => true]);
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $organizacao->id, 'categoria_id' => $categoriaId,
            'titulo' => 'Publicação de teste', 'descricao' => 'Descrição', 'quantidade' => '1 unidade',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(),
        ]);

        return [$doacaoId];
    }

    private function usuario(string $perfil, string $email): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => $perfil, 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }
}