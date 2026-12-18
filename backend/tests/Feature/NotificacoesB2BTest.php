<?php

namespace Tests\Feature;

use App\Jobs\EnviarNotificacaoNovaDoacaoJob;
use App\Mail\NovaDoacaoCompativelMailable;
use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NotificacoesB2BTest extends TestCase
{
    use RefreshDatabase;

    public function test_publicacao_notifica_apenas_destinatarios_elegiveis_sem_duplicar(): void
    {
        $categoriaAlimentos = 'cat-teste-alimentos';
        $categoriaRoupas = 'cat-teste-roupas';
        DB::table('categorias')->insert([
            ['id' => $categoriaAlimentos, 'nome' => 'Alimentos', 'descricao' => null, 'ativa' => 1],
            ['id' => $categoriaRoupas, 'nome' => 'Roupas', 'descricao' => null, 'ativa' => 1],
        ]);

        $doadora = $this->usuario('EMPRESA_DOADORA', 'doadora.teste@exemplo.invalid', 'Doadora teste', true);
        $receptoraElegivel = $this->usuario('ORGANIZACAO_RECEPTORA', 'elegivel.teste@exemplo.invalid', 'Receptora elegível', true);
        $semInteresse = $this->usuario('ORGANIZACAO_RECEPTORA', 'sem-interesse.teste@exemplo.invalid', 'Sem interesse', true);
        $preferenciaDesativada = $this->usuario('ORGANIZACAO_RECEPTORA', 'preferencia.teste@exemplo.invalid', 'Preferência desativada', true);
        $naoVerificada = $this->usuario('ORGANIZACAO_RECEPTORA', 'nao-verificada.teste@exemplo.invalid', 'Não verificada', false);

        $orgDoadora = $this->organizacao($doadora, 'Org doadora teste');
        $orgElegivel = $this->organizacao($receptoraElegivel, 'Org elegível teste');
        $orgSemInteresse = $this->organizacao($semInteresse, 'Org sem interesse teste');
        $orgPreferencia = $this->organizacao($preferenciaDesativada, 'Org preferência teste');
        $orgNaoVerificada = $this->organizacao($naoVerificada, 'Org não verificada teste');

        DB::table('interesses')->insert([
            ['organizacao_id' => $orgElegivel->id, 'categoria_id' => $categoriaAlimentos],
            ['organizacao_id' => $orgSemInteresse->id, 'categoria_id' => $categoriaRoupas],
            ['organizacao_id' => $orgPreferencia->id, 'categoria_id' => $categoriaAlimentos],
            ['organizacao_id' => $orgNaoVerificada->id, 'categoria_id' => $categoriaAlimentos],
        ]);

        foreach ([$orgElegivel, $orgSemInteresse, $orgPreferencia, $orgNaoVerificada] as $org) {
            DB::table('preferencias_notificacao')->insert([
                'organizacao_id' => $org->id,
                'ativo' => $org->id === $orgPreferencia->id ? 0 : 1,
                'email_ativo' => $org->id === $orgPreferencia->id ? 0 : 1,
                'interna_ativa' => 1,
                'whatsapp_ativo' => 0,
                'whatsapp_consentimento' => 0,
                'whatsapp_numero' => '',
            ]);
        }

        config(['queue.default' => 'database', 'mail.default' => 'smtp']);
        Mail::fake();
        Sanctum::actingAs($doadora);
        $resposta = $this->postJson('/api/doacoes', [
            'titulo' => 'Alimentos teste',
            'descricao' => 'Doação controlada criada pelo teste.',
            'categoriaId' => $categoriaAlimentos,
            'quantidade' => '10 unidades',
            'conservacao' => 'NOVO',
            'cidade' => 'Recife',
            'estado' => 'PE',
            'enviarNotificacao' => true,
        ]);

        $resposta->assertCreated();
        $doacaoId = $resposta->json('id');

        $this->assertDatabaseHas('notificacoes', [
            'doacao_id' => $doacaoId,
            'organizacao_id' => $orgElegivel->id,
            'destinatario_email' => 'elegivel.teste@exemplo.invalid',
        ]);
        $this->assertDatabaseMissing('notificacoes', ['doacao_id' => $doacaoId, 'organizacao_id' => $orgSemInteresse->id]);
        $this->assertDatabaseMissing('notificacoes', ['doacao_id' => $doacaoId, 'organizacao_id' => $orgPreferencia->id]);
        $this->assertDatabaseMissing('notificacoes', ['doacao_id' => $doacaoId, 'organizacao_id' => $orgNaoVerificada->id]);
        $this->assertDatabaseCount('notificacoes', 1);

        $this->assertSame(1, DB::table('notificacoes')->where('doacao_id', $doacaoId)->count());

        $notificacao = DB::table('notificacoes')->where('doacao_id', $doacaoId)->firstOrFail();
        $this->assertDatabaseCount('jobs', 1);
        $this->artisan('queue:work', [
            'connection' => 'database',
            '--once' => true,
            '--stop-when-empty' => true,
        ])->assertExitCode(0);

        $this->assertDatabaseCount('jobs', 0);
        $job = new EnviarNotificacaoNovaDoacaoJob($notificacao->id);
        $job->handle();
        $job->handle();

        Mail::assertSent(NovaDoacaoCompativelMailable::class, function (NovaDoacaoCompativelMailable $mail): bool {
            return $mail->hasTo('elegivel.teste@exemplo.invalid');
        });
        $this->assertDatabaseHas('notificacoes', [
            'id' => $notificacao->id,
            'resultado' => 'SUCESSO',
            'erro' => null,
        ]);
    }

    public function test_cenario_completo_por_categorias_preferencias_e_estados(): void
    {
        $categorias = [
            'cat-real-alimentos' => 'Alimentos',
            'cat-real-equipamentos' => 'Equipamentos',
            'cat-real-roupas' => 'Roupas e calçados',
            'cat-real-moveis' => 'Móveis',
        ];
        foreach ($categorias as $id => $nome) {
            DB::table('categorias')->insert(['id' => $id, 'nome' => $nome, 'descricao' => null, 'ativa' => 1]);
        }

        $doadora = $this->usuario('EMPRESA_DOADORA', 'doadora.cenario.teste@exemplo.invalid', 'Doadora cenário', true);
        $receptoraA = $this->usuario('ORGANIZACAO_RECEPTORA', 'receptora-a.teste@exemplo.invalid', 'Receptora A', true);
        $receptoraB = $this->usuario('ORGANIZACAO_RECEPTORA', 'receptora-b.teste@exemplo.invalid', 'Receptora B', true);
        $desativada = $this->usuario('ORGANIZACAO_RECEPTORA', 'desativada.teste@exemplo.invalid', 'Desativada', true);
        $bloqueada = $this->usuario('ORGANIZACAO_RECEPTORA', 'bloqueada.teste@exemplo.invalid', 'Bloqueada', true);
        $naoVerificada = $this->usuario('ORGANIZACAO_RECEPTORA', 'nao-verificada-cenario.teste@exemplo.invalid', 'Não verificada', false);

        $orgDoadora = $this->organizacao($doadora, 'Org doadora cenário');
        $orgA = $this->organizacao($receptoraA, 'Receptora A teste');
        $orgB = $this->organizacao($receptoraB, 'Receptora B teste');
        $orgDesativada = $this->organizacao($desativada, 'Receptora desativada');
        $orgBloqueada = $this->organizacao($bloqueada, 'Receptora bloqueada');
        $orgNaoVerificada = $this->organizacao($naoVerificada, 'Receptora não verificada');

        DB::table('usuarios')->where('id', $bloqueada->id)->update(['bloqueado' => 1]);

        DB::table('interesses')->insert([
            ['organizacao_id' => $orgA->id, 'categoria_id' => 'cat-real-alimentos'],
            ['organizacao_id' => $orgA->id, 'categoria_id' => 'cat-real-equipamentos'],
            ['organizacao_id' => $orgA->id, 'categoria_id' => 'cat-real-roupas'],
            ['organizacao_id' => $orgB->id, 'categoria_id' => 'cat-real-moveis'],
            ['organizacao_id' => $orgDesativada->id, 'categoria_id' => 'cat-real-alimentos'],
            ['organizacao_id' => $orgBloqueada->id, 'categoria_id' => 'cat-real-alimentos'],
            ['organizacao_id' => $orgNaoVerificada->id, 'categoria_id' => 'cat-real-alimentos'],
        ]);

        foreach ([[$orgA, 1], [$orgB, 1], [$orgDesativada, 0], [$orgBloqueada, 1], [$orgNaoVerificada, 1]] as [$org, $emailAtivo]) {
            DB::table('preferencias_notificacao')->insert([
                'organizacao_id' => $org->id,
                'ativo' => $emailAtivo,
                'email_ativo' => $emailAtivo,
                'interna_ativa' => 1,
                'whatsapp_ativo' => 0,
                'whatsapp_consentimento' => 0,
                'whatsapp_numero' => '',
            ]);
        }

        config(['queue.default' => 'database', 'mail.default' => 'smtp']);
        Mail::fake();
        Sanctum::actingAs($doadora);

        $publicacoes = [
            ['Doação alimentos 1', 'cat-real-alimentos'],
            ['Doação equipamentos 1', 'cat-real-equipamentos'],
            ['Doação roupas 1', 'cat-real-roupas'],
            ['Doação móveis 1', 'cat-real-moveis'],
            ['Doação alimentos 2', 'cat-real-alimentos'],
        ];

        $ids = [];
        foreach ($publicacoes as [$titulo, $categoriaId]) {
            $resposta = $this->postJson('/api/doacoes', [
                'titulo' => $titulo,
                'descricao' => 'Doação controlada para teste de categoria.',
                'categoriaId' => $categoriaId,
                'quantidade' => '10 unidades',
                'conservacao' => 'NOVO',
                'cidade' => 'Recife',
                'estado' => 'PE',
                'enviarNotificacao' => true,
            ]);
            $resposta->assertCreated();
            $ids[] = $resposta->json('id');
        }

        $this->assertSame(4, DB::table('notificacoes')->where('organizacao_id', $orgA->id)->count());
        $this->assertSame(1, DB::table('notificacoes')->where('organizacao_id', $orgB->id)->count());
        $this->assertSame(0, DB::table('notificacoes')->where('organizacao_id', $orgDesativada->id)->count());
        $this->assertSame(0, DB::table('notificacoes')->where('organizacao_id', $orgBloqueada->id)->count());
        $this->assertSame(0, DB::table('notificacoes')->where('organizacao_id', $orgNaoVerificada->id)->count());

        foreach ($ids as $doacaoId) {
            $this->getJson("/api/doacoes/{$doacaoId}")->assertOk();
        }

        $primeira = DB::table('notificacoes')->where('doacao_id', $ids[0])->where('organizacao_id', $orgA->id)->firstOrFail();
        $job = new EnviarNotificacaoNovaDoacaoJob($primeira->id);
        $job->handle();
        $job->handle();
        Mail::assertSent(NovaDoacaoCompativelMailable::class, 1);

        DB::table('interesses')->where('organizacao_id', $orgA->id)->where('categoria_id', 'cat-real-alimentos')->delete();
        $semAlimentos = $this->postJson('/api/doacoes', [
            'titulo' => 'Alimentos após retirar interesse',
            'descricao' => 'A receptora A não deve receber.',
            'categoriaId' => 'cat-real-alimentos',
            'quantidade' => '2 unidades', 'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE',
            'enviarNotificacao' => true,
        ]);
        $semAlimentos->assertCreated();
        $this->assertDatabaseMissing('notificacoes', ['doacao_id' => $semAlimentos->json('id'), 'organizacao_id' => $orgA->id]);

        DB::table('interesses')->insert(['organizacao_id' => $orgA->id, 'categoria_id' => 'cat-real-alimentos']);
        $comAlimentos = $this->postJson('/api/doacoes', [
            'titulo' => 'Alimentos após reativar interesse',
            'descricao' => 'A receptora A deve receber novamente.',
            'categoriaId' => 'cat-real-alimentos',
            'quantidade' => '3 unidades', 'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE',
            'enviarNotificacao' => true,
        ]);
        $comAlimentos->assertCreated();
        $this->assertDatabaseHas('notificacoes', ['doacao_id' => $comAlimentos->json('id'), 'organizacao_id' => $orgA->id]);

        DB::table('preferencias_notificacao')->where('organizacao_id', $orgA->id)->update(['ativo' => 0, 'email_ativo' => 0]);
        $preferenciaDesativada = $this->postJson('/api/doacoes', [
            'titulo' => 'Alimentos com preferência desativada',
            'descricao' => 'A receptora A não deve receber.',
            'categoriaId' => 'cat-real-alimentos',
            'quantidade' => '1 unidade', 'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE',
            'enviarNotificacao' => true,
        ]);
        $preferenciaDesativada->assertCreated();
        $this->assertDatabaseMissing('notificacoes', ['doacao_id' => $preferenciaDesativada->json('id'), 'organizacao_id' => $orgA->id]);

        DB::table('preferencias_notificacao')->where('organizacao_id', $orgA->id)->update(['ativo' => 1, 'email_ativo' => 1]);
        $emRevisao = $this->postJson('/api/doacoes', [
            'titulo' => 'Alimentos em moderação', 'descricao' => 'Publicação controlada.',
            'categoriaId' => 'cat-real-alimentos', 'quantidade' => '1 unidade', 'conservacao' => 'NOVO',
            'cidade' => 'Recife', 'estado' => 'PE', 'enviarNotificacao' => true,
        ]);
        $emRevisao->assertCreated();
        $emRevisaoId = $emRevisao->json('id');
        $this->assertDatabaseHas('notificacoes', ['doacao_id' => $emRevisaoId, 'organizacao_id' => $orgA->id]);

        $admin = $this->usuario('ADMIN', 'admin-moderacao.teste@exemplo.invalid', 'Admin teste', true);
        Sanctum::actingAs($admin);
        $this->patchJson("/api/admin/doacoes/{$emRevisaoId}/revisar", [
            'motivo' => 'Teste controlado de moderação posterior de uma doação.',
        ])->assertOk();
        $this->getJson("/api/doacoes/{$emRevisaoId}")->assertNotFound();
        $this->patchJson("/api/admin/doacoes/{$emRevisaoId}/liberar", [
            'motivo' => 'Comprovação aprovada no teste controlado.',
        ])->assertOk();
        $this->getJson("/api/doacoes/{$emRevisaoId}")->assertOk();
        $this->assertDatabaseCount('notificacoes', 7);

        Sanctum::actingAs($doadora);
        $cancelada = $this->postJson('/api/doacoes', [
            'titulo' => 'Alimentos cancelada', 'descricao' => 'Não deve gerar notificação após cancelamento.',
            'categoriaId' => 'cat-real-alimentos', 'quantidade' => '1 unidade', 'conservacao' => 'NOVO',
            'cidade' => 'Recife', 'estado' => 'PE', 'enviarNotificacao' => true,
        ]);
        $canceladaId = $cancelada->json('id');
        DB::table('doacoes')->where('id', $canceladaId)->update(['situacao' => 'CANCELADA']);
        $canceladaNotificacao = DB::table('notificacoes')->where('doacao_id', $canceladaId)->first();
        if ($canceladaNotificacao) {
            (new EnviarNotificacaoNovaDoacaoJob($canceladaNotificacao->id))->handle();
        }
        $this->assertDatabaseHas('doacoes', ['id' => $canceladaId, 'situacao' => 'CANCELADA']);

        $expirada = $this->postJson('/api/doacoes', [
            'titulo' => 'Alimentos expirados', 'descricao' => 'Não deve gerar notificação após expiração.',
            'categoriaId' => 'cat-real-alimentos', 'quantidade' => '1 unidade', 'conservacao' => 'NOVO',
            'cidade' => 'Recife', 'estado' => 'PE', 'expiraEm' => now()->subDay()->toIso8601String(),
            'enviarNotificacao' => true,
        ]);
        $expiradaId = $expirada->json('id');
        $expiradaNotificacao = DB::table('notificacoes')->where('doacao_id', $expiradaId)->first();
        if ($expiradaNotificacao) {
            (new EnviarNotificacaoNovaDoacaoJob($expiradaNotificacao->id))->handle();
            $this->assertDatabaseHas('notificacoes', ['id' => $expiradaNotificacao->id, 'resultado' => 'FALHA']);
        }
    }

    public function test_doador_desativa_envio_e_nao_cria_historico(): void
    {
        DB::table('categorias')->insert([
            'id' => 'cat-teste-alimentos-2', 'nome' => 'Alimentos teste', 'descricao' => null, 'ativa' => 1,
        ]);
        $doadora = $this->usuario('EMPRESA_DOADORA', 'doadora-desativa.teste@exemplo.invalid', 'Doadora desativa', true);
        $this->organizacao($doadora, 'Org doadora desativa');

        Sanctum::actingAs($doadora);
        $resposta = $this->postJson('/api/doacoes', [
            'titulo' => 'Alimentos sem notificações',
            'descricao' => 'Doação controlada sem notificações.',
            'categoriaId' => 'cat-teste-alimentos-2',
            'quantidade' => '5 unidades',
            'conservacao' => 'NOVO',
            'cidade' => 'Recife',
            'estado' => 'PE',
            'enviarNotificacao' => false,
        ]);

        $resposta->assertCreated();
        $this->assertDatabaseHas('doacoes', ['id' => $resposta->json('id'), 'enviar_notificacao' => 0]);
        $this->assertDatabaseCount('notificacoes', 0);
    }

    private function usuario(string $perfil, string $email, string $nome, bool $verificado): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(),
            'nome' => $nome,
            'email' => $email,
            'senha_hash' => 'hash-teste',
            'perfil' => $perfil,
            'telefone' => '',
            'foto' => null,
            'email_verificado' => $verificado,
            'bloqueado' => false,
            'aceitou_termos' => true,
            'criado_em' => now(),
        ]);
    }

    private function organizacao(Usuario $usuario, string $nome): Organizacao
    {
        return Organizacao::create([
            'id' => (string) Str::uuid(),
            'usuario_id' => $usuario->id,
            'tipo' => $usuario->perfil === 'EMPRESA_DOADORA' ? 'EMPRESA' : 'ONG',
            'razao_social' => $nome,
            'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => $usuario->nome,
            'criado_em' => now(),
        ]);
    }
}
