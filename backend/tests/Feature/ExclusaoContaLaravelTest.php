<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ExclusaoContaLaravelTest extends TestCase
{
    use RefreshDatabase;

    public function test_exclusao_reautentica_anonimiza_e_preserva_registros_operacionais(): void
    {
        [$usuario, $organizacao] = $this->usuarioComOrganizacao('excluir@exemplo.invalid');
        $categoriaId = (string) Str::uuid();
        DB::table('categorias')->insert(['id' => $categoriaId, 'nome' => 'Categoria exclusão', 'ativa' => true]);
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $organizacao->id, 'categoria_id' => $categoriaId,
            'titulo' => 'Doação preservada', 'descricao' => 'Descrição', 'quantidade' => '1 unidade',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(),
        ]);
        DB::table('preferencias_usuario')->insert([
            'usuario_id' => $usuario->id, 'configuracoes_json' => '{}', 'atualizado_em' => now(),
        ]);
        DB::table('tokens_recuperacao')->insert([
            'token_hash' => hash('sha256', 'token'), 'usuario_id' => $usuario->id, 'expira_em' => now()->addHour(),
        ]);
        $usuario->createToken('dispositivo');
        Sanctum::actingAs($usuario);

        $this->deleteJson('/api/usuarios/me', ['senha' => 'senha-errada'])->assertUnauthorized();
        $this->assertDatabaseHas('usuarios', ['id' => $usuario->id, 'email' => 'excluir@exemplo.invalid']);

        $this->deleteJson('/api/usuarios/me', ['senha' => 'senha-segura-original'])->assertNoContent();
        $anonimizado = $usuario->fresh();
        $this->assertSame('Conta excluída', $anonimizado->nome);
        $this->assertStringEndsWith('@deleted.invalid', $anonimizado->email);
        $this->assertNotNull($anonimizado->excluido_em);
        $this->assertTrue($anonimizado->bloqueado);
        $this->assertDatabaseHas('organizacoes', ['id' => $organizacao->id, 'ativa' => 0, 'razao_social' => 'Organização excluída']);
        $this->assertDatabaseHas('doacoes', ['id' => $doacaoId, 'titulo' => 'Doação preservada']);
        $this->assertDatabaseMissing('preferencias_usuario', ['usuario_id' => $usuario->id]);
        $this->assertDatabaseMissing('tokens_recuperacao', ['usuario_id' => $usuario->id]);
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertDatabaseHas('moderacao_auditoria', ['alvo_id' => $usuario->id, 'acao' => 'CONTA_EXCLUIDA']);
    }

    public function test_nao_permite_excluir_o_ultimo_administrador_ativo(): void
    {
        $admin = $this->usuario('admin@exemplo.invalid', 'ADMIN');
        Sanctum::actingAs($admin);

        $this->deleteJson('/api/usuarios/me', ['senha' => 'senha-segura-original'])
            ->assertConflict()->assertJsonPath('mensagem', 'Não é possível excluir o último administrador ativo.');
        $this->assertDatabaseHas('usuarios', ['id' => $admin->id, 'email' => 'admin@exemplo.invalid']);
    }

    private function usuarioComOrganizacao(string $email): array
    {
        $usuario = $this->usuario($email, 'EMPRESA_DOADORA');
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $usuario->id,
            'tipo' => 'EMPRESA', 'razao_social' => 'Empresa teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'endereco' => 'Rua teste', 'cidade' => 'Recife', 'estado' => 'PE',
            'descricao' => 'Dados privados', 'criado_em' => now(),
        ]);

        return [$usuario, $organizacao];
    }

    private function usuario(string $email, string $perfil = 'ORGANIZACAO_RECEPTORA'): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => Hash::make('senha-segura-original'), 'perfil' => $perfil, 'telefone' => '5511999999999',
            'foto' => null, 'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }
}