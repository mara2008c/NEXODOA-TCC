<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class CodigoVerificacaoMailable extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public string $codigo, public string $nome)
    {
    }

    public function build()
    {
        return $this->subject('Confirme seu e-mail | NexoDoa')
            ->from(config('mail.from.address'), 'NexoDoa')
            ->view('emails.codigo-verificacao');
    }
}
