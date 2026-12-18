<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class SuporteMailable extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public string $assunto,
        public string $descricao,
        public string $usuarioId,
        public string $nomeUsuario,
        public string $emailUsuario,
        public string $perfilUsuario,
    ) {
    }

    public function build(): static
    {
        return $this->subject('[NexoDoa] ' . $this->assunto)
            ->replyTo($this->emailUsuario, $this->nomeUsuario)
            ->view('emails.suporte');
    }
}