<?php

namespace App\Console\Commands;

use App\Jobs\EnviarEmailTesteJob;
use Illuminate\Console\Command;

class TestarEmailSmtp extends Command
{
    protected $signature = 'nexodoa:testar-email {destino : Endereço autorizado para teste} {--confirmar-destino= : Repita exatamente o endereço autorizado}';

    protected $description = 'Enfileira um único e-mail SMTP de teste para uma caixa autorizada.';

    public function handle(): int
    {
        $destino = trim((string) $this->argument('destino'));
        $confirmacao = trim((string) $this->option('confirmar-destino'));

        if (! filter_var($destino, FILTER_VALIDATE_EMAIL)) {
            $this->error('Informe um endereço de e-mail válido.');
            return self::FAILURE;
        }
        if ($confirmacao === '' || ! hash_equals(strtolower($destino), strtolower($confirmacao))) {
            $this->error('Use --confirmar-destino com o mesmo endereço autorizado.');
            return self::FAILURE;
        }

        $transportador = (string) config('mail.default');
        if ($transportador !== 'smtp') {
            $this->error("MAIL_MAILER atual é '{$transportador}'. Configure MAIL_MAILER=smtp e limpe o cache.");
            return self::FAILURE;
        }
        if ((string) config('queue.default') !== 'database') {
            $this->error('QUEUE_CONNECTION atual não é database. Configure a fila database e limpe o cache.');
            return self::FAILURE;
        }
        $smtp = config('mail.mailers.smtp');
        if (! $smtp['host'] || ! $smtp['username'] || ! $smtp['password'] || ! config('mail.from.address')) {
            $this->error('MAIL_HOST, MAIL_USERNAME, MAIL_PASSWORD ou MAIL_FROM_ADDRESS está vazio no ambiente ativo.');
            return self::FAILURE;
        }

        $porta = (int) ($smtp['port'] ?? 0);
        $scheme = strtolower((string) ($smtp['scheme'] ?? ''));
        $encryption = strtolower((string) env('MAIL_ENCRYPTION', ''));
        if ($porta === 587 && ! in_array($scheme, ['', 'smtp'], true)) {
            $this->error('MAIL_SCHEME é incompatível com STARTTLS na porta 587.');
            return self::FAILURE;
        }
        if ($porta === 587 && $encryption !== '' && ! in_array($encryption, ['tls', 'starttls'], true)) {
            $this->error('MAIL_ENCRYPTION não está configurado como TLS/STARTTLS para a porta 587.');
            return self::FAILURE;
        }

        EnviarEmailTesteJob::dispatch($destino);
        $this->info('Job enfileirado na fila database.');
        $this->line('Inicie o worker e confirme o resultado no log e na caixa de teste autorizada.');

        return self::SUCCESS;
    }
}
