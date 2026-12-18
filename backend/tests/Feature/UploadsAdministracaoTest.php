<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class UploadsAdministracaoTest extends TestCase
{
    use RefreshDatabase;

    public function test_upload_valido_fica_associado_a_doacao_e_e_excluido_do_disco(): void
    {
        [$usuario, $doacaoId] = $this->empresaComDoacao('upload@exemplo.invalid');
        Sanctum::actingAs($usuario);
        $imagem = UploadedFile::fake()->createWithContent(
            'doacao.png',
            base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=')
        );

        $resposta = $this->postJson("/api/doacoes/{$doacaoId}/imagens", ['arquivo' => $imagem])
            ->assertCreated()
            ->assertJsonPath('tipoMime', 'image/png');
        $imagemId = $resposta->json('id');
        $nomeArquivo = basename($resposta->json('url'));
        $caminho = public_path('uploads/' . $nomeArquivo);

        $this->assertDatabaseHas('imagens_doacoes', ['id' => $imagemId, 'doacao_id' => $doacaoId]);
        $this->assertFileExists($caminho);
        $this->getJson('/api/doacoes/minhas')->assertOk()
            ->assertJsonPath('0.imagens.0.id', $imagemId)
            ->assertJsonPath('0.imagens.0.url', $resposta->json('url'));
        $this->get($resposta->json('url'))->assertOk();
        $this->deleteJson("/api/doacoes/{$doacaoId}/imagens/{$imagemId}")->assertOk();
        $this->assertDatabaseMissing('imagens_doacoes', ['id' => $imagemId]);
        $this->assertFileDoesNotExist($caminho);
    }

    public function test_upload_rejeita_formato_invalido_e_arquivo_acima_do_limite(): void
    {
        [$usuario, $doacaoId] = $this->empresaComDoacao('limites-upload@exemplo.invalid');
        Sanctum::actingAs($usuario);

        $this->postJson("/api/doacoes/{$doacaoId}/imagens", [
            'arquivo' => UploadedFile::fake()->createWithContent('texto.txt', 'conteudo sem imagem'),
        ])->assertUnprocessable();

        $this->postJson("/api/doacoes/{$doacaoId}/imagens", [
            'arquivo' => UploadedFile::fake()->create('grande.png', 5121, 'image/png'),
        ])->assertUnprocessable();
    }

    public function test_upload_exige_autenticacao_e_propriedade_da_doacao(): void
    {
        [, $doacaoA] = $this->empresaComDoacao('upload-a@exemplo.invalid');
        [$usuarioB] = $this->empresaComDoacao('upload-b@exemplo.invalid');
        $imagem = UploadedFile::fake()->createWithContent(
            'doacao.png',
            base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=')
        );

        $this->postJson("/api/doacoes/{$doacaoA}/imagens", ['arquivo' => $imagem])->assertUnauthorized();

        Sanctum::actingAs($usuarioB);
        $imagemId = (string) Str::uuid();
        DB::table('imagens_doacoes')->insert([
            'id' => $imagemId, 'doacao_id' => $doacaoA, 'url' => '/api/uploads/imagem-privada.png',
            'tipo_mime' => 'image/png', 'ordem' => 0,
        ]);
        $this->deleteJson("/api/doacoes/{$doacaoA}/imagens/{$imagemId}")->assertNotFound();
        $this->assertDatabaseHas('imagens_doacoes', ['id' => $imagemId, 'doacao_id' => $doacaoA]);
        $this->postJson("/api/doacoes/{$doacaoA}/imagens", ['arquivo' => $imagem])->assertNotFound();
    }

    public function test_administracao_exige_perfil_admin_e_registra_mutacoes(): void
    {
        $usuarioComum = $this->usuario('EMPRESA_DOADORA', 'comum@exemplo.invalid');
        Sanctum::actingAs($usuarioComum);
        $this->getJson('/api/admin/categorias')->assertForbidden();

        $admin = $this->usuario('ADMIN', 'admin@exemplo.invalid');
        Sanctum::actingAs($admin);
        $this->getJson('/api/admin/categorias')->assertOk();

        $categoria = $this->postJson('/api/admin/categorias', ['nome' => 'Categoria teste'])
            ->assertCreated()->json('id');
        $this->patchJson("/api/admin/categorias/{$categoria}", ['ativa' => false])->assertOk();

        [$empresa, $doacaoId, $organizacaoId] = $this->empresaComDoacao('suspensao@exemplo.invalid');
        $this->patchJson("/api/admin/empresas/{$organizacaoId}/ativa", ['ativa' => false])->assertOk();
        $this->assertDatabaseHas('usuarios', ['id' => $empresa->id, 'bloqueado' => 1]);
        $this->patchJson("/api/admin/empresas/{$organizacaoId}/ativa", ['ativa' => true])->assertOk();
        $this->assertDatabaseHas('usuarios', ['id' => $empresa->id, 'bloqueado' => 0]);
        $this->postJson("/api/admin/doacoes/{$doacaoId}/cancelar")->assertOk();

        $this->assertDatabaseHas('logs_administrativos', ['administrador_id' => $admin->id, 'acao' => 'categoria.criada']);
        $this->assertDatabaseHas('logs_administrativos', ['administrador_id' => $admin->id, 'acao' => 'empresa.suspensa']);
        $this->assertDatabaseHas('logs_administrativos', ['administrador_id' => $admin->id, 'acao' => 'empresa.reativada']);
        $this->assertDatabaseHas('logs_administrativos', ['administrador_id' => $admin->id, 'acao' => 'doacao.cancelada']);
    }

    public function test_moderacao_revisa_libera_rejeita_e_preserva_historico(): void
    {
        [, $doacaoId] = $this->empresaComDoacao('moderacao-doacao@exemplo.invalid');
        $admin = $this->usuario('ADMIN', 'moderacao-admin@exemplo.invalid');
        Sanctum::actingAs($admin);

        $this->patchJson("/api/admin/doacoes/{$doacaoId}/revisar", [
            'motivo' => 'É necessário confirmar os dados e anexar comprovação da doação.',
        ])->assertOk()->assertJsonPath('situacao', 'EM_REVISAO');
        $this->assertDatabaseHas('doacoes', ['id' => $doacaoId, 'situacao' => 'EM_REVISAO']);
        $this->getJson("/api/doacoes/{$doacaoId}")->assertNotFound();

        $this->patchJson("/api/admin/doacoes/{$doacaoId}/liberar", [
            'motivo' => 'Comprovação analisada e informações confirmadas.',
        ])->assertOk()->assertJsonPath('situacao', 'DISPONIVEL');
        $this->getJson("/api/doacoes/{$doacaoId}")->assertOk();

        $this->patchJson("/api/admin/doacoes/{$doacaoId}/rejeitar", [
            'motivo' => 'As informações apresentadas permanecem irregulares.',
        ])->assertOk()->assertJsonPath('situacao', 'REJEITADA');
        $this->assertDatabaseHas('doacoes', ['id' => $doacaoId, 'situacao' => 'REJEITADA']);
        $this->assertDatabaseHas('historico_doacoes', ['doacao_id' => $doacaoId, 'acao' => 'EM_REVISAO']);
        $this->assertDatabaseHas('historico_doacoes', ['doacao_id' => $doacaoId, 'acao' => 'DISPONIVEL']);
        $this->assertDatabaseHas('historico_doacoes', ['doacao_id' => $doacaoId, 'acao' => 'REJEITADA']);
    }

    private function empresaComDoacao(string $email): array
    {
        $usuario = $this->usuario('EMPRESA_DOADORA', $email);
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $usuario->id,
            'tipo' => 'EMPRESA', 'razao_social' => 'Empresa teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
        $categoriaId = 'categoria-upload';
        DB::table('categorias')->insertOrIgnore(['id' => $categoriaId, 'nome' => 'Upload', 'descricao' => null, 'ativa' => 1]);
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $organizacao->id, 'categoria_id' => $categoriaId,
            'titulo' => 'Doação teste', 'descricao' => 'Descrição', 'quantidade' => '1 unidade',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(), 'expira_em' => null,
        ]);

        return [$usuario, $doacaoId, $organizacao->id];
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