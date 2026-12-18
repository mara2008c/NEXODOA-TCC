<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('moderacao:expirar-evidencias')->daily()->withoutOverlapping();
Schedule::call(fn () => DB::table('cadastros_pendentes')->where('expira_em', '<=', now())->delete())
    ->hourly()
    ->name('limpar-cadastros-pendentes');
