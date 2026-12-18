<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('usuarios', function (Blueprint $table) {
            if (! Schema::hasColumn('usuarios', 'avatar_id')) {
                $table->string('avatar_id', 80)->nullable();
            }
            if (! Schema::hasColumn('usuarios', 'foto_url')) {
                $table->text('foto_url')->nullable();
            }
        });
    }

    public function down(): void
    {
    }
};