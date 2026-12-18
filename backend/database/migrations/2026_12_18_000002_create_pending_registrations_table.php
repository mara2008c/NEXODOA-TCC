<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cadastros_pendentes', function (Blueprint $table): void {
            $table->string('id', 36)->primary();
            $table->string('email', 160)->unique();
            $table->string('nome', 160);
            $table->string('senha_hash');
            $table->string('perfil', 40);
            $table->string('telefone', 30)->default('');
            $table->string('razao_social', 160)->default('');
            $table->string('cnpj', 30)->default('');
            $table->string('responsavel', 160)->default('');
            $table->boolean('aceitou_termos')->default(true);
            $table->string('codigo_hash', 64);
            $table->unsignedTinyInteger('tentativas')->default(0);
            $table->timestamp('codigo_expira_em');
            $table->timestamp('ultimo_envio_em')->nullable();
            $table->timestamp('expira_em');
            $table->timestamp('criado_em')->useCurrent();
            $table->timestamp('atualizado_em')->useCurrent();
            $table->index('expira_em', 'idx_cadastros_pendentes_expira');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cadastros_pendentes');
    }
};