<?php

namespace App\Jobs;

use App\Mail\NovaDoacaoCompativelMailable;
use App\Models\Doacao;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

class EnviarNotificacaoNovaDoacaoJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;
    public array $backoff = [60, 300];

    public function __construct(public string $notificacaoId)
    {
    }

    public function handle(): void
    {
        $registro = DB::table('notificacoes')->where('id', $this->notificacaoId)->first();
        if (! $registro || $registro->resultado === 'SUCESSO') {
            return;
        }

        $doacao = Doacao::with(['categoria', 'organizacao'])->find($registro->doacao_id);
        if (! $doacao) {
            DB::table('notificacoes')->where('id', $this->notificacaoId)->update([
                'resultado' => 'FALHA', 'erro' => 'Doação não encontrada.',
            ]);
            return;
        }
        if (! in_array($doacao->situacao, ['DISPONIVEL', 'EM_NEGOCIACAO'], true) || ($doacao->expira_em && $doacao->expira_em->isPast())) {
            DB::table('notificacoes')->where('id', $this->notificacaoId)->update([
                'resultado' => 'FALHA', 'erro' => 'Publicação indisponível para notificações.',
            ]);
            return;
        }
        $transportador = (string) config('mail.default');
        if (in_array($transportador, ['log', 'array'], true)) {
            DB::table('notificacoes')->where('id', $this->notificacaoId)->update([
                'resultado' => 'FALHA',
                'erro' => 'Entrega real não realizada: transportador atual não é SMTP (' . $transportador . ').',
            ]);
            return;
        }

        try {
            Mail::to($registro->destinatario_email)->send(new NovaDoacaoCompativelMailable($doacao));
            DB::table('notificacoes')->where('id', $this->notificacaoId)->update([
                'resultado' => 'SUCESSO',
                'erro' => null,
            ]);
        } catch (\Throwable $erro) {
            DB::table('notificacoes')->where('id', $this->notificacaoId)->update([
                'resultado' => 'FALHA',
                'erro' => mb_substr($erro->getMessage(), 0, 2000),
                'tentativa' => (int) $registro->tentativa + 1,
            ]);
            throw $erro;
        }
    }
}
