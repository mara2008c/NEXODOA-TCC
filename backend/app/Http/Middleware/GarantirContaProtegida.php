<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class GarantirContaProtegida
{
    public function handle(Request $request, Closure $next)
    {
        $usuario = $request->user();

        if (! $usuario || $usuario->bloqueado || $usuario->excluido_em || ! $usuario->email_verificado) {
            return response()->json(['mensagem' => 'Conta bloqueada ou e-mail não confirmado.'], 401);
        }

        return $next($request);
    }
}
