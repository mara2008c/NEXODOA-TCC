<?php

namespace Tests\Feature;

use App\Jobs\EnviarEmailTesteJob;
use App\Mail\TesteSmtpMailable;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class EmailJobsTest extends TestCase
{
    public function test_job_smtp_envia_a_mensagem_para_o_destinatario(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::fake();

        (new EnviarEmailTesteJob('teste@exemplo.invalid'))->handle();

        Mail::assertSent(TesteSmtpMailable::class, fn (TesteSmtpMailable $email): bool =>
            $email->hasTo('teste@exemplo.invalid')
        );
    }

    public function test_job_smtp_nao_envia_com_transportador_local(): void
    {
        config(['mail.default' => 'array']);
        Mail::fake();

        (new EnviarEmailTesteJob('teste@exemplo.invalid'))->handle();

        Mail::assertNothingSent();
    }

    public function test_job_smtp_repropaga_falha_do_transportador(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::shouldReceive('to')
            ->once()
            ->with('teste@exemplo.invalid')
            ->andThrow(new \RuntimeException('Falha simulada do transporte.'));

        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessage('Falha simulada do transporte.');

        (new EnviarEmailTesteJob('teste@exemplo.invalid'))->handle();
    }
}