<?php

namespace App\Mail;

use App\Models\Doacao;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use JsonException;

class NovaDoacaoCompativelMailable extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public Doacao $doacao)
    {
    }

    public function build()
    {
        $categoria = $this->doacao->categoria?->nome ?: 'Outros';
        $frontendUrl = rtrim((string) config('app.frontend_url', 'http://127.0.0.1:4301'), '/');
        if (str_contains($frontendUrl, ':3000') || str_contains($frontendUrl, ':8000')) {
            $frontendUrl = 'http://127.0.0.1:4301';
        }

        $contatoTelefone = null;
        $responsavel = $this->doacao->organizacao?->usuario;
        if ($responsavel) {
            $compartilharTelefone = true;
            $linhaPreferencias = DB::table('preferencias_usuario')
                ->where('usuario_id', $responsavel->id)
                ->value('configuracoes_json');
            if ($linhaPreferencias) {
                try {
                    $preferencias = json_decode($linhaPreferencias, true, 512, JSON_THROW_ON_ERROR);
                    $compartilharTelefone = ($preferencias['privacidade']['compartilharTelefone'] ?? true) !== false;
                } catch (JsonException) {
                    $compartilharTelefone = true;
                }
            }
            if ($compartilharTelefone) {
                $telefone = trim((string) $responsavel->telefone);
                $contatoTelefone = $telefone !== '' ? $telefone : null;
            }
        }

        return $this->subject("Nova doação disponível na categoria {$categoria} — NexoDoa")
            ->view('emails.nova-doacao-compativel', [
                'urlVisualizar' => $frontendUrl . '/doacoes?busca=' . rawurlencode($this->doacao->titulo),
                'contatoTelefone' => $contatoTelefone,
            ]);
    }
}
