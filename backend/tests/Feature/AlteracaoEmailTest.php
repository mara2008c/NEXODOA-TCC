<?php

namespace Tests\Feature;

use App\Mail\ConfirmarAlteracaoEmailMailable;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AlteracaoEmailTest extends TestCase
{
    use RefreshDatabase;

    public function test_alteracao_exige_senha_envia_link_e_revoga_sessoes_apos_confirmacao(): void
    {
        $usuario = $this->usuario('atual@exemplo.invalid');
        $tokenSessao = $usuario->createToken('dispositivo')->plainTextToken;
        Sanctum::actingAs($usuario);
        Mail::fake();
        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => 'smtp.test',
            'mail.mailers.smtp.username' => 'usuario-teste',
            'mail.mailers.smtp.password' => 'senha-teste',
            'mail.from.address' => 'noreply@exemplo.invalid',
        ]);

        $this->postJson('/api/usuarios/me/alteracao-email', [
            'email' => 'novo@exemplo.invalid', 'senha' => 'senha-incorreta',
        ])->assertUnauthorized()->assertJsonPath('codigo', 'REAUTENTICACAO_NECESSARIA');
        $this->postJson('/api/usuarios/me/alteracao-email', [
            'email' => 'novo@exemplo.invalid', 'senha' => 'senha-original-segura',
        ])->assertAccepted();

        $this->assertDatabaseHas('usuarios', ['id' => $usuario->id, 'email' => 'atual@exemplo.invalid']);
        Mail::assertSent(ConfirmarAlteracaoEmailMailable::class, fn ($mail) => $mail->hasTo('novo@exemplo.invalid'));
        $email = Mail::sent(ConfirmarAlteracaoEmailMailable::class)[0];
        $this->assertDatabaseHas('tokens_alteracao_email', [
            'usuario_id' => $usuario->id,
            'token_hash' => hash('sha256', $email->token),
        ]);

        $this->postJson('/api/auth/confirmar-alteracao-email', ['token' => $email->token])
            ->assertOk()->assertJsonPath('mensagem', 'O e-mail foi alterado e confirmado. Entre novamente com o novo endereço.');
        $this->assertDatabaseHas('usuarios', ['id' => $usuario->id, 'email' => 'novo@exemplo.invalid', 'email_verificado' => 1]);
        $this->assertDatabaseMissing('tokens_alteracao_email', ['usuario_id' => $usuario->id]);
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->postJson('/api/auth/confirmar-alteracao-email', ['token' => $email->token])->assertBadRequest();
        $this->assertNotEmpty($tokenSessao);
    }

    public function test_email_duplicado_e_smtp_indisponivel_nao_alteram_a_conta(): void
    {
        $usuario = $this->usuario('atual@exemplo.invalid');
        $this->usuario('ocupado@exemplo.invalid');
        Sanctum::actingAs($usuario);

        $this->postJson('/api/usuarios/me/alteracao-email', [
            'email' => 'ocupado@exemplo.invalid', 'senha' => 'senha-original-segura',
        ])->assertConflict();
        $this->postJson('/api/usuarios/me/alteracao-email', [
            'email' => 'novo@exemplo.invalid', 'senha' => 'senha-original-segura',
        ])->assertStatus(503)->assertJsonPath('codigo', 'EMAIL_NAO_CONFIGURADO');

        $this->assertDatabaseHas('usuarios', ['id' => $usuario->id, 'email' => 'atual@exemplo.invalid']);
        $this->assertDatabaseCount('tokens_alteracao_email', 0);
    }

    public function test_token_expirado_nao_altera_o_endereco(): void
    {
        $usuario = $this->usuario('atual@exemplo.invalid');
        $token = Str::random(64);
        \Illuminate\Support\Facades\DB::table('tokens_alteracao_email')->insert([
            'token_hash' => hash('sha256', $token), 'usuario_id' => $usuario->id,
            'novo_email' => 'novo@exemplo.invalid', 'expira_em' => now()->subSecond(), 'criado_em' => now()->subHour(),
        ]);

        $this->postJson('/api/auth/confirmar-alteracao-email', ['token' => $token])->assertBadRequest();
        $this->assertDatabaseHas('usuarios', ['id' => $usuario->id, 'email' => 'atual@exemplo.invalid']);
        $this->assertDatabaseMissing('tokens_alteracao_email', ['usuario_id' => $usuario->id]);
    }

    private function usuario(string $email): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => Hash::make('senha-original-segura'), 'perfil' => 'ORGANIZACAO_RECEPTORA',
            'telefone' => '', 'foto' => null, 'email_verificado' => true,
            'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }
}