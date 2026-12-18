<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('itens_salvos', function (Blueprint $table) {
            $table->string('usuario_id', 191);
            $table->string('doacao_id', 191);
            $table->timestamp('criado_em')->useCurrent();
            $table->primary(['usuario_id', 'doacao_id']);
            $table->index(['usuario_id', 'criado_em'], 'idx_itens_salvos_usuario_data');
            $table->foreign('usuario_id')->references('id')->on('usuarios')->cascadeOnDelete();
            $table->foreign('doacao_id')->references('id')->on('doacoes')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('itens_salvos');
    }
};