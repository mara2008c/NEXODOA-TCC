<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class ConfirmarAlteracaoEmailMailable extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public string $nome, public string $token)
    {
    }

    public function build(): static
    {
        return $this->subject('Confirme seu novo e-mail | NexoDoa')
            ->view('emails.confirmar-alteracao-email')
            ->with([
                'url' => rtrim((string) config('app.url'), '/') . '/confirmar-alteracao-email?token=' . rawurlencode($this->token),
            ]);
    }
}