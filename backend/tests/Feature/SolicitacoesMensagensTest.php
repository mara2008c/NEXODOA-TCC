<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class SolicitacoesMensagensTest extends TestCase
{
    use RefreshDatabase;

    public function test_receptor_cria_solicitacao_e_apenas_participantes_acessam_mensagens(): void
    {
        DB::table('categorias')->insert(['id' => 'cat-solicitacao', 'nome' => 'Solicitação', 'descricao' => null, 'ativa' => 1]);
        $doadora = $this->usuario('EMPRESA_DOADORA', 'doadora-solicitacao@exemplo.invalid');
        $receptor = $this->usuario('ORGANIZACAO_RECEPTORA', 'receptor-solicitacao@exemplo.invalid');
        $terceiro = $this->usuario('ORGANIZACAO_RECEPTORA', 'terceiro-solicitacao@exemplo.invalid');
        $orgDoadora = $this->organizacao($doadora, 'Doadora solicitação', 'EMPRESA');
        $orgReceptor = $this->organizacao($receptor, 'Receptor solicitação', 'ONG');
        $this->organizacao($terceiro, 'Terceiro solicitação', 'ONG');

        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $orgDoadora->id, 'categoria_id' => 'cat-solicitacao',
            'titulo' => 'Doação solicitação', 'descricao' => 'Descrição', 'quantidade' => '10',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(), 'expira_em' => null, 'enviar_notificacao' => 0,
        ]);

        Sanctum::actingAs($receptor);
        $resposta = $this->postJson("/api/doacoes/{$doacaoId}/solicitacoes", [
            'quantidadeSolicitada' => 2,
            'mensagem' => 'Gostaríamos desta doação.',
        ]);
        $resposta->assertCreated();
        $solicitacaoId = $resposta->json('id');
        $this->assertDatabaseHas('historico_doacoes', [
            'doacao_id' => $doacaoId,
            'acao' => 'SOLICITACAO_CRIADA',
        ]);
        $this->assertDatabaseHas('notificacoes_internas', [
            'organizacao_id' => $orgDoadora->id,
            'doacao_id' => $doacaoId,
            'titulo' => 'Nova solicitação',
        ]);

        $this->getJson("/api/solicitacoes/{$solicitacaoId}/mensagens")->assertOk();
        $this->postJson("/api/solicitacoes/{$solicitacaoId}/mensagens", ['mensagem' => 'Mensagem autorizada'])->assertCreated();

        Sanctum::actingAs($terceiro);
        $this->getJson("/api/solicitacoes/{$solicitacaoId}/mensagens")->assertForbidden();
        $this->postJson("/api/solicitacoes/{$solicitacaoId}/mensagens", ['mensagem' => 'Mensagem indevida'])->assertForbidden();

        $this->assertDatabaseHas('mensagens_solicitacao', ['solicitacao_id' => $solicitacaoId, 'autor_usuario_id' => $receptor->id]);
        $this->assertDatabaseMissing('mensagens_solicitacao', ['mensagem' => 'Mensagem indevida']);
    }

    public function test_transicoes_validam_recebimento_capacidade_historico_e_notificacoes(): void
    {
        DB::table('categorias')->insert(['id' => 'cat-capacidade', 'nome' => 'Capacidade', 'descricao' => null, 'ativa' => 1]);
        $doadora = $this->usuario('EMPRESA_DOADORA', 'doadora-capacidade@exemplo.invalid');
        $receptorA = $this->usuario('ORGANIZACAO_RECEPTORA', 'receptor-a-capacidade@exemplo.invalid');
        $receptorB = $this->usuario('ORGANIZACAO_RECEPTORA', 'receptor-b-capacidade@exemplo.invalid');
        $orgDoadora = $this->organizacao($doadora, 'Doadora capacidade', 'EMPRESA');
        $orgReceptorA = $this->organizacao($receptorA, 'Receptor A capacidade', 'ONG');
        $orgReceptorB = $this->organizacao($receptorB, 'Receptor B capacidade', 'ONG');
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $orgDoadora->id, 'categoria_id' => 'cat-capacidade',
            'titulo' => 'Doação limitada', 'descricao' => 'Dez unidades disponíveis', 'quantidade' => '10 unidades',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(), 'expira_em' => null, 'enviar_notificacao' => 0,
        ]);

        Sanctum::actingAs($receptorA);
        $solicitacaoA = $this->postJson("/api/doacoes/{$doacaoId}/solicitacoes", ['quantidadeSolicitada' => 7])
            ->assertCreated()->json('id');
        $this->patchJson("/api/solicitacoes/{$solicitacaoA}/situacao", ['situacao' => 'RECEBIDA'])->assertStatus(400);

        Sanctum::actingAs($receptorB);
        $solicitacaoB = $this->postJson("/api/doacoes/{$doacaoId}/solicitacoes", ['quantidadeSolicitada' => 6])
            ->assertCreated()->json('id');

        Sanctum::actingAs($doadora);
        $this->patchJson("/api/solicitacoes/{$solicitacaoA}/situacao", ['situacao' => 'APROVADA'])
            ->assertOk()->assertJsonPath('situacao', 'APROVADA');
        $this->assertDatabaseHas('doacoes', ['id' => $doacaoId, 'situacao' => 'EM_NEGOCIACAO']);
        $this->patchJson("/api/solicitacoes/{$solicitacaoB}/situacao", ['situacao' => 'APROVADA'])->assertStatus(409);
        $this->assertDatabaseHas('solicitacoes', ['id' => $solicitacaoB, 'situacao' => 'PENDENTE']);

        Sanctum::actingAs($receptorA);
        $this->patchJson("/api/solicitacoes/{$solicitacaoA}/situacao", ['situacao' => 'RECEBIDA'])
            ->assertOk()->assertJsonPath('situacao', 'RECEBIDA');

        Sanctum::actingAs($receptorB);
        $this->patchJson("/api/solicitacoes/{$solicitacaoB}/situacao", ['situacao' => 'CANCELADA'])
            ->assertOk()->assertJsonPath('situacao', 'CANCELADA');

        Sanctum::actingAs($doadora);
        $this->patchJson("/api/solicitacoes/{$solicitacaoA}/situacao", ['situacao' => 'CONCLUIDA'])
            ->assertOk()->assertJsonPath('situacao', 'CONCLUIDA');
        $this->assertDatabaseHas('doacoes', ['id' => $doacaoId, 'situacao' => 'CONCLUIDA']);
        $this->assertDatabaseHas('historico_doacoes', ['doacao_id' => $doacaoId, 'acao' => 'SOLICITACAO_APROVADA']);
        $this->assertDatabaseHas('historico_doacoes', ['doacao_id' => $doacaoId, 'acao' => 'SOLICITACAO_RECEBIDA']);
        $this->assertDatabaseHas('historico_doacoes', ['doacao_id' => $doacaoId, 'acao' => 'SOLICITACAO_CONCLUIDA']);
        $this->assertDatabaseHas('notificacoes_internas', [
            'organizacao_id' => $orgReceptorA->id,
            'doacao_id' => $doacaoId,
            'titulo' => 'Atualização da solicitação',
        ]);
        $this->assertDatabaseHas('notificacoes_internas', ['organizacao_id' => $orgDoadora->id, 'titulo' => 'Atualização da solicitação']);
    }

    public function test_painel_resumo_retorna_contadores_da_organizacao_autenticada(): void
    {
        DB::table('categorias')->insert(['id' => 'cat-painel', 'nome' => 'Painel', 'descricao' => null, 'ativa' => 1]);
        $doadora = $this->usuario('EMPRESA_DOADORA', 'painel-doadora@exemplo.invalid');
        $receptor = $this->usuario('ORGANIZACAO_RECEPTORA', 'painel-receptor@exemplo.invalid');
        $semOrganizacao = $this->usuario('ORGANIZACAO_RECEPTORA', 'painel-sem-org@exemplo.invalid');
        $orgDoadora = $this->organizacao($doadora, 'Doadora painel', 'EMPRESA');
        $orgReceptor = $this->organizacao($receptor, 'Receptor painel', 'ONG');
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $orgDoadora->id, 'categoria_id' => 'cat-painel',
            'titulo' => 'Doação do painel', 'descricao' => 'Descrição', 'quantidade' => '10',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(), 'expira_em' => null, 'enviar_notificacao' => 0,
        ]);
        foreach (['APROVADA', 'PENDENTE'] as $situacao) {
            DB::table('solicitacoes')->insert([
                'id' => (string) Str::uuid(), 'doacao_id' => $doacaoId, 'solicitante_org_id' => $orgReceptor->id,
                'quantidade' => '1 unidade', 'situacao' => $situacao, 'criada_em' => now(),
            ]);
        }

        Sanctum::actingAs($doadora);
        $this->getJson('/api/painel/resumo')->assertOk()->assertExactJson([
            'publicadas' => 1, 'recebidas' => 2, 'realizadas' => 0, 'aprovadas' => 0,
            'recentes' => [], 'notificacoes' => 0,
        ]);

        Sanctum::actingAs($receptor);
        $this->getJson('/api/painel/resumo')->assertOk()->assertExactJson([
            'publicadas' => 0, 'recebidas' => 0, 'realizadas' => 2, 'aprovadas' => 1,
            'recentes' => [], 'notificacoes' => 0,
        ]);

        Sanctum::actingAs($semOrganizacao);
        $this->getJson('/api/painel/resumo')->assertOk()->assertExactJson([
            'publicadas' => 0, 'recebidas' => 0, 'realizadas' => 0, 'aprovadas' => 0,
            'recentes' => [], 'notificacoes' => 0,
        ]);

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/painel/resumo')->assertUnauthorized();
    }

    private function usuario(string $perfil, string $email): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => $perfil, 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }

    private function organizacao(Usuario $usuario, string $nome, string $tipo): Organizacao
    {
        return Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $usuario->id,
            'tipo' => $tipo, 'razao_social' => $nome, 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
    }
}
