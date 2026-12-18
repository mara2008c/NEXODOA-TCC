<?php

namespace Tests\Feature;

use App\Mail\RecuperarSenhaMailable;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

class RecuperacaoSenhaLaravelTest extends TestCase
{
    use RefreshDatabase;

    public function test_recuperacao_envia_link_sem_expor_token_e_redime_uma_unica_vez(): void
    {
        config([
            'app.frontend_url' => 'http://127.0.0.1:4301',
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => 'smtp.example.invalid',
            'mail.mailers.smtp.username' => 'usuario-teste',
            'mail.mailers.smtp.password' => 'senha-teste',
            'mail.from.address' => 'noreply@example.invalid',
        ]);
        Mail::fake();
        $usuario = $this->usuario('recuperacao@exemplo.invalid');
        $usuario->createToken('token-anterior');

        $resposta = $this->postJson('/api/auth/solicitar-recuperacao', ['email' => $usuario->email])
            ->assertOk()
            ->assertJsonMissingPath('token');
        $this->assertStringContainsString('Se a conta existir', $resposta->json('mensagem'));

        Mail::assertSent(RecuperarSenhaMailable::class, function (RecuperarSenhaMailable $email) use ($usuario, &$token): bool {
            $token = $email->token;
            $this->assertSame($usuario->nome, $email->nome);
            $this->assertStringContainsString('http://127.0.0.1:4301/redefinir-senha?token=', $email->render());
            return strlen($token) === 64;
        });
        $hash = hash('sha256', $token);
        $this->assertDatabaseHas('tokens_recuperacao', ['token_hash' => $hash, 'usuario_id' => $usuario->id, 'usado_em' => null]);
        $this->assertDatabaseMissing('tokens_recuperacao', ['token_hash' => $token]);

        $this->postJson('/api/auth/redefinir-senha', ['token' => $token, 'senha' => 'senha-nova-segura'])
            ->assertOk();
        $this->assertDatabaseHas('tokens_recuperacao', ['token_hash' => $hash]);
        $this->assertNotNull(DB::table('tokens_recuperacao')->where('token_hash', $hash)->value('usado_em'));
        $this->assertTrue(Hash::check('senha-nova-segura', $usuario->fresh()->senha_hash));
        $this->assertDatabaseCount('personal_access_tokens', 0);

        $this->postJson('/api/auth/redefinir-senha', ['token' => $token, 'senha' => 'outra-senha-segura'])
            ->assertStatus(400);
        $this->assertTrue(Hash::check('senha-nova-segura', $usuario->fresh()->senha_hash));
    }

    public function test_token_expirado_e_token_de_conta_inexistente_nao_alteram_senha(): void
    {
        $usuario = $this->usuario('expirado@exemplo.invalid');
        $token = Str::random(64);
        $hash = hash('sha256', $token);
        DB::table('tokens_recuperacao')->insert([
            'token_hash' => $hash, 'usuario_id' => $usuario->id,
            'expira_em' => now()->subMinute(), 'usado_em' => null,
        ]);

        $this->postJson('/api/auth/redefinir-senha', ['token' => $token, 'senha' => 'senha-nova-segura'])
            ->assertStatus(400);
        $this->assertTrue(Hash::check('senha-original-segura', $usuario->fresh()->senha_hash));

        config(['mail.default' => 'log']);
        Mail::fake();
        $this->postJson('/api/auth/solicitar-recuperacao', ['email' => 'inexistente@exemplo.invalid'])
            ->assertOk()
            ->assertJsonMissingPath('token');
        Mail::assertNothingSent();
        $this->assertDatabaseCount('tokens_recuperacao', 1);
    }

    public function test_falha_smtp_remove_token_e_nao_confirma_entrega(): void
    {
        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => 'smtp.example.invalid',
            'mail.mailers.smtp.username' => 'usuario-teste',
            'mail.mailers.smtp.password' => 'senha-teste',
            'mail.from.address' => 'noreply@example.invalid',
        ]);
        $usuario = $this->usuario('falha-recuperacao@exemplo.invalid');
        Mail::shouldReceive('to')
            ->once()
            ->with($usuario->email)
            ->andThrow(new \RuntimeException('Falha simulada do SMTP.'));

        $resposta = $this->postJson('/api/auth/solicitar-recuperacao', ['email' => $usuario->email])
            ->assertOk()
            ->assertJsonMissingPath('token');

        $this->assertStringContainsString('Se a conta existir', $resposta->json('mensagem'));
        $this->assertStringContainsString('A entrega depende', $resposta->json('mensagem'));
        $this->assertDatabaseCount('tokens_recuperacao', 0);
    }

    private function usuario(string $email): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Pessoa teste', 'email' => $email,
            'senha_hash' => Hash::make('senha-original-segura'), 'perfil' => 'EMPRESA_DOADORA',
            'telefone' => '', 'foto' => null, 'email_verificado' => true, 'bloqueado' => false,
            'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }
}