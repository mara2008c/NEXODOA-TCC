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

class DenunciasUsuarioLaravelTest extends TestCase
{
    use RefreshDatabase;

    private array $arquivosCriados = [];

    protected function tearDown(): void
    {
        foreach ($this->arquivosCriados as $nome) {
            $caminho = config('filesystems.moderation_evidence') . DIRECTORY_SEPARATOR . $nome;
            if (is_file($caminho)) {
                unlink($caminho);
            }
        }
        parent::tearDown();
    }

    public function test_denuncia_com_evidencia_privada_valida_e_impede_duplicata_recente(): void
    {
        [$doacaoId, $denunciado] = $this->doacao();
        $denunciante = $this->usuario('denunciante@exemplo.invalid');
        Sanctum::actingAs($denunciante);

        $denunciaId = $this->postJson("/api/doacoes/{$doacaoId}/denuncias-usuario", [
            'categoria' => 'FRAUDE_GOLPES',
            'descricao' => 'A publicação contém informação enganosa sobre a doação.',
            'ocorridoEm' => now()->subDay()->toDateString(),
            'evidencias' => [$this->png()],
        ])->assertCreated()->assertJsonPath('situacao', 'ABERTA')->json('id');

        $evidencia = DB::table('denuncias_evidencias')->where('denuncia_id', $denunciaId)->first();
        $this->assertNotNull($evidencia);
        $this->arquivosCriados[] = $evidencia->arquivo_nome;
        $caminho = config('filesystems.moderation_evidence') . DIRECTORY_SEPARATOR . $evidencia->arquivo_nome;
        $this->assertFileExists($caminho);
        $this->assertFileDoesNotExist(public_path('uploads/' . $evidencia->arquivo_nome));
        $this->assertSame(hash_file('sha256', $caminho), $evidencia->sha256);
        $this->assertDatabaseHas('moderacao_auditoria', [
            'ator_id' => $denunciante->id, 'alvo_id' => $denunciado->id,
            'denuncia_id' => $denunciaId, 'acao' => 'DENUNCIA_USUARIO_CRIADA',
        ]);

        $this->postJson("/api/doacoes/{$doacaoId}/denuncias-usuario", [
            'categoria' => 'FRAUDE_GOLPES', 'descricao' => 'Outra descrição detalhada para a mesma denúncia.',
        ])->assertConflict();
    }

    public function test_denuncia_rejeita_autodenuncia_categoria_e_evidencia_invalida(): void
    {
        [$doacaoId, $doador] = $this->doacao();
        Sanctum::actingAs($this->usuario('receptor@exemplo.invalid'));

        $this->postJson("/api/doacoes/{$doacaoId}/denuncias-usuario", [
            'categoria' => 'INEXISTENTE', 'descricao' => str_repeat('x', 30),
        ])->assertBadRequest();
        $this->postJson("/api/doacoes/{$doacaoId}/denuncias-usuario", [
            'categoria' => 'AMEACAS_INTIMIDACAO', 'descricao' => 'Descrição válida com mais de vinte caracteres.',
            'evidencias' => [UploadedFile::fake()->createWithContent('falso.png', 'conteudo sem assinatura de imagem')],
        ])->assertBadRequest()->assertJsonPath('codigo', 'EVIDENCIA_INVALIDA');

        Sanctum::actingAs($doador);
        $this->postJson("/api/doacoes/{$doacaoId}/denuncias-usuario", [
            'categoria' => 'AMEACAS_INTIMIDACAO', 'descricao' => 'Descrição válida com mais de vinte caracteres.',
        ])->assertBadRequest()->assertJsonPath('mensagem', 'Não é possível denunciar a própria conta.');
    }

    private function doacao(): array
    {
        $doador = $this->usuario('doadora@exemplo.invalid', 'EMPRESA_DOADORA');
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $doador->id,
            'tipo' => 'EMPRESA', 'razao_social' => 'Doadora teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
        $categoriaId = (string) Str::uuid();
        DB::table('categorias')->insert(['id' => $categoriaId, 'nome' => 'Denúncia usuário', 'ativa' => true]);
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $organizacao->id, 'categoria_id' => $categoriaId,
            'titulo' => 'Publicação denunciada', 'descricao' => 'Descrição', 'quantidade' => '1 unidade',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(),
        ]);

        return [$doacaoId, $doador];
    }

    private function usuario(string $email, string $perfil = 'ORGANIZACAO_RECEPTORA'): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => $perfil, 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }

    private function png(): UploadedFile
    {
        return UploadedFile::fake()->createWithContent(
            'evidencia.png',
            base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=')
        );
    }
}