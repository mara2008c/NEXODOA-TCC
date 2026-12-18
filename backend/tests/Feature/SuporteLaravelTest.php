<?php

namespace Tests\Feature;

use App\Mail\SuporteMailable;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class SuporteLaravelTest extends TestCase
{
    use RefreshDatabase;

    public function test_suporte_recusa_sem_configuracao_e_valida_a_solicitacao(): void
    {
        Sanctum::actingAs($this->usuario());

        $this->postJson('/api/suporte', ['assunto' => 'Ajuda', 'descricao' => str_repeat('a', 20)])
            ->assertStatus(503)->assertJsonPath('codigo', 'SUPORTE_NAO_CONFIGURADO');
        $this->postJson('/api/suporte', ['assunto' => 'abc', 'descricao' => 'curta'])->assertBadRequest();
    }

    public function test_suporte_envia_apenas_com_configuracao_explicita_e_mail_falso(): void
    {
        Sanctum::actingAs($this->usuario());
        Mail::fake();
        config([
            'services.support.email' => 'suporte@exemplo.invalid',
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => 'smtp.test',
            'mail.mailers.smtp.username' => 'usuario-teste',
            'mail.mailers.smtp.password' => 'senha-teste',
            'mail.from.address' => 'noreply@exemplo.invalid',
        ]);

        $this->postJson('/api/suporte', [
            'assunto' => "Pedido\n de ajuda", 'descricao' => 'Descrição detalhada da solicitação de teste.',
        ])->assertAccepted();
        Mail::assertSent(SuporteMailable::class, fn ($mail) => $mail->hasTo('suporte@exemplo.invalid'));
    }

    private function usuario(): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => 'suporte@exemplo.invalid',
            'senha_hash' => 'hash-teste', 'perfil' => 'ORGANIZACAO_RECEPTORA', 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }
}