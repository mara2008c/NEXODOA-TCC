<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class IsolamentoOrganizacoesTest extends TestCase
{
    use RefreshDatabase;

    public function test_catalogo_publico_mostra_detalhe_apenas_em_situacoes_publicas(): void
    {
        $categoriaId = 'cat-auditoria';
        DB::table('categorias')->insert(['id' => $categoriaId, 'nome' => 'Categoria auditoria', 'descricao' => null, 'ativa' => 1]);
        $doadora = $this->usuario('EMPRESA_DOADORA', 'doadora-auditoria@exemplo.invalid', true);
        $organizacao = $this->organizacao($doadora, 'Doadora auditoria');

        $publica = $this->doacao($organizacao->id, $categoriaId, 'DISPONIVEL');
        $cancelada = $this->doacao($organizacao->id, $categoriaId, 'CANCELADA');

        $this->getJson("/api/doacoes/{$publica}")->assertOk();
        $this->getJson("/api/doacoes/{$cancelada}")->assertNotFound();
    }

    public function test_receptor_acessa_apenas_interesses_preferencias_e_historico_proprios(): void
    {
        $categoriaId = 'cat-auditoria-2';
        DB::table('categorias')->insert(['id' => $categoriaId, 'nome' => 'Categoria auditoria 2', 'descricao' => null, 'ativa' => 1]);

        $receptorA = $this->usuario('ORGANIZACAO_RECEPTORA', 'receptor-a@exemplo.invalid', true);
        $receptorB = $this->usuario('ORGANIZACAO_RECEPTORA', 'receptor-b@exemplo.invalid', true);
        $orgA = $this->organizacao($receptorA, 'Receptor A');
        $orgB = $this->organizacao($receptorB, 'Receptor B');

        DB::table('interesses')->insert([
            ['organizacao_id' => $orgA->id, 'categoria_id' => $categoriaId],
        ]);
        DB::table('preferencias_notificacao')->insert([
            'organizacao_id' => $orgA->id,
            'ativo' => 1,
            'email_ativo' => 1,
            'interna_ativa' => 1,
            'whatsapp_ativo' => 0,
            'whatsapp_consentimento' => 0,
            'whatsapp_numero' => '',
        ]);
        DB::table('notificacoes')->insert([
            'id' => 'notificacao-a',
            'organizacao_id' => $orgA->id,
            'doacao_id' => null,
            'destinatario_email' => 'receptor-a@exemplo.invalid',
            'tentativa' => 1,
            'resultado' => 'PENDENTE',
            'erro' => null,
            'criado_em' => now(),
            'canal' => 'EMAIL',
        ]);
        DB::table('notificacoes')->insert([
            'id' => 'notificacao-b',
            'organizacao_id' => $orgB->id,
            'doacao_id' => null,
            'destinatario_email' => 'receptor-b@exemplo.invalid',
            'tentativa' => 1,
            'resultado' => 'PENDENTE',
            'erro' => null,
            'criado_em' => now(),
            'canal' => 'EMAIL',
        ]);

        Sanctum::actingAs($receptorA);
        $interesses = $this->getJson('/api/empresas/meus-interesses')->assertOk();
        $this->assertCount(1, $interesses->json());
        $this->assertSame($categoriaId, $interesses->json('0.id'));

        $preferencias = $this->getJson('/api/empresas/preferencias-notificacao')->assertOk();
        $this->assertSame($orgA->id, $preferencias->json('organizacao_id'));

        $historico = $this->getJson('/api/empresas/notificacoes/historico')->assertOk();
        $this->assertCount(1, $historico->json());
        $this->assertSame('notificacao-a', $historico->json('0.id'));
    }

    public function test_publicacao_usa_organizacao_do_usuario_e_nao_id_recebido(): void
    {
        DB::table('categorias')->insert(['id' => 'cat-auditoria-3', 'nome' => 'Categoria auditoria 3', 'descricao' => null, 'ativa' => 1]);
        $doadoraA = $this->usuario('EMPRESA_DOADORA', 'doadora-a@exemplo.invalid', true);
        $doadoraB = $this->usuario('EMPRESA_DOADORA', 'doadora-b@exemplo.invalid', true);
        $orgA = $this->organizacao($doadoraA, 'Doadora A');
        $this->organizacao($doadoraB, 'Doadora B');

        Sanctum::actingAs($doadoraA);
        $resposta = $this->postJson('/api/doacoes', [
            'organizacaoId' => 'ID_MANUAL_OUTRA_ORGANIZACAO',
            'titulo' => 'Doação auditoria',
            'descricao' => 'Descrição da doação de auditoria.',
            'categoriaId' => 'cat-auditoria-3',
            'quantidade' => '1 unidade',
            'conservacao' => 'NOVO',
            'cidade' => 'Recife',
            'estado' => 'PE',
            'enviarNotificacao' => false,
        ]);

        $resposta->assertCreated();
        $this->assertDatabaseHas('doacoes', ['id' => $resposta->json('id'), 'organizacao_id' => $orgA->id]);
    }

    private function usuario(string $perfil, string $email, bool $verificado): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(),
            'nome' => 'Usuário auditoria',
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

    private function doacao(string $organizacaoId, string $categoriaId, string $situacao): string
    {
        $id = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $id,
            'organizacao_id' => $organizacaoId,
            'categoria_id' => $categoriaId,
            'titulo' => 'Doação ' . $situacao,
            'descricao' => 'Descrição auditoria.',
            'quantidade' => '1 unidade',
            'conservacao' => 'NOVO',
            'cidade' => 'Recife',
            'estado' => 'PE',
            'situacao' => $situacao,
            'publicada_em' => now(),
            'expira_em' => null,
            'enviar_notificacao' => 0,
        ]);
        return $id;
    }
}
