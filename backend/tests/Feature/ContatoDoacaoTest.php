<?php

namespace Tests\Feature;

use App\Models\Organizacao;
use App\Models\Usuario;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ContatoDoacaoTest extends TestCase
{
    use RefreshDatabase;

    public function test_contato_respeita_perfil_privacidade_e_nao_expoe_o_telefone(): void
    {
        [$doacaoId, $doador] = $this->doacao('5511999999999');
        $receptor = $this->usuario('ORGANIZACAO_RECEPTORA', 'receptor@exemplo.invalid');
        Sanctum::actingAs($receptor);

        $this->getJson("/api/doacoes/{$doacaoId}/contato")
            ->assertOk()->assertJsonPath('url', fn (string $url) => str_starts_with($url, 'https://wa.me/5511999999999?text='));

        DB::table('preferencias_usuario')->insert([
            'usuario_id' => $doador->id,
            'configuracoes_json' => json_encode(['privacidade' => ['compartilharTelefone' => false]], JSON_THROW_ON_ERROR),
            'atualizado_em' => now(),
        ]);
        $this->getJson("/api/doacoes/{$doacaoId}/contato")
            ->assertForbidden()->assertJsonPath('mensagem', 'A organização doadora optou por não compartilhar o telefone de contato.');

        Sanctum::actingAs($this->usuario('EMPRESA_DOADORA', 'nao-receptor@exemplo.invalid'));
        $this->getJson("/api/doacoes/{$doacaoId}/contato")->assertForbidden();
    }

    public function test_contato_inexistente_ou_sem_numero_retorna_nao_encontrado(): void
    {
        Sanctum::actingAs($this->usuario('ORGANIZACAO_RECEPTORA', 'receptor@exemplo.invalid'));
        $this->getJson('/api/doacoes/inexistente/contato')->assertNotFound();

        [$doacaoId] = $this->doacao('');
        $this->getJson("/api/doacoes/{$doacaoId}/contato")->assertNotFound();
    }

    private function doacao(string $telefone): array
    {
        $doador = $this->usuario('EMPRESA_DOADORA', 'doadora@exemplo.invalid');
        $organizacao = Organizacao::create([
            'id' => (string) Str::uuid(), 'usuario_id' => $doador->id,
            'tipo' => 'EMPRESA', 'razao_social' => 'Doadora teste', 'cnpj' => 'teste-' . Str::random(8),
            'responsavel' => 'Responsável', 'criado_em' => now(),
        ]);
        $categoriaId = (string) Str::uuid();
        DB::table('categorias')->insert([
            'id' => $categoriaId, 'nome' => 'Contato', 'descricao' => null, 'ativa' => true,
        ]);
        $doacaoId = (string) Str::uuid();
        DB::table('doacoes')->insert([
            'id' => $doacaoId, 'organizacao_id' => $organizacao->id, 'categoria_id' => $categoriaId,
            'titulo' => 'Caixas de alimentos', 'descricao' => 'Descrição', 'quantidade' => '10 unidades',
            'conservacao' => 'NOVO', 'cidade' => 'Recife', 'estado' => 'PE', 'situacao' => 'CANCELADA',
            'publicada_em' => now(), 'expira_em' => null,
        ]);

        if ($telefone !== '') {
            $doador->update(['telefone' => $telefone]);
        }

        return [$doacaoId, $doador];
    }

    private function usuario(string $perfil, string $email): Usuario
    {
        return Usuario::create([
            'id' => (string) Str::uuid(), 'nome' => 'Usuário teste', 'email' => $email,
            'senha_hash' => 'hash-teste', 'perfil' => $perfil, 'telefone' => '', 'foto' => null,
            'email_verificado' => true, 'bloqueado' => false, 'aceitou_termos' => true, 'criado_em' => now(),
        ]);
    }
}