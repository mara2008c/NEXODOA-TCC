<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ModeracaoLaravelTest extends TestCase
{
    use RefreshDatabase;

    private array $arquivosCriados = [];
    private array $diretoriosCriados = [];

    protected function tearDown(): void
    {
        foreach ($this->arquivosCriados as $nome) {
            $caminho = config('filesystems.moderation_evidence') . DIRECTORY_SEPARATOR . $nome;
            if (is_file($caminho)) unlink($caminho);
        }
        foreach ($this->diretoriosCriados as $diretorio) {
            if (is_dir($diretorio)) rmdir($diretorio);
        }
        parent::tearDown();
    }

    public function test_denuncia_evidencia_penalidade_e_recurso_exigem_permissoes_e_auditoria(): void
    {
        [$denunciado, $doacaoId] = $this->empresa('denunciado@exemplo.invalid');
        $denunciante = $this->usuario('ORGANIZACAO_RECEPTORA', 'denunciante@exemplo.invalid');
        Sanctum::actingAs($denunciante);
        $denunciaId = $this->postJson("/api/doacoes/{$doacaoId}/denuncias-usuario", [
            'categoria' => 'FRAUDE_GOLPES',
            'descricao' => 'A publicação contém informação enganosa sobre a doação.',
            'evidencias' => [$this->png()],
        ])->assertCreated()->json('id');
        $evidencia = DB::table('denuncias_evidencias')->where('denuncia_id', $denunciaId)->first();
        $this->arquivosCriados[] = $evidencia->arquivo_nome;
        $this->getJson("/api/admin/moderacao/evidencias/{$evidencia->id}")->assertForbidden();

        $adminOriginal = $this->usuario('ADMIN', 'admin-original@exemplo.invalid');
        Sanctum::actingAs($adminOriginal);
        $this->getJson('/api/admin/moderacao/denuncias')->assertOk()->assertJsonPath('0.id', $denunciaId);
        $this->getJson("/api/admin/moderacao/denuncias/{$denunciaId}")
            ->assertOk()->assertJsonPath('evidencias.0.id', $evidencia->id);
        $this->getJson("/api/admin/moderacao/evidencias/{$evidencia->id}")->assertOk();
        $this->patchJson("/api/admin/moderacao/evidencias/{$evidencia->id}/preservacao", [
            'preservar' => true, 'motivo' => 'Preservação necessária para análise legal.',
        ])->assertOk()->assertJsonPath('preservada', true);
        $this->patchJson("/api/admin/moderacao/denuncias/{$denunciaId}", [
            'situacao' => 'CONFIRMADA', 'decisao' => 'A evidência confirma a violação relatada.',
        ])->assertOk()->assertJsonPath('situacao', 'CONFIRMADA');
        $this->postJson('/api/admin/moderacao/penalidades', [
            'usuarioId' => $denunciado->id, 'tipo' => 'SUSPENSAO_TEMPORARIA',
            'categoria' => 'FRAUDE_GOLPES', 'motivo' => 'Suspensão aplicada após análise confirmada.',
            'denunciaId' => $denunciaId, 'duracaoHoras' => 24,
        ])->assertCreated()->assertJsonPath('situacao', 'ATIVA');
        $this->assertDatabaseHas('usuarios', ['id' => $denunciado->id, 'bloqueado' => 1]);

        $envioRecurso = $this->postJson('/api/moderacao/recursos', [
            'email' => $denunciado->email, 'senha' => 'senha-original-segura',
            'informacao' => 'Solicito revisão da decisão por considerar que há contexto adicional.',
        ])->assertCreated();
        $recurso = DB::table('moderacao_recursos')->where('id', $envioRecurso->json('id'))->first();
        $token = $envioRecurso->json('token');
        $this->assertSame(hash('sha256', $token), $recurso->token_hash);
        $this->postJson("/api/moderacao/recursos/{$recurso->id}/consulta", ['token' => 'invalido'])->assertNotFound();
        $this->postJson("/api/moderacao/recursos/{$recurso->id}/consulta", ['token' => $token])
            ->assertOk()->assertJsonPath('situacao', 'PENDENTE');

        $revisor = $this->usuario('ADMIN', 'admin-revisor@exemplo.invalid');
        Sanctum::actingAs($revisor);
        $this->patchJson("/api/admin/moderacao/recursos/{$recurso->id}", [
            'decisao' => 'REMOVER_PENALIDADE', 'motivo' => 'Recurso deferido após revisão independente.',
        ])->assertOk()->assertJsonPath('situacao', 'REMOVIDA');
        $this->assertDatabaseHas('moderacao_penalidades', ['situacao' => 'REMOVIDA']);
        $this->assertDatabaseHas('moderacao_auditoria', ['acao' => 'RECURSO_DEFERIDO', 'ator_id' => $revisor->id]);
        $this->getJson('/api/admin/moderacao/auditoria')->assertOk()->assertJsonFragment(['acao' => 'RECURSO_DEFERIDO']);
        $this->getJson('/api/admin/moderacao/penalidades')->assertOk()->assertJsonPath('0.situacao', 'REMOVIDA');
        $this->getJson('/api/admin/moderacao/reincidencias')->assertOk();
        $this->patchJson("/api/admin/moderacao/evidencias/{$evidencia->id}/preservacao", [
            'preservar' => false, 'motivo' => 'Período de preservação legal encerrado.',
        ])->assertOk()->assertJsonPath('preservada', false)->assertJsonStructure(['retencaoAte']);
    }

    public function test_decisao_final_exige_fundamentacao_e_revisor_nao_pode_ser_aplicador(): void
    {
        [$denunciado, $doacaoId] = $this->empresa('alvo@exemplo.invalid');
        $denunciante = $this->usuario('ORGANIZACAO_RECEPTORA', 'autor@exemplo.invalid');
        $denunciaId = (string) Str::uuid();
        DB::table('denuncias_usuarios')->insert([
            'id' => $denunciaId, 'denunciante_id' => $denunciante->id, 'denunciado_id' => $denunciado->id,
            'doacao_id' => $doacaoId, 'categoria' => 'FRAUDE_GOLPES', 'descricao' => 'Relato detalhado da ocorrência.',
            'situacao' => 'ABERTA', 'criada_em' => now(), 'atualizada_em' => now(),
        ]);
        $admin = $this->usuario('ADMIN', 'admin-unico@exemplo.invalid');
        Sanctum::actingAs($admin);
        $this->patchJson("/api/admin/moderacao/denuncias/{$denunciaId}", [
            'situacao' => 'CONFIRMADA', 'decisao' => 'curta',
        ])->assertBadRequest();

        $penalidadeId = (string) Str::uuid();
        DB::table('moderacao_penalidades')->insert([
            'id' => $penalidadeId, 'usuario_id' => $denunciado->id, 'administrador_id' => $admin->id,
            'denuncia_id' => $denunciaId, 'tipo' => 'BANIMENTO_DEFINITIVO', 'categoria' => 'FRAUDE_GOLPOS',
            'motivo' => 'Banimento aplicado após verificação.', 'criada_em' => now(), 'situacao' => 'ATIVA',
        ]);
        $recursoId = (string) Str::uuid();
        DB::table('moderacao_recursos')->insert([
            'id' => $recursoId, 'penalidade_id' => $penalidadeId, 'usuario_id' => $denunciado->id,
            'token_hash' => hash('sha256', 'token-recurso'), 'informacao_adicional' => 'Informação adicional para recurso válido.',
            'situacao' => 'PENDENTE', 'criada_em' => now(), 'expira_em' => now()->addDays(90),
        ]);
        $this->patchJson("/api/admin/moderacao/recursos/{$recursoId}", [
            'decisao' => 'MANTER_PENALIDADE', 'motivo' => 'Fundamentação suficiente para análise.',
        ])->assertConflict();
        $this->getJson('/api/admin/moderacao/recursos')->assertOk()->assertJsonPath('0.podeRevisar', false);
    }

    public function test_expurgo_remove_apenas_evidencia_vencida_sem_preservacao_penalidade_ou_recurso_pendente(): void
    {
        [$alvo, $doacaoId] = $this->empresa('expurgo-alvo@exemplo.invalid');
        $denunciante = $this->usuario('ORGANIZACAO_RECEPTORA', 'expurgo-autor@exemplo.invalid');
        $admin = $this->usuario('ADMIN', 'expurgo-admin@exemplo.invalid');
        $diretorio = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'nexodoa-evidencias-' . Str::uuid();
        mkdir($diretorio, 0755, true);
        $this->diretoriosCriados[] = $diretorio;
        config(['filesystems.moderation_evidence' => $diretorio]);

        $elegivel = $this->criarDenunciaExpurgo($denunciante->id, $alvo->id, $doacaoId, 'CONFIRMADA');
        $this->criarEvidenciaExpurgo($elegivel, 'elegivel.bin');

        $preservada = $this->criarDenunciaExpurgo($denunciante->id, $alvo->id, $doacaoId, 'CONFIRMADA');
        $this->criarEvidenciaExpurgo($preservada, 'preservada.bin', true);

        $comPenalidade = $this->criarDenunciaExpurgo($denunciante->id, $alvo->id, $doacaoId, 'CONFIRMADA');
        $penalidadeAtiva = $this->criarPenalidadeExpurgo($alvo->id, $admin->id, $comPenalidade, 'ATIVA');
        $this->criarEvidenciaExpurgo($comPenalidade, 'penalidade-ativa.bin');

        $comRecurso = $this->criarDenunciaExpurgo($denunciante->id, $alvo->id, $doacaoId, 'CONFIRMADA');
        $penalidadeRemovida = $this->criarPenalidadeExpurgo($alvo->id, $admin->id, $comRecurso, 'REMOVIDA');
        DB::table('moderacao_recursos')->insert([
            'id' => (string) Str::uuid(), 'penalidade_id' => $penalidadeRemovida,
            'usuario_id' => $alvo->id, 'token_hash' => hash('sha256', 'recurso-expurgo-pendente'),
            'informacao_adicional' => 'Recurso ainda aguarda revisão.', 'situacao' => 'PENDENTE',
            'criada_em' => now()->subDays(181), 'expira_em' => now()->addDays(30),
        ]);
        $this->criarEvidenciaExpurgo($comRecurso, 'recurso-pendente.bin');

        $naoEncerrada = $this->criarDenunciaExpurgo($denunciante->id, $alvo->id, $doacaoId, 'ABERTA');
        $this->criarEvidenciaExpurgo($naoEncerrada, 'caso-aberto.bin');

        $this->artisan('moderacao:expirar-evidencias')->assertExitCode(0);

        $this->assertDatabaseMissing('denuncias_evidencias', ['denuncia_id' => $elegivel]);
        $this->assertFileDoesNotExist($diretorio . DIRECTORY_SEPARATOR . 'elegivel.bin');
        $this->assertDatabaseHas('moderacao_auditoria', ['denuncia_id' => $elegivel, 'acao' => 'EVIDENCIA_EXPIRADA']);
        foreach ([$preservada, $comPenalidade, $comRecurso, $naoEncerrada] as $denunciaId) {
            $evidencia = DB::table('denuncias_evidencias')->where('denuncia_id', $denunciaId)->first();
            $this->assertNotNull($evidencia);
            $this->assertFileExists($diretorio . DIRECTORY_SEPARATOR . $evidencia->arquivo_nome);
        }
    }

    private function empresa(string $email): array
    {
        $usuario = $this->usuario('EMPRESA_DOADORA', $email);
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $usuario->id,
            'tipo' => 'EMPRESA', 'razao_social' => 'Empresa teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
        $categoriaId = (string) Str::uuid();
        DB::table('categorias')->insert(['id' => $categoriaId, 'nome' => 'Moderação ' . Str::random(6), 'ativa' => true]);
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $organizacao->id, 'categoria_id' => $categoriaId,
            'titulo' => 'Publicação de teste', 'descricao' => 'Descrição', 'quantidade' => '1 unidade',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL', 'publicada_em' => now(),
        ]);

        return [$usuario, $doacaoId];
    }

    private function criarDenunciaExpurgo(string $denuncianteId, string $alvoId, string $doacaoId, string $situacao): string
    {
        $id = (string) Str::uuid();
        DB::table('denuncias_usuarios')->insert([
            'id' => $id, 'denunciante_id' => $denuncianteId, 'denunciado_id' => $alvoId,
            'doacao_id' => $doacaoId, 'categoria' => 'FRAUDE_GOLPES', 'descricao' => 'Relato para teste de retenção.',
            'situacao' => $situacao, 'criada_em' => now()->subDays(200), 'atualizada_em' => now()->subDays(190),
        ]);
        return $id;
    }

    private function criarPenalidadeExpurgo(string $usuarioId, string $adminId, string $denunciaId, string $situacao): string
    {
        $id = (string) Str::uuid();
        DB::table('moderacao_penalidades')->insert([
            'id' => $id, 'usuario_id' => $usuarioId, 'administrador_id' => $adminId,
            'denuncia_id' => $denunciaId, 'tipo' => 'SUSPENSAO_TEMPORARIA', 'categoria' => 'FRAUDE_GOLPES',
            'motivo' => 'Penalidade de teste para verificação de retenção.',
            'criada_em' => now()->subDays(190), 'situacao' => $situacao,
        ]);
        return $id;
    }

    private function criarEvidenciaExpurgo(string $denunciaId, string $nome, bool $preservada = false): void
    {
        $caminho = config('filesystems.moderation_evidence') . DIRECTORY_SEPARATOR . $nome;
        file_put_contents($caminho, 'evidencia de teste');
        $this->arquivosCriados[] = $nome;
        DB::table('denuncias_evidencias')->insert([
            'id' => (string) Str::uuid(), 'denuncia_id' => $denunciaId, 'arquivo_nome' => $nome,
            'nome_original' => $nome, 'tipo_mime' => 'application/octet-stream', 'tamanho_bytes' => 18,
            'sha256' => hash_file('sha256', $caminho), 'criada_em' => now()->subDays(200),
            'retencao_ate' => now()->subDay(), 'preservacao_legal' => $preservada,
        ]);
    }

    private function usuario(string $perfil, string $email): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => Hash::make('senha-original-segura'), 'perfil' => $perfil, 'telefone' => '', 'foto' => null,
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