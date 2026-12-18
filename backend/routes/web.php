<?php

use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

Route::get('/entrar', function () {
    return redirect(config('app.url') . '/entrar');
});
