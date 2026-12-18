<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use App\Mail\CodigoVerificacaoMailable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Tests\TestCase;

class AutenticacaoLaravelTest extends TestCase
{
    use RefreshDatabase;

    public function test_cadastro_valido_fica_pendente_ate_confirmar_codigo(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();

        $resposta = $this->postJson('/api/auth/cadastrar', [
            'tipo' => 'ORGANIZACAO_RECEPTORA',
            'email' => 'Receptora@Exemplo.invalid',
            'senha' => 'SenhaSegura123',
            'telefone' => '81999999999',
            'aceitouTermos' => true,
            'nome' => 'Responsável teste',
            'razaoSocial' => 'ONG teste',
            'cnpj' => '00.000.000/0001-00',
        ]);

        $resposta->assertCreated()
            ->assertJsonPath('email', 'receptora@exemplo.invalid')
            ->assertJsonMissingPath('verificacaoEmailEnviada')
            ->assertJsonMissingPath('codigo');
        $this->assertDatabaseMissing('usuarios', ['email' => 'receptora@exemplo.invalid']);
        $pendencia = DB::table('cadastros_pendentes')->where('email', 'receptora@exemplo.invalid')->first();
        $this->assertNotNull($pendencia);
        $this->assertTrue(Hash::check('SenhaSegura123', $pendencia->senha_hash));
        $this->assertSame(64, strlen($pendencia->codigo_hash));
        $this->postJson('/api/auth/entrar', [
            'email' => 'receptora@exemplo.invalid',
            'senha' => 'SenhaSegura123',
        ])->assertForbidden()->assertJsonPath('codigo', 'CADASTRO_AGUARDANDO_CONFIRMACAO');

        $email = Mail::sent(CodigoVerificacaoMailable::class)[0];
        $this->assertSame(6, strlen($email->codigo));
        $this->postJson('/api/auth/verificar-email', [
            'email' => 'receptora@exemplo.invalid',
            'codigo' => $email->codigo,
        ])->assertOk()->assertJsonStructure(['usuario', 'token']);

        $usuario = Usuario::where('email', 'receptora@exemplo.invalid')->firstOrFail();
        $this->assertTrue($usuario->email_verificado);
        $this->assertDatabaseHas('organizacoes', ['usuario_id' => $usuario->id, 'razao_social' => 'ONG teste']);
        $this->assertDatabaseMissing('cadastros_pendentes', ['email' => 'receptora@exemplo.invalid', 'codigo_hash' => null]);
        $this->postJson('/api/auth/entrar', [
            'email' => 'receptora@exemplo.invalid',
            'senha' => 'SenhaSegura123',
        ])->assertOk()->assertJsonStructure(['usuario', 'token']);
        $this->postJson('/api/auth/verificar-email', [
            'email' => 'receptora@exemplo.invalid',
            'codigo' => $email->codigo,
        ])->assertUnprocessable()->assertJsonPath('codigo', 'CODIGO_UTILIZADO');
    }

    public function test_cadastro_rejeita_email_duplicado_e_campos_obrigatorios(): void
    {
        $this->criarUsuario('EMPRESA_DOADORA', 'duplicado@exemplo.invalid', true);

        $this->postJson('/api/auth/cadastrar', [
            'tipo' => 'EMPRESA_DOADORA',
            'email' => 'duplicado@exemplo.invalid',
            'senha' => 'SenhaSegura123',
            'aceitouTermos' => true,
        ])->assertCreated()
            ->assertJsonPath('mensagem', 'Solicitação recebida. Se a confirmação puder ser enviada, você receberá um código por e-mail.');

        $this->postJson('/api/auth/cadastrar', [
            'tipo' => 'EMPRESA_DOADORA',
            'email' => 'invalido',
            'senha' => '123',
        ])->assertUnprocessable();
    }

    public function test_cadastro_repetido_respeita_cooldown_e_preserva_a_primeira_credencial_pendente(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();
        $dados = [
            'tipo' => 'ORGANIZACAO_RECEPTORA',
            'email' => 'cooldown@exemplo.invalid',
            'senha' => 'SenhaOriginal123',
            'telefone' => '81999999999',
            'aceitouTermos' => true,
            'nome' => 'ONG cooldown',
        ];

        $this->postJson('/api/auth/cadastrar', $dados)->assertCreated();
        $pendenciaAntes = DB::table('cadastros_pendentes')->where('email', $dados['email'])->first();

        $dados['senha'] = 'SenhaAlterada123';
        $this->postJson('/api/auth/cadastrar', $dados)->assertCreated();

        $pendenciaDepois = DB::table('cadastros_pendentes')->where('email', $dados['email'])->first();
        $this->assertSame($pendenciaAntes->codigo_hash, $pendenciaDepois->codigo_hash);
        $this->assertSame($pendenciaAntes->senha_hash, $pendenciaDepois->senha_hash);
        $this->assertCount(1, Mail::sent(CodigoVerificacaoMailable::class));
    }

    public function test_login_sessao_token_sanctum_logout_e_rejeicoes(): void
    {
        $usuario = $this->criarUsuario('EMPRESA_DOADORA', 'login@exemplo.invalid', true);
        $usuario->update(['senha_hash' => Hash::make('SenhaSegura123')]);

        $senhaIncorreta = $this->postJson('/api/auth/entrar', ['email' => $usuario->email, 'senha' => 'incorreta']);
        $senhaIncorreta->assertUnauthorized();

        $login = $this->postJson('/api/auth/entrar', ['email' => $usuario->email, 'senha' => 'SenhaSegura123']);
        $login->assertOk()->assertJsonStructure(['usuario', 'token']);
        $token = $login->json('token');
        $this->assertIsString($token);

        $this->withToken($token)->getJson('/api/auth/sessao')->assertOk()->assertJsonPath('usuario.email', $usuario->email);
        $this->withToken($token)->postJson('/api/auth/sair')->assertOk();
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/auth/sessao')->assertUnauthorized();

        $usuarioNaoConfirmado = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'nao-confirmado@exemplo.invalid', false);
        $usuarioNaoConfirmado->update(['senha_hash' => Hash::make('SenhaSegura123')]);
        $this->postJson('/api/auth/entrar', ['email' => $usuarioNaoConfirmado->email, 'senha' => 'SenhaSegura123'])
            ->assertUnauthorized();

        $bloqueado = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'bloqueado@exemplo.invalid', true);
        $bloqueado->update(['senha_hash' => Hash::make('SenhaSegura123'), 'bloqueado' => true]);
        $this->postJson('/api/auth/entrar', ['email' => $bloqueado->email, 'senha' => 'SenhaSegura123'])
            ->assertUnauthorized();
    }

    public function test_demo_permanece_desabilitada_no_laravel_sem_criar_contas(): void
    {
        $this->getJson('/api/auth/demo')->assertOk()->assertJsonPath('habilitado', false);
        $this->postJson('/api/auth/demo', ['perfil' => 'ORGANIZACAO_RECEPTORA'])
            ->assertNotFound()
            ->assertJsonPath('mensagem', 'A demonstração não está habilitada neste ambiente.');
        $this->assertDatabaseCount('usuarios', 0);
    }

    public function test_token_existente_nao_autoriza_conta_bloqueada_ou_nao_confirmada(): void
    {
        $bloqueado = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'token-bloqueado@exemplo.invalid', true);
        $tokenBloqueado = $bloqueado->createToken('teste-bloqueado')->plainTextToken;
        $bloqueado->update(['bloqueado' => true]);
        $this->app['auth']->forgetGuards();
        $this->withToken($tokenBloqueado)->getJson('/api/auth/sessao')->assertStatus(401);

        $naoConfirmado = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'token-nao-confirmado@exemplo.invalid', false);
        $tokenNaoConfirmado = $naoConfirmado->createToken('teste-nao-confirmado')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->withToken($tokenNaoConfirmado)->getJson('/api/auth/sessao')->assertStatus(401);
    }

    public function test_confirmacao_codigo_valido_incorreto_expirado_consumido_e_reenvio(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();

        $usuario = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'codigo@exemplo.invalid', false);
        DB::table('tokens_verificacao_email')->insert([
            'token_hash' => hash('sha256', '123456'),
            'usuario_id' => $usuario->id,
            'expira_em' => now()->addHour(),
            'usado_em' => null,
            'criado_em' => now()->subMinutes(2),
        ]);

        $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => '654321'])
            ->assertUnprocessable();
        $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => '123456'])
            ->assertOk();
        $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => '123456'])
            ->assertUnprocessable();

        $usuarioExpirado = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'expirado@exemplo.invalid', false);
        DB::table('tokens_verificacao_email')->insert([
            'token_hash' => hash('sha256', '234567'),
            'usuario_id' => $usuarioExpirado->id,
            'expira_em' => now()->subMinute(),
            'usado_em' => null,
            'criado_em' => now()->subMinutes(5),
        ]);
        $this->postJson('/api/auth/verificar-email', ['email' => $usuarioExpirado->email, 'codigo' => '234567'])
            ->assertUnprocessable();

        $usuarioReenvio = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'reenvio@exemplo.invalid', false);
        DB::table('tokens_verificacao_email')->insert([
            'token_hash' => hash('sha256', '345678'),
            'usuario_id' => $usuarioReenvio->id,
            'expira_em' => now()->addHour(),
            'usado_em' => null,
            'criado_em' => now(),
        ]);
        $this->postJson('/api/auth/reenviar-verificacao', ['email' => $usuarioReenvio->email])
            ->assertOk()->assertJsonMissingPath('codigo');
        Mail::assertNothingSent();

        DB::table('tokens_verificacao_email')->where('usuario_id', $usuarioReenvio->id)->update(['criado_em' => now()->subMinutes(2)]);
        RateLimiter::clear('email-verificacao-reenvio:intervalo:' . hash('sha256', $usuarioReenvio->email));
        $this->postJson('/api/auth/reenviar-verificacao', ['email' => $usuarioReenvio->email])
            ->assertOk();
    }

    public function test_cadastro_emite_codigo_cifrado_e_nao_o_retorna_na_resposta(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();

        $this->postJson('/api/auth/cadastrar', [
            'tipo' => 'EMPRESA_DOADORA',
            'email' => 'cadastro@exemplo.invalid',
            'senha' => 'SenhaSegura123',
            'telefone' => '81999999999',
            'aceitouTermos' => true,
            'razaoSocial' => 'Empresa teste',
            'responsavel' => 'Pessoa responsável',
            'cnpj' => '00.000.000/0001-00',
        ])->assertCreated()
            ->assertJsonPath('email', 'cadastro@exemplo.invalid')
            ->assertJsonMissingPath('codigo');

        $this->assertDatabaseMissing('usuarios', ['email' => 'cadastro@exemplo.invalid']);
        $pendencia = DB::table('cadastros_pendentes')->where('email', 'cadastro@exemplo.invalid')->first();
        $this->assertNotNull($pendencia);
        $this->assertTrue(Hash::check('SenhaSegura123', $pendencia->senha_hash));
        $this->assertSame(64, strlen($pendencia->codigo_hash));
        $email = Mail::sent(CodigoVerificacaoMailable::class)[0];
        $this->assertSame($this->hashCodigo($email->codigo), $pendencia->codigo_hash);
        Mail::assertSent(CodigoVerificacaoMailable::class, fn (CodigoVerificacaoMailable $mail): bool =>
            $mail->hasTo('cadastro@exemplo.invalid') && strlen($mail->codigo) === 6
        );
    }

    public function test_reenvio_reutiliza_codigo_ativo_e_mantem_destinatario(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();
        $usuario = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'reutilizar@exemplo.invalid', false);
        $this->inserirTokenVerificacao($usuario, '345678', now()->addHour(), now()->subMinutes(2));

        $this->postJson('/api/auth/reenviar-verificacao', ['email' => $usuario->email])
            ->assertOk()
            ->assertJsonMissingPath('codigo');

        $token = DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->first();
        $codigoNovo = Crypt::decryptString($token->token_cifrado);
        $this->assertNotSame('345678', $codigoNovo);
        $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => '345678'])
            ->assertUnprocessable()
            ->assertJsonPath('codigo', 'CODIGO_INVALIDO');
        Mail::assertSent(CodigoVerificacaoMailable::class, fn (CodigoVerificacaoMailable $mail): bool =>
            $mail->hasTo($usuario->email) && $mail->codigo === $codigoNovo
        );
    }

    public function test_reenvio_renova_codigo_expirado_e_invalida_o_anterior(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();
        $usuario = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'renovar@exemplo.invalid', false);
        $this->inserirTokenVerificacao($usuario, '456789', now()->subMinute(), now()->subMinutes(2));

        $this->postJson('/api/auth/reenviar-verificacao', ['email' => $usuario->email])
            ->assertOk()
            ->assertJsonMissingPath('codigoRenovado');

        $token = DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->first();
        $codigoNovo = Crypt::decryptString($token->token_cifrado);
        $this->assertNotSame('456789', $codigoNovo);
        $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => '456789'])
            ->assertUnprocessable()
            ->assertJsonPath('codigo', 'CODIGO_INVALIDO');
        $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => $codigoNovo])->assertOk();
        Mail::assertSent(CodigoVerificacaoMailable::class, fn (CodigoVerificacaoMailable $mail): bool =>
            $mail->hasTo($usuario->email) && $mail->codigo === $codigoNovo
        );
    }

    public function test_edicao_do_cadastro_pendente_troca_email_e_invalida_codigo_anterior(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();
        $usuario = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'antigo@exemplo.invalid', false);
        $this->inserirTokenVerificacao($usuario, '567890', now()->addHour(), now()->subMinutes(2));

        $this->postJson('/api/auth/atualizar-cadastro-pendente', [
            'emailAtual' => $usuario->email,
            'email' => 'novo@exemplo.invalid',
            'senha' => 'SenhaSegura123',
            'tipo' => 'ORGANIZACAO_RECEPTORA',
            'telefone' => '81988887777',
            'aceitouTermos' => true,
            'nome' => 'ONG atualizada',
            'razaoSocial' => 'ONG atualizada',
            'cnpj' => '11.111.111/0001-11',
        ])->assertOk()
            ->assertJsonPath('emailAlterado', true)
            ->assertJsonPath('usuario.email', 'novo@exemplo.invalid')
            ->assertJsonPath('verificacaoEmailEnviada', true);

        $usuario->refresh();
        $this->assertSame('novo@exemplo.invalid', $usuario->email);
        $this->assertFalse($usuario->email_verificado);
        $this->assertSame('81988887777', $usuario->telefone);
        $this->assertDatabaseMissing('tokens_verificacao_email', ['token_hash' => $this->hashCodigo('567890')]);
        $this->postJson('/api/auth/verificar-email', ['email' => 'antigo@exemplo.invalid', 'codigo' => '567890'])
            ->assertUnprocessable();
        $codigoNovo = Crypt::decryptString(DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->value('token_cifrado'));
        $this->postJson('/api/auth/verificar-email', ['email' => 'novo@exemplo.invalid', 'codigo' => $codigoNovo])->assertOk();
        Mail::assertSent(CodigoVerificacaoMailable::class, fn (CodigoVerificacaoMailable $mail): bool =>
            $mail->hasTo('novo@exemplo.invalid') && $mail->codigo === $codigoNovo
        );
    }

    public function test_limite_de_tentativas_nao_apaga_o_cadastro_pendente(): void
    {
        $usuario = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'tentativas@exemplo.invalid', false);
        $this->inserirTokenVerificacao($usuario, '678901', now()->addHour(), now()->subMinutes(2));

        for ($tentativa = 0; $tentativa < 12; $tentativa++) {
            $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => '000000'])
                ->assertUnprocessable();
        }
        $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => '000000'])
            ->assertTooManyRequests()
            ->assertJsonPath('codigo', 'LIMITE_TENTATIVAS');

        $this->assertDatabaseHas('usuarios', ['id' => $usuario->id, 'email_verificado' => false]);
        $this->assertDatabaseHas('tokens_verificacao_email', ['usuario_id' => $usuario->id]);
    }

    public function test_falha_temporaria_de_email_preserva_codigo_ativo_sem_expor_codigo(): void
    {
        config(['mail.default' => 'smtp']);
        $usuario = $this->criarUsuario('ORGANIZACAO_RECEPTORA', 'falha-email@exemplo.invalid', false);
        $this->inserirTokenVerificacao($usuario, '789012', now()->addHour(), now()->subMinutes(2));
        Mail::shouldReceive('to')
            ->once()
            ->with($usuario->email)
            ->andThrow(new \RuntimeException('Temporary transport failure'));

        $this->postJson('/api/auth/reenviar-verificacao', ['email' => $usuario->email])
            ->assertOk()
            ->assertJsonMissingPath('codigoVerificacao');

        $token = DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->first();
        $codigoNovo = Crypt::decryptString($token->token_cifrado);
        $this->assertNotSame('789012', $codigoNovo);
        $this->postJson('/api/auth/verificar-email', ['email' => $usuario->email, 'codigo' => '789012'])
            ->assertUnprocessable();
        $this->assertFalse($usuario->fresh()->email_verificado);
    }

    public function test_codigo_pendente_expira_e_reenvio_invalida_o_codigo_anterior(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();

        $this->postJson('/api/auth/cadastrar', [
            'tipo' => 'ORGANIZACAO_RECEPTORA',
            'email' => 'expiracao-pendente@exemplo.invalid',
            'senha' => 'SenhaSegura123',
            'telefone' => '81999999999',
            'aceitouTermos' => true,
            'nome' => 'ONG pendente',
        ])->assertCreated();
        $codigoAnterior = Mail::sent(CodigoVerificacaoMailable::class)[0]->codigo;

        $this->travel(11)->minutes();
        $this->postJson('/api/auth/verificar-email', [
            'email' => 'expiracao-pendente@exemplo.invalid',
            'codigo' => $codigoAnterior,
        ])->assertUnprocessable()->assertJsonPath('codigo', 'CODIGO_EXPIRADO');
        $this->assertDatabaseMissing('usuarios', ['email' => 'expiracao-pendente@exemplo.invalid']);

        $this->postJson('/api/auth/reenviar-verificacao', ['email' => 'expiracao-pendente@exemplo.invalid'])
            ->assertOk();
        $codigoNovo = Mail::sent(CodigoVerificacaoMailable::class)[1]->codigo;
        $this->assertNotSame($codigoAnterior, $codigoNovo);
        $this->postJson('/api/auth/verificar-email', [
            'email' => 'expiracao-pendente@exemplo.invalid',
            'codigo' => $codigoAnterior,
        ])->assertUnprocessable()->assertJsonPath('codigo', 'CODIGO_INVALIDO');
        $this->postJson('/api/auth/verificar-email', [
            'email' => 'expiracao-pendente@exemplo.invalid',
            'codigo' => $codigoNovo,
        ])->assertOk();
    }

    public function test_cadastro_pendente_bloqueia_tentativas_excessivas(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();
        $email = 'tentativas-pendentes@exemplo.invalid';

        $this->postJson('/api/auth/cadastrar', [
            'tipo' => 'ORGANIZACAO_RECEPTORA',
            'email' => $email,
            'senha' => 'SenhaSegura123',
            'aceitouTermos' => true,
            'nome' => 'ONG teste',
        ])->assertCreated();
        $codigo = Mail::sent(CodigoVerificacaoMailable::class)[0]->codigo;
        $codigoIncorreto = $codigo === '000000' ? '000001' : '000000';

        for ($tentativa = 0; $tentativa < 5; $tentativa++) {
            $this->postJson('/api/auth/verificar-email', ['email' => $email, 'codigo' => $codigoIncorreto])
                ->assertUnprocessable();
        }
        $this->postJson('/api/auth/verificar-email', ['email' => $email, 'codigo' => $codigoIncorreto])
            ->assertTooManyRequests()->assertJsonPath('codigo', 'LIMITE_TENTATIVAS');
        $this->assertDatabaseMissing('usuarios', ['email' => $email]);

        $this->travel(31)->seconds();
        $this->postJson('/api/auth/reenviar-verificacao', ['email' => $email])->assertOk();
        $codigoNovo = Mail::sent(CodigoVerificacaoMailable::class)[1]->codigo;
        $this->postJson('/api/auth/verificar-email', ['email' => $email, 'codigo' => $codigoNovo])->assertOk();
    }

    public function test_falha_smtp_no_cadastro_mantem_apenas_a_pendencia(): void
    {
        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => 'smtp.exemplo.invalid',
            'mail.mailers.smtp.username' => 'mailer',
            'mail.mailers.smtp.password' => 'nao-usado-no-teste',
            'mail.from.address' => 'nao-responder@exemplo.invalid',
        ]);
        Mail::shouldReceive('to')->once()->with('falha-cadastro@exemplo.invalid')
            ->andThrow(new \RuntimeException('Falha simulada de transporte.'));

        $this->postJson('/api/auth/cadastrar', [
            'tipo' => 'EMPRESA_DOADORA',
            'email' => 'falha-cadastro@exemplo.invalid',
            'senha' => 'SenhaSegura123',
            'aceitouTermos' => true,
            'razaoSocial' => 'Empresa teste',
        ])->assertCreated()->assertJsonMissingPath('codigo');

        $this->assertDatabaseMissing('usuarios', ['email' => 'falha-cadastro@exemplo.invalid']);
        $this->assertDatabaseHas('cadastros_pendentes', ['email' => 'falha-cadastro@exemplo.invalid']);
        $this->postJson('/api/auth/entrar', [
            'email' => 'falha-cadastro@exemplo.invalid',
            'senha' => 'SenhaSegura123',
        ])->assertForbidden()->assertJsonPath('codigo', 'CADASTRO_AGUARDANDO_CONFIRMACAO');
    }

    private function criarUsuario(string $perfil, string $email, bool $verificado): Usuario
    {
        $usuario = Usuario::create([
            'id' => (string) Str::uuid(),
            'nome' => 'Usuário teste',
            'email' => $email,
            'senha_hash' => Hash::make('SenhaSegura123'),
            'perfil' => $perfil,
            'telefone' => '',
            'foto' => null,
            'email_verificado' => $verificado,
            'bloqueado' => false,
            'aceitou_termos' => true,
            'criado_em' => now(),
        ]);
        Organizacao::create([
            'id' => (string) Str::uuid(),
            'usuario_id' => $usuario->id,
            'tipo' => $perfil === 'EMPRESA_DOADORA' ? 'EMPRESA' : 'ONG',
            'razao_social' => 'Organização teste',
            'cnpj' => 'teste',
            'responsavel' => 'Usuário teste',
            'criado_em' => now(),
        ]);
        return $usuario;
    }

    private function inserirTokenVerificacao(Usuario $usuario, string $codigo, $expiraEm, $criadoEm): void
    {
        DB::table('tokens_verificacao_email')->insert([
            'token_hash' => $this->hashCodigo($codigo),
            'token_cifrado' => Crypt::encryptString($codigo),
            'usuario_id' => $usuario->id,
            'expira_em' => $expiraEm,
            'usado_em' => null,
            'criado_em' => $criadoEm,
        ]);
    }

    private function hashCodigo(string $codigo): string
    {
        return hash_hmac('sha256', $codigo, (string) config('app.key'));
    }
}
