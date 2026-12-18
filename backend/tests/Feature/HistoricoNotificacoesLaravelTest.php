<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class HistoricoNotificacoesLaravelTest extends TestCase
{
    use RefreshDatabase;

    public function test_historico_retorna_apenas_emails_da_organizacao_autenticada(): void
    {
        [$usuarioA, $organizacaoA, $doacaoA] = $this->organizacaoComDoacao('a@exemplo.invalid');
        [, $organizacaoB, $doacaoB] = $this->organizacaoComDoacao('b@exemplo.invalid');
        $emailId = $this->notificacao($organizacaoA->id, $doacaoA, 'EMAIL');
        $this->notificacao($organizacaoA->id, $doacaoA, 'WHATSAPP');
        $this->notificacao($organizacaoB->id, $doacaoB, 'EMAIL');
        Sanctum::actingAs($usuarioA);

        $this->getJson('/api/notificacoes')->assertOk()->assertJsonCount(1)
            ->assertJsonPath('0.id', $emailId)
            ->assertJsonPath('0.donation.id', $doacaoA)
            ->assertJsonPath('0.donation.category.nome', 'Histórico a');
    }

    private function organizacaoComDoacao(string $email): array
    {
        $usuario = Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => 'ORGANIZACAO_RECEPTORA', 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $usuario->id,
            'tipo' => 'ONG', 'razao_social' => 'ONG teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
        $categoriaId = (string) Str::uuid();
        $nomeCategoria = 'Histórico ' . substr($email, 0, 1);
        DB::table('categorias')->insert(['id' => $categoriaId, 'nome' => $nomeCategoria, 'ativa' => true]);
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $organizacao->id, 'categoria_id' => $categoriaId,
            'titulo' => 'Doação notificada', 'descricao' => 'Descrição', 'quantidade' => '1 unidade',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'DISPONIVEL',
            'publicada_em' => now(),
        ]);

        return [$usuario, $organizacao, $doacaoId, $nomeCategoria];
    }

    private function notificacao(string $organizacaoId, string $doacaoId, string $canal): string
    {
        $id = (string) Str::uuid();
        DB::table('notificacoes')->insert([
            'id' => $id, 'organizacao_id' => $organizacaoId, 'doacao_id' => $doacaoId,
            'destinatario_email' => 'destino@exemplo.invalid', 'tentativa' => 1, 'resultado' => 'SUCESSO',
            'erro' => null, 'criado_em' => now(), 'canal' => $canal,
        ]);

        return $id;
    }
}