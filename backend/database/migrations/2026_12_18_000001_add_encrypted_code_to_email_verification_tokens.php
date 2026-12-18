<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tokens_verificacao_email', function (Blueprint $table): void {
            $table->text('token_cifrado')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tokens_verificacao_email', function (Blueprint $table): void {
            $table->dropColumn('token_cifrado');
        });
    }
};