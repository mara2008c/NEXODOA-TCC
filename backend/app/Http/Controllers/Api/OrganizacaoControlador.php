<?php

namespace App\Http\Controllers\Api;

use App\Models\Organizacao;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class OrganizacaoControlador extends Controller
{
    public function mostrar(Request $request): JsonResponse
    {
        $organizacao = Organizacao::where('usuario_id', $request->user()->id)->first();
        if (! $organizacao) {
            return response()->json(['mensagem' => 'Organização não encontrada.'], 404);
        }

        return response()->json($this->mapear($organizacao));
    }

    public function atualizar(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'razaoSocial' => 'sometimes|string|max:160',
            'cnpj' => 'sometimes|string|max:24',
            'responsavel' => 'sometimes|string|max:120',
            'endereco' => 'sometimes|string|max:200',
            'cidade' => 'sometimes|string|max:80',
            'estado' => 'sometimes|string|max:2',
            'descricao' => 'sometimes|nullable|string|max:1000',
        ]);

        $organizacao = Organizacao::where('usuario_id', $request->user()->id)->first();
        if (! $organizacao) {
            return response()->json(['mensagem' => 'Organização não encontrada.'], 404);
        }

        $campos = [
            'razao_social' => $dados['razaoSocial'] ?? $organizacao->razao_social,
            'cnpj' => $dados['cnpj'] ?? $organizacao->cnpj,
            'responsavel' => $dados['responsavel'] ?? $organizacao->responsavel,
            'endereco' => $dados['endereco'] ?? $organizacao->endereco,
            'cidade' => $dados['cidade'] ?? $organizacao->cidade,
            'estado' => strtoupper($dados['estado'] ?? $organizacao->estado),
            'descricao' => array_key_exists('descricao', $dados) ? ($dados['descricao'] ?? '') : $organizacao->descricao,
        ];
        $organizacao->update($campos);

        if (array_key_exists('razaoSocial', $dados)) {
            $request->user()->update(['nome' => $dados['razaoSocial']]);
        }

        return response()->json($this->mapear($organizacao->fresh()));
    }

    private function mapear(Organizacao $organizacao): array
    {
        return [
            'id' => $organizacao->id,
            'razaoSocial' => $organizacao->razao_social,
            'cnpj' => $organizacao->cnpj,
            'responsavel' => $organizacao->responsavel,
            'endereco' => $organizacao->endereco,
            'cidade' => $organizacao->cidade,
            'estado' => $organizacao->estado,
            'descricao' => $organizacao->descricao,
            'ativa' => (bool) $organizacao->ativa,
        ];
    }
}
