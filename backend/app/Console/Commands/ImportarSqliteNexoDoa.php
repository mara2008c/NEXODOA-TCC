<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use PDO;

class ImportarSqliteNexoDoa extends Command
{
    protected $signature = 'nexodoa:importar-sqlite {--caminho=../nexodoa.db}';

    protected $description = 'Importa o SQLite original para o MySQL do NexoDoa sem apagar dados.';

    public function handle(): int
    {
        $caminho = base_path($this->option('caminho'));
        $caminho = realpath($caminho) ?: $caminho;

        if (! is_file($caminho)) {
            $this->error("SQLite não encontrado: {$caminho}");
            return self::FAILURE;
        }

        $sqlite = new PDO('sqlite:' . $caminho, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);

        $tabelas = $sqlite->query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            ->fetchAll(PDO::FETCH_COLUMN);

        DB::statement('SET FOREIGN_KEY_CHECKS=0');
        $relatorio = [];

        foreach ($tabelas as $tabela) {
            $linhasSqlite = (int) $sqlite->query('SELECT COUNT(*) FROM "' . str_replace('"', '""', $tabela) . '"')->fetchColumn();

            if (! DB::getSchemaBuilder()->hasTable($tabela)) {
                $this->warn("Tabela ignorada por não existir no MySQL: {$tabela}");
                continue;
            }

            $linhas = $sqlite->query('SELECT * FROM "' . str_replace('"', '""', $tabela) . '"')->fetchAll();
            $inseridas = 0;

            foreach ($linhas as $linha) {
                $resultado = DB::table($tabela)->insertOrIgnore($linha);
                if ($resultado) {
                    $inseridas++;
                }
            }

            $linhasMysql = (int) DB::table($tabela)->count();
            $relatorio[] = [$tabela, $linhasSqlite, $linhasMysql, $inseridas];
        }

        DB::statement('SET FOREIGN_KEY_CHECKS=1');

        $this->table(['Tabela', 'SQLite', 'MySQL', 'Novos nesta execução'], $relatorio);

        return self::SUCCESS;
    }
}
