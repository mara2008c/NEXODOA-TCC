<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

class ExpirarEvidenciasModeracao extends Command
{
    protected $signature = 'moderacao:expirar-evidencias';

    protected $description = 'Remove evidências privadas cuja retenção terminou e cujo caso não possui impedimentos.';

    public function handle(): int
    {
        $ids = DB::table('denuncias_evidencias as e')
            ->join('denuncias_usuarios as d', 'd.id', '=', 'e.denuncia_id')
            ->where('e.preservacao_legal', false)
            ->whereNotNull('e.retencao_ate')
            ->where('e.retencao_ate', '<=', now())
            ->whereIn('d.situacao', ['CONFIRMADA', 'IMPROCEDENTE', 'ARQUIVADA'])
            ->whereNotExists(fn ($query) => $query->selectRaw('1')->from('moderacao_penalidades as p')
                ->whereColumn('p.denuncia_id', 'd.id')->where('p.situacao', 'ATIVA'))
            ->whereNotExists(fn ($query) => $query->selectRaw('1')->from('moderacao_recursos as r')
                ->join('moderacao_penalidades as p', 'p.id', '=', 'r.penalidade_id')
                ->whereColumn('p.denuncia_id', 'd.id')->where('r.situacao', 'PENDENTE'))
            ->pluck('e.id');

        $removidas = 0;
        $falhas = 0;

        foreach ($ids as $id) {
            try {
                if ($this->removerSeElegivel($id)) $removidas++;
            } catch (\Throwable $erro) {
                report($erro);
                $this->warn("Falha ao expirar a evidência {$id}.");
                $falhas++;
            }
        }

        $this->info("Evidências expiradas removidas: {$removidas}.");
        if ($falhas > 0) $this->error("Falhas durante o expurgo: {$falhas}.");

        return $falhas > 0 ? self::FAILURE : self::SUCCESS;
    }

    private function removerSeElegivel(string $id): bool
    {
        return DB::transaction(function () use ($id): bool {
            $evidencia = DB::table('denuncias_evidencias')
                ->where('id', $id)
                ->where('preservacao_legal', false)
                ->whereNotNull('retencao_ate')
                ->where('retencao_ate', '<=', now())
                ->lockForUpdate()
                ->first();
            if (! $evidencia) return false;

            $denuncia = DB::table('denuncias_usuarios')->where('id', $evidencia->denuncia_id)->lockForUpdate()->first();
            if (! $denuncia || ! in_array($denuncia->situacao, ['CONFIRMADA', 'IMPROCEDENTE', 'ARQUIVADA'], true)) return false;

            $penalidadeAtiva = DB::table('moderacao_penalidades')
                ->where('denuncia_id', $denuncia->id)->where('situacao', 'ATIVA')->exists();
            $recursoPendente = DB::table('moderacao_recursos as r')
                ->join('moderacao_penalidades as p', 'p.id', '=', 'r.penalidade_id')
                ->where('p.denuncia_id', $denuncia->id)->where('r.situacao', 'PENDENTE')->exists();
            if ($penalidadeAtiva || $recursoPendente) return false;

            $diretorio = realpath(config('filesystems.moderation_evidence'));
            $nome = basename($evidencia->arquivo_nome);
            if (! $diretorio || ! is_dir($diretorio) || $nome !== $evidencia->arquivo_nome) {
                throw new RuntimeException('Diretório ou nome de evidência inválido durante o expurgo.');
            }

            $caminho = $diretorio . DIRECTORY_SEPARATOR . $nome;
            if (is_link($caminho)) throw new RuntimeException('Evidência apontada por link simbólico; expurgo recusado.');
            $arquivo = realpath($caminho);
            if ($arquivo !== false) {
                if (! str_starts_with($arquivo, $diretorio . DIRECTORY_SEPARATOR) || ! is_file($arquivo)) {
                    throw new RuntimeException('Caminho da evidência fora do diretório privado; expurgo recusado.');
                }
                if (! unlink($arquivo)) throw new RuntimeException('Não foi possível remover o arquivo de evidência.');
            }

            DB::table('denuncias_evidencias')->where('id', $evidencia->id)->where('preservacao_legal', false)->delete();
            DB::table('moderacao_auditoria')->insert([
                'id' => (string) Str::uuid(), 'ator_id' => null, 'alvo_id' => null,
                'denuncia_id' => $denuncia->id, 'penalidade_id' => null, 'recurso_id' => null,
                'acao' => 'EVIDENCIA_EXPIRADA',
                'detalhes' => "Evidência {$evidencia->id} removida após 180 dias de retenção e encerramento do caso.",
                'criado_em' => now(),
            ]);

            return true;
        });
    }
}