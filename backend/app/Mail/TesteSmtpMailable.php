<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class TesteSmtpMailable extends Mailable
{
    use Queueable, SerializesModels;

    public function build()
    {
        return $this->subject('Teste SMTP autorizado | NexoDoa')
            ->view('emails.teste-smtp');
    }
}
