<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Interesse extends Model
{
    protected $table = 'interesses';
    public $timestamps = false;
    public $incrementing = false;
    protected $fillable = ['organizacao_id', 'categoria_id'];

    public function categoria()
    {
        return $this->belongsTo(Categoria::class, 'categoria_id');
    }
}
