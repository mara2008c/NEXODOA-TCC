<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Doacao extends Model
{
    protected $table = 'doacoes';
    protected $primaryKey = 'id';
    public $incrementing = false;
    protected $keyType = 'string';
    public $timestamps = false;
    protected $fillable = [
        'id', 'organizacao_id', 'categoria_id', 'titulo', 'descricao', 'quantidade',
        'conservacao', 'cidade', 'estado', 'situacao', 'publicada_em', 'expira_em', 'enviar_notificacao',
    ];

    protected function casts(): array
    {
        return [
            'enviar_notificacao' => 'boolean',
            'expira_em' => 'datetime',
        ];
    }

    public function organizacao()
    {
        return $this->belongsTo(Organizacao::class, 'organizacao_id');
    }

    public function categoria()
    {
        return $this->belongsTo(Categoria::class, 'categoria_id');
    }
}
