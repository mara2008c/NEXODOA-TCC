<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('doacoes', 'enviar_notificacao')) {
            Schema::table('doacoes', function (Blueprint $table) {
                $table->boolean('enviar_notificacao')->default(true)->after('expira_em');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('doacoes', 'enviar_notificacao')) {
            Schema::table('doacoes', function (Blueprint $table) {
                $table->dropColumn('enviar_notificacao');
            });
        }
    }
};
