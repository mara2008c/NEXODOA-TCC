<?php

namespace Tests\Feature;

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FotoPerfilLaravelTest extends TestCase
{
    use RefreshDatabase;

    private array $arquivosCriados = [];

    protected function tearDown(): void
    {
        foreach ($this->arquivosCriados as $nome) {
            $caminho = public_path('uploads/' . $nome);
            if (is_file($caminho)) {
                unlink($caminho);
            }
        }
        parent::tearDown();
    }

    public function test_avatar_e_foto_de_perfil_sao_validados_e_a_foto_anterior_e_removida(): void
    {
        $usuario = $this->usuario('avatar@exemplo.invalid');
        Sanctum::actingAs($usuario);
        $this->patchJson('/api/usuarios/me/avatar', ['avatarId' => 'owl'])
            ->assertOk()->assertJsonPath('usuario.avatarId', 'owl')
            ->assertJsonPath('usuario.foto', 'animal:owl');
        $this->patchJson('/api/usuarios/me/avatar', ['avatarId' => 'not-an-avatar'])
            ->assertBadRequest();

        $foto = $this->postJson('/api/usuarios/me/foto', ['foto' => $this->png()])
            ->assertOk()->assertJsonPath('usuario.tipoImagem', 'foto');
        $urlAnterior = $foto->json('usuario.fotoUrl');
        $nomeAnterior = basename($urlAnterior);
        $this->arquivosCriados[] = $nomeAnterior;
        $this->assertFileExists(public_path('uploads/' . $nomeAnterior));

        $novaFoto = $this->postJson('/api/usuarios/me/foto', ['foto' => $this->png()])->assertOk();
        $nomeNovo = basename($novaFoto->json('usuario.fotoUrl'));
        $this->arquivosCriados[] = $nomeNovo;
        $this->assertFileDoesNotExist(public_path('uploads/' . $nomeAnterior));
        $this->assertFileExists(public_path('uploads/' . $nomeNovo));

        $this->deleteJson('/api/usuarios/me/foto')->assertOk()->assertJsonPath('usuario.fotoUrl', null);
        $this->assertFileDoesNotExist(public_path('uploads/' . $nomeNovo));
    }

    public function test_foto_rejeita_conteudo_invalido_e_nao_autenticados(): void
    {
        $this->postJson('/api/usuarios/me/foto', ['foto' => $this->png()])->assertUnauthorized();

        Sanctum::actingAs($this->usuario('invalida@exemplo.invalid'));
        $this->postJson('/api/usuarios/me/foto', [
            'foto' => UploadedFile::fake()->createWithContent('imagem.png', 'conteudo que nao e imagem'),
        ])->assertStatus(422);
        $this->postJson('/api/usuarios/me/foto', [])->assertBadRequest();
    }

    private function png(): UploadedFile
    {
        return UploadedFile::fake()->createWithContent(
            'perfil.png',
            base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=')
        );
    }

    private function usuario(string $email): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => 'ORGANIZACAO_RECEPTORA', 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }
}