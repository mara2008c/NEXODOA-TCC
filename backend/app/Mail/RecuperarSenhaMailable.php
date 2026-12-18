<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class RecuperarSenhaMailable extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public string $nome, public string $token)
    {
    }

    public function build(): static
    {
        return $this->subject('Redefina sua senha | NexoDoa')
            ->view('emails.recuperar-senha')
            ->with([
                'url' => rtrim((string) config('app.frontend_url', config('app.url')), '/') . '/redefinir-senha?token=' . rawurlencode($this->token),
            ]);
    }
}