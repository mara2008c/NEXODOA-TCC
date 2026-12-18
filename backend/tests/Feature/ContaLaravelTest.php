<?php

namespace Tests\Feature;

use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class ContaLaravelTest extends TestCase
{
    use RefreshDatabase;

    public function test_perfil_e_sessoes_afetam_somente_a_conta_autenticada(): void
    {
        $usuario = Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Pessoa original', 'email' => 'perfil@exemplo.invalid',
            'senha_hash' => Hash::make('senha-original-segura'), 'perfil' => 'EMPRESA_DOADORA',
            'telefone' => '11111111', 'foto' => null, 'email_verificado' => true,
            'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
        $outroUsuario = Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Outra pessoa', 'email' => 'outra@exemplo.invalid',
            'senha_hash' => Hash::make('senha-original-segura'), 'perfil' => 'EMPRESA_DOADORA',
            'telefone' => '22222222', 'foto' => null, 'email_verificado' => true,
            'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
        $tokenAtual = $usuario->createToken('dispositivo-atual')->plainTextToken;
        $tokenOutro = $usuario->createToken('outro-dispositivo')->plainTextToken;

        $this->withToken($tokenAtual)->getJson('/api/usuarios/me/sessoes')
            ->assertOk()->assertJsonPath('totalAtivas', 2)->assertJsonPath('outrasSessoes', 1);
        $this->withToken($tokenAtual)->patchJson('/api/usuarios/me', ['nome' => 'Pessoa atualizada', 'telefone' => '33333333'])
            ->assertOk()->assertJsonPath('usuario.nome', 'Pessoa atualizada');
        $this->assertDatabaseHas('usuarios', ['id' => $usuario->id, 'nome' => 'Pessoa atualizada', 'telefone' => '33333333']);
        $this->assertDatabaseHas('usuarios', ['id' => $outroUsuario->id, 'nome' => 'Outra pessoa']);

        $this->withToken($tokenAtual)->patchJson('/api/usuarios/me/senha', [
            'senhaAtual' => 'senha-original-segura', 'novaSenha' => 'senha-nova-segura',
        ])->assertOk();
        $this->assertTrue(Hash::check('senha-nova-segura', $usuario->fresh()->senha_hash));
        $this->assertDatabaseCount('personal_access_tokens', 1);
        $this->assertDatabaseMissing('personal_access_tokens', ['id' => explode('|', $tokenOutro, 2)[0]]);
        Auth::forgetGuards();
        $this->withToken($tokenOutro)->getJson('/api/auth/sessao')->assertUnauthorized();

        $this->withToken($tokenAtual)->deleteJson('/api/usuarios/me/sessoes/outras')
            ->assertOk()->assertJsonPath('sessoesRevogadas', 0);
    }

    public function test_troca_de_senha_rejeita_senha_atual_incorreta_ou_reutilizada(): void
    {
        $usuario = Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Pessoa teste', 'email' => 'senha@exemplo.invalid',
            'senha_hash' => Hash::make('senha-original-segura'), 'perfil' => 'EMPRESA_DOADORA',
            'telefone' => '11111111', 'foto' => null, 'email_verificado' => true,
            'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
        $token = $usuario->createToken('dispositivo-atual')->plainTextToken;

        $this->withToken($token)->patchJson('/api/usuarios/me/senha', [
            'senhaAtual' => 'incorreta', 'novaSenha' => 'senha-nova-segura',
        ])->assertStatus(400);
        $this->withToken($token)->patchJson('/api/usuarios/me/senha', [
            'senhaAtual' => 'senha-original-segura', 'novaSenha' => 'senha-original-segura',
        ])->assertStatus(400);
        $this->assertTrue(Hash::check('senha-original-segura', $usuario->fresh()->senha_hash));
    }
}