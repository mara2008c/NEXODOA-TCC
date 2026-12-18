<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('usuarios', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('nome');
            $table->string('email')->unique();
            $table->text('senha_hash');
            $table->string('perfil', 40);
            $table->string('telefone')->default('');
            $table->text('foto')->nullable();
            $table->boolean('email_verificado')->default(false);
            $table->boolean('bloqueado')->default(false);
            $table->boolean('aceitou_termos')->default(false);
            $table->timestamp('criado_em')->useCurrent();
            $table->timestamp('excluido_em')->nullable();
        });

        Schema::create('organizacoes', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('usuario_id', 191)->unique();
            $table->string('tipo', 20);
            $table->string('razao_social');
            $table->string('cnpj');
            $table->string('responsavel')->default('');
            $table->string('endereco')->default('');
            $table->string('cidade')->default('');
            $table->string('estado')->default('');
            $table->text('descricao')->nullable();
            $table->boolean('ativa')->default(true);
            $table->timestamp('criado_em')->useCurrent();
            $table->foreign('usuario_id')->references('id')->on('usuarios')->cascadeOnDelete();
        });

        Schema::create('categorias', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('nome')->unique();
            $table->text('descricao')->nullable();
            $table->boolean('ativa')->default(true);
        });

        Schema::create('doacoes', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('organizacao_id', 191);
            $table->string('categoria_id', 191);
            $table->string('titulo', 120);
            $table->text('descricao');
            $table->string('quantidade', 100);
            $table->string('conservacao', 20);
            $table->string('cidade', 80);
            $table->string('estado', 10);
            $table->string('situacao', 30)->default('DISPONIVEL');
            $table->timestamp('publicada_em')->useCurrent();
            $table->timestamp('expira_em')->nullable();
            $table->foreign('organizacao_id')->references('id')->on('organizacoes')->cascadeOnDelete();
            $table->foreign('categoria_id')->references('id')->on('categorias');
        });

        Schema::create('historico_doacoes', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('doacao_id', 191)->nullable();
            $table->string('usuario_id', 191)->nullable();
            $table->string('acao');
            $table->text('detalhes')->nullable();
            $table->timestamp('criado_em')->useCurrent();
        });

        Schema::create('imagens_doacoes', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('doacao_id', 191);
            $table->text('url');
            $table->string('tipo_mime');
            $table->integer('ordem')->default(0);
            $table->foreign('doacao_id')->references('id')->on('doacoes')->cascadeOnDelete();
        });

        Schema::create('interesses', function (Blueprint $table) {
            $table->string('organizacao_id', 191);
            $table->string('categoria_id', 191);
            $table->primary(['organizacao_id', 'categoria_id']);
            $table->foreign('organizacao_id')->references('id')->on('organizacoes')->cascadeOnDelete();
            $table->foreign('categoria_id')->references('id')->on('categorias')->cascadeOnDelete();
        });

        Schema::create('logs_administrativos', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('administrador_id', 191)->nullable();
            $table->string('acao');
            $table->text('detalhes')->nullable();
            $table->timestamp('criado_em')->useCurrent();
        });

        Schema::create('sessoes', function (Blueprint $table) {
            $table->string('token', 191)->primary();
            $table->string('usuario_id', 191);
            $table->timestamp('expira_em');
            $table->foreign('usuario_id')->references('id')->on('usuarios')->cascadeOnDelete();
        });

        Schema::create('preferencias_notificacao', function (Blueprint $table) {
            $table->string('organizacao_id', 191)->primary();
            $table->boolean('ativo')->default(true);
            $table->boolean('email_ativo')->default(true);
            $table->boolean('interna_ativa')->default(true);
            $table->boolean('whatsapp_ativo')->default(false);
            $table->boolean('whatsapp_consentimento')->default(false);
            $table->string('whatsapp_numero')->default('');
            $table->foreign('organizacao_id')->references('id')->on('organizacoes')->cascadeOnDelete();
        });

        Schema::create('preferencias_usuario', function (Blueprint $table) {
            $table->string('usuario_id', 191)->primary();
            $table->longText('configuracoes_json')->default('{}');
            $table->timestamp('atualizado_em')->useCurrent();
            $table->foreign('usuario_id')->references('id')->on('usuarios')->cascadeOnDelete();
        });

        Schema::create('solicitacoes', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('doacao_id', 191);
            $table->string('solicitante_org_id', 191);
            $table->string('quantidade');
            $table->text('mensagem')->nullable();
            $table->string('situacao', 30)->default('PENDENTE');
            $table->timestamp('criada_em')->useCurrent();
            $table->integer('quantidade_solicitada')->default(0);
            $table->timestamp('atualizada_em')->nullable();
            $table->timestamp('confirmada_recebimento_em')->nullable();
            $table->foreign('doacao_id')->references('id')->on('doacoes')->cascadeOnDelete();
            $table->foreign('solicitante_org_id')->references('id')->on('organizacoes')->cascadeOnDelete();
        });

        Schema::create('mensagens_solicitacao', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('solicitacao_id', 191);
            $table->string('autor_usuario_id', 191);
            $table->text('mensagem');
            $table->timestamp('criada_em')->useCurrent();
            $table->foreign('solicitacao_id')->references('id')->on('solicitacoes')->cascadeOnDelete();
            $table->foreign('autor_usuario_id')->references('id')->on('usuarios')->cascadeOnDelete();
        });

        Schema::create('notificacoes', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('organizacao_id', 191)->nullable();
            $table->string('doacao_id', 191)->nullable();
            $table->string('destinatario_email');
            $table->integer('tentativa')->default(1);
            $table->string('resultado', 20);
            $table->text('erro')->nullable();
            $table->timestamp('criado_em')->useCurrent();
            $table->string('canal', 20)->default('EMAIL');
            $table->foreign('organizacao_id')->references('id')->on('organizacoes')->nullOnDelete();
            $table->foreign('doacao_id')->references('id')->on('doacoes')->cascadeOnDelete();
        });

        Schema::create('notificacoes_internas', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('organizacao_id', 191);
            $table->string('doacao_id', 191)->nullable();
            $table->string('titulo');
            $table->text('mensagem');
            $table->boolean('lida')->default(false);
            $table->timestamp('criada_em')->useCurrent();
            $table->foreign('organizacao_id')->references('id')->on('organizacoes')->cascadeOnDelete();
            $table->foreign('doacao_id')->references('id')->on('doacoes')->cascadeOnDelete();
        });

        Schema::create('tokens_recuperacao', function (Blueprint $table) {
            $table->string('token_hash', 191)->primary();
            $table->string('usuario_id', 191);
            $table->timestamp('expira_em');
            $table->timestamp('usado_em')->nullable();
            $table->foreign('usuario_id')->references('id')->on('usuarios')->cascadeOnDelete();
        });

        Schema::create('tokens_verificacao_email', function (Blueprint $table) {
            $table->string('token_hash', 191)->primary();
            $table->string('usuario_id', 191)->unique();
            $table->timestamp('expira_em');
            $table->timestamp('usado_em')->nullable();
            $table->timestamp('criado_em')->useCurrent();
            $table->foreign('usuario_id')->references('id')->on('usuarios')->cascadeOnDelete();
        });

        Schema::create('tokens_alteracao_email', function (Blueprint $table) {
            $table->string('token_hash', 191)->primary();
            $table->string('usuario_id', 191)->unique();
            $table->string('novo_email');
            $table->timestamp('expira_em');
            $table->timestamp('criado_em')->useCurrent();
            $table->index('expira_em', 'idx_tokens_alteracao_email_expira');
            $table->foreign('usuario_id')->references('id')->on('usuarios')->cascadeOnDelete();
        });

        Schema::create('rate_limit_buckets', function (Blueprint $table) {
            $table->string('chave', 191)->primary();
            $table->integer('quantidade');
            $table->bigInteger('expira_em');
        });

        Schema::create('schema_migrations', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->timestamp('aplicado_em')->useCurrent();
        });

        Schema::create('denuncias', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('autor_id', 191);
            $table->string('doacao_id', 191);
            $table->string('motivo', 120);
            $table->text('descricao')->nullable();
            $table->string('situacao', 30)->default('ABERTA');
            $table->timestamp('criado_em')->useCurrent();
            $table->foreign('autor_id')->references('id')->on('usuarios');
            $table->foreign('doacao_id')->references('id')->on('doacoes')->cascadeOnDelete();
        });

        Schema::create('denuncias_usuarios', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('denunciante_id', 191)->nullable();
            $table->string('denunciado_id', 191);
            $table->string('doacao_id', 191)->nullable();
            $table->string('categoria', 80);
            $table->text('descricao');
            $table->timestamp('ocorrido_em')->nullable();
            $table->string('referencia_tipo', 30)->default('DOACAO');
            $table->string('referencia_id', 191)->nullable();
            $table->string('situacao', 30)->default('ABERTA');
            $table->text('decisao')->nullable();
            $table->string('decisao_admin_id', 191)->nullable();
            $table->timestamp('criada_em')->useCurrent();
            $table->timestamp('atualizada_em')->useCurrent();
            $table->index(['denunciado_id', 'criada_em'], 'idx_denuncias_usuarios_denunciado');
            $table->index(['situacao', 'criada_em'], 'idx_denuncias_usuarios_status');
            $table->foreign('denunciante_id')->references('id')->on('usuarios')->nullOnDelete();
            $table->foreign('denunciado_id')->references('id')->on('usuarios');
            $table->foreign('doacao_id')->references('id')->on('doacoes')->nullOnDelete();
            $table->foreign('decisao_admin_id')->references('id')->on('usuarios')->nullOnDelete();
        });

        Schema::create('denuncias_evidencias', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('denuncia_id', 191);
            $table->string('arquivo_nome')->unique();
            $table->string('nome_original');
            $table->string('tipo_mime');
            $table->unsignedBigInteger('tamanho_bytes');
            $table->string('sha256', 64);
            $table->string('enviada_por', 191)->nullable();
            $table->timestamp('criada_em')->useCurrent();
            $table->timestamp('retencao_ate')->nullable();
            $table->boolean('preservacao_legal')->default(false);
            $table->text('motivo_preservacao')->nullable();
            $table->string('preservada_por', 191)->nullable();
            $table->foreign('denuncia_id')->references('id')->on('denuncias_usuarios')->cascadeOnDelete();
            $table->foreign('enviada_por')->references('id')->on('usuarios')->nullOnDelete();
        });

        Schema::create('moderacao_penalidades', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('usuario_id', 191);
            $table->string('administrador_id', 191);
            $table->string('denuncia_id', 191)->nullable();
            $table->string('tipo', 50);
            $table->string('categoria', 80);
            $table->text('motivo');
            $table->text('observacoes')->nullable();
            $table->timestamp('criada_em')->useCurrent();
            $table->timestamp('expira_em')->nullable();
            $table->string('situacao', 20)->default('ATIVA');
            $table->timestamp('removida_em')->nullable();
            $table->string('removida_por', 191)->nullable();
            $table->text('motivo_remocao')->nullable();
            $table->index(['usuario_id', 'situacao', 'expira_em'], 'idx_moderacao_penalidades_ativas');
            $table->index(['usuario_id', 'criada_em'], 'idx_moderacao_penalidades_usuario');
            $table->foreign('usuario_id')->references('id')->on('usuarios');
            $table->foreign('administrador_id')->references('id')->on('usuarios');
            $table->foreign('denuncia_id')->references('id')->on('denuncias_usuarios')->nullOnDelete();
            $table->foreign('removida_por')->references('id')->on('usuarios')->nullOnDelete();
        });

        Schema::create('moderacao_recursos', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('penalidade_id', 191);
            $table->string('usuario_id', 191);
            $table->string('token_hash', 191)->unique();
            $table->text('informacao_adicional');
            $table->string('situacao', 20)->default('PENDENTE');
            $table->text('decisao')->nullable();
            $table->string('revisor_admin_id', 191)->nullable();
            $table->timestamp('criada_em')->useCurrent();
            $table->timestamp('expira_em');
            $table->timestamp('decidida_em')->nullable();
            $table->foreign('penalidade_id')->references('id')->on('moderacao_penalidades');
            $table->foreign('usuario_id')->references('id')->on('usuarios');
            $table->foreign('revisor_admin_id')->references('id')->on('usuarios')->nullOnDelete();
        });

        Schema::create('moderacao_auditoria', function (Blueprint $table) {
            $table->string('id', 191)->primary();
            $table->string('ator_id', 191)->nullable();
            $table->string('alvo_id', 191)->nullable();
            $table->string('denuncia_id', 191)->nullable();
            $table->string('penalidade_id', 191)->nullable();
            $table->string('recurso_id', 191)->nullable();
            $table->string('acao');
            $table->text('detalhes');
            $table->timestamp('criado_em')->useCurrent();
            $table->index('criado_em', 'idx_moderacao_auditoria_criada');
            $table->foreign('ator_id')->references('id')->on('usuarios')->nullOnDelete();
            $table->foreign('alvo_id')->references('id')->on('usuarios')->nullOnDelete();
            $table->foreign('denuncia_id')->references('id')->on('denuncias_usuarios')->nullOnDelete();
            $table->foreign('penalidade_id')->references('id')->on('moderacao_penalidades')->nullOnDelete();
            $table->foreign('recurso_id')->references('id')->on('moderacao_recursos')->nullOnDelete();
        });
    }

    public function down(): void
    {
        foreach ([
            'moderacao_auditoria', 'moderacao_recursos', 'moderacao_penalidades',
            'denuncias_evidencias', 'denuncias_usuarios', 'denuncias', 'schema_migrations',
            'rate_limit_buckets', 'tokens_alteracao_email', 'tokens_verificacao_email',
            'tokens_recuperacao', 'notificacoes_internas', 'notificacoes',
            'mensagens_solicitacao', 'solicitacoes', 'preferencias_usuario',
            'preferencias_notificacao', 'sessoes', 'logs_administrativos', 'interesses',
            'imagens_doacoes', 'historico_doacoes', 'doacoes', 'categorias', 'organizacoes', 'usuarios',
        ] as $tabela) {
            Schema::dropIfExists($tabela);
        }
    }
};
