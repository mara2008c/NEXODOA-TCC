<?php
require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$row = Illuminate\Support\Facades\DB::table('cadastros_pendentes')->where('email', 'mariane.yas09@gmail.com')->first();
foreach ([
    '798435' => 'mensagem-1',
    '429757' => 'mensagem-2',
    '635852' => 'mensagem-3',
    '467072' => 'mensagem-4',
] as $codigo => $mensagem) {
    echo $mensagem . ':' . ($row && hash_equals($row->codigo_hash, hash_hmac('sha256', $codigo, (string) config('app.key'))) ? 'SIM' : 'NAO') . PHP_EOL;
}
