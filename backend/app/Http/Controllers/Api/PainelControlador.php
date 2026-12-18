<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

class PainelControlador extends Controller
{
    public function resumo(Request $request): JsonResponse
    {
        $organizacaoId = DB::table('organizacoes')->where('usuario_id', $request->user()->id)->value('id');
        if (! $organizacaoId) {
            return response()->json([
                'publicadas' => 0, 'recebidas' => 0, 'realizadas' => 0,
                'aprovadas' => 0, 'recentes' => [], 'notificacoes' => 0,
            ]);
        }

        return response()->json([
            'publicadas' => DB::table('doacoes')->where('organizacao_id', $organizacaoId)->count(),
            'recebidas' => DB::table('solicitacoes as s')
                ->join('doacoes as d', 'd.id', '=', 's.doacao_id')
                ->where('d.organizacao_id', $organizacaoId)->count(),
            'realizadas' => DB::table('solicitacoes')->where('solicitante_org_id', $organizacaoId)->count(),
            'aprovadas' => DB::table('solicitacoes')->where('solicitante_org_id', $organizacaoId)
                ->where('situacao', 'APROVADA')->count(),
            'recentes' => [],
            'notificacoes' => DB::table('notificacoes')->where('organizacao_id', $organizacaoId)->count(),
        ]);
    }
}