<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

class Usuario extends Authenticatable
{
    use HasApiTokens;

    protected $table = 'usuarios';
    protected $primaryKey = 'id';
    public $incrementing = false;
    protected $keyType = 'string';
    public $timestamps = false;

    protected $fillable = [
        'id', 'nome', 'email', 'senha_hash', 'perfil', 'telefone', 'foto', 'avatar_id', 'foto_url',
        'email_verificado', 'bloqueado', 'aceitou_termos', 'criado_em', 'excluido_em',
    ];

    protected $hidden = ['senha_hash'];

    protected function casts(): array
    {
        return [
            'email_verificado' => 'boolean',
            'bloqueado' => 'boolean',
            'aceitou_termos' => 'boolean',
        ];
    }

    public function getAuthPassword()
    {
        return $this->senha_hash;
    }
}
