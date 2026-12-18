<?php

namespace App\Jobs;

use App\Mail\TesteSmtpMailable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

class EnviarEmailTesteJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public function __construct(public string $destino)
    {
    }

    public function handle(): void
    {
        Log::info('NexoDoa SMTP teste: Job processado.', ['destino_hash' => hash('sha256', $this->destino)]);

        $transportador = (string) config('mail.default');
        if (in_array($transportador, ['log', 'array'], true)) {
            Log::warning('NexoDoa SMTP teste: entrega real não realizada.', [
                'destino_hash' => hash('sha256', $this->destino),
                'transportador' => $transportador,
            ]);
            return;
        }

        try {
            Mail::to($this->destino)->send(new TesteSmtpMailable());
            Log::info('NexoDoa SMTP teste: mensagem aceita pelo transportador SMTP.', ['destino_hash' => hash('sha256', $this->destino)]);
        } catch (\Throwable $erro) {
            Log::error('NexoDoa SMTP teste: falha no transportador.', [
                'destino_hash' => hash('sha256', $this->destino),
                'erro' => mb_substr($erro->getMessage(), 0, 2000),
            ]);
            throw $erro;
        }
    }
}
