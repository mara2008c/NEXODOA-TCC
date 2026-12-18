<?php

namespace App\Http\Controllers\Api;

use App\Models\Organizacao;
use App\Models\Usuario;
use App\Mail\RecuperarSenhaMailable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Laravel\Sanctum\PersonalAccessToken;
use App\Mail\CodigoVerificacaoMailable;
use App\Mail\ConfirmarAlteracaoEmailMailable;
use App\Mail\SuporteMailable;
use Illuminate\Database\QueryException;

class AutenticacaoControlador extends Controller
{
    public function cadastrar(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'tipo' => 'required|in:EMPRESA_DOADORA,ORGANIZACAO_RECEPTORA',
            'email' => 'required|email|max:160',
            'senha' => 'required|string|min:8|max:255',
            'telefone' => 'nullable|string|max:30',
            'aceitouTermos' => 'required|boolean',
            'nome' => 'nullable|string|max:160',
            'razaoSocial' => 'nullable|string|max:160',
            'cnpj' => 'nullable|string|max:30',
            'responsavel' => 'nullable|string|max:160',
        ]);

        if (! ($dados['aceitouTermos'] ?? false)) {
            return response()->json(['mensagem' => 'É necessário aceitar os termos.'], 422);
        }

        $email = strtolower(trim($dados['email']));
        $chaveEmail = 'cadastro:email:' . hash('sha256', $email);
        $chaveIp = 'cadastro:ip:' . hash('sha256', (string) $request->ip());
        $chaveIntervalo = 'email-verificacao-reenvio:intervalo:' . hash('sha256', $email);
        if (RateLimiter::tooManyAttempts($chaveEmail, 3) || RateLimiter::tooManyAttempts($chaveIp, 10)) {
            return $this->respostaLimiteReenvio(max(
                RateLimiter::availableIn($chaveEmail),
                RateLimiter::availableIn($chaveIp),
            ));
        }
        if (RateLimiter::tooManyAttempts($chaveIntervalo, 1)) {
            return response()->json([
                'email' => $email,
                'mensagem' => 'Solicitação recebida. Se a confirmação puder ser enviada, você receberá um código por e-mail.',
            ], 201);
        }
        RateLimiter::hit($chaveEmail, 900);
        RateLimiter::hit($chaveIp, 900);
        RateLimiter::hit($chaveIntervalo, 30);

        DB::table('cadastros_pendentes')->where('expira_em', '<=', now())->delete();
        if (! Usuario::whereRaw('LOWER(email) = ?', [$email])->exists()) {
            $codigo = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            $nome = $dados['nome'] ?? $dados['responsavel'] ?? $dados['razaoSocial'] ?? 'Usuário';
            try {
                DB::table('cadastros_pendentes')->updateOrInsert(
                    ['email' => $email],
                    [
                        'id' => (string) Str::uuid(),
                        'nome' => $nome,
                        'senha_hash' => Hash::make($dados['senha']),
                        'perfil' => $dados['tipo'],
                        'telefone' => $dados['telefone'] ?? '',
                        'razao_social' => $dados['razaoSocial'] ?? $dados['nome'] ?? 'Organização',
                        'cnpj' => $dados['cnpj'] ?? '',
                        'responsavel' => $dados['responsavel'] ?? $dados['nome'] ?? '',
                        'aceitou_termos' => true,
                        'codigo_hash' => hash_hmac('sha256', $codigo, (string) config('app.key')),
                        'tentativas' => 0,
                        'codigo_expira_em' => now()->addMinutes(10),
                        'ultimo_envio_em' => now(),
                        'expira_em' => now()->addDay(),
                        'criado_em' => now(),
                        'atualizado_em' => now(),
                    ],
                );
                if ($this->smtpConfigurado()) {
                    Mail::to($email)->send(new CodigoVerificacaoMailable($codigo, $nome));
                }
            } catch (\Throwable) {
                // A resposta genérica evita revelar se o endereço já possui conta.
            }
        }

        return response()->json([
            'email' => $email,
            'mensagem' => 'Solicitação recebida. Se a confirmação puder ser enviada, você receberá um código por e-mail.',
        ], 201);
    }

    public function atualizarCadastroPendente(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'emailAtual' => 'required|email|max:160',
            'email' => 'required|email|max:160',
            'senha' => 'required|string|min:8|max:255',
            'tipo' => 'required|in:EMPRESA_DOADORA,ORGANIZACAO_RECEPTORA',
            'telefone' => 'nullable|string|max:30',
            'aceitouTermos' => 'required|boolean',
            'nome' => 'nullable|string|max:160',
            'razaoSocial' => 'nullable|string|max:160',
            'cnpj' => 'nullable|string|max:30',
            'responsavel' => 'nullable|string|max:160',
        ]);

        if (! $dados['aceitouTermos']) {
            return response()->json(['mensagem' => 'É necessário aceitar os termos.'], 422);
        }

        $emailAtual = strtolower($dados['emailAtual']);
        $emailNovo = strtolower($dados['email']);
        $usuario = Usuario::where('email', $emailAtual)->where('email_verificado', false)->first();
        if (! $usuario || ! Hash::check($dados['senha'], $usuario->senha_hash)) {
            return response()->json([
                'mensagem' => 'Não foi possível atualizar o cadastro pendente. Confira a senha e o endereço atual.',
            ], 422);
        }

        if (Usuario::where('email', $emailNovo)->where('id', '!=', $usuario->id)->exists()) {
            return response()->json(['mensagem' => 'Já existe uma conta com este e-mail.'], 409);
        }

        $emailAlterado = $emailAtual !== $emailNovo;
        DB::transaction(function () use ($dados, $emailNovo, $emailAlterado, $usuario): void {
            $usuario->update([
                'nome' => $dados['nome'] ?? $dados['responsavel'] ?? $dados['razaoSocial'] ?? 'Usuário',
                'email' => $emailNovo,
                'perfil' => $dados['tipo'],
                'telefone' => $dados['telefone'] ?? '',
            ]);

            Organizacao::where('usuario_id', $usuario->id)->update([
                'tipo' => $dados['tipo'] === 'EMPRESA_DOADORA' ? 'EMPRESA' : 'ONG',
                'razao_social' => $dados['razaoSocial'] ?? $dados['nome'] ?? 'Organização',
                'cnpj' => $dados['cnpj'] ?? '',
                'responsavel' => $dados['responsavel'] ?? $dados['nome'] ?? '',
            ]);

            if ($emailAlterado) {
                DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->delete();
            }
        });

        $resultadoCodigo = $this->emitirCodigo($usuario->fresh(), $emailAlterado);

        return response()->json([
            'usuario' => $this->usuarioPublico($usuario->fresh()),
            'emailAlterado' => $emailAlterado,
            'verificacaoEmailEnviada' => $resultadoCodigo['enviado'],
            'codigoRenovado' => $resultadoCodigo['codigoRenovado'],
            'mensagem' => $emailAlterado
                ? 'E-mail atualizado. Um código foi enviado para o novo endereço.'
                : 'Cadastro atualizado. O código de verificação foi enviado para o endereço cadastrado.',
        ]);
    }

    public function entrar(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'email' => 'required|email',
            'senha' => 'required|string',
        ]);

        $email = strtolower(trim($dados['email']));
        $usuario = Usuario::where('email', $email)->first();
        if (! $usuario) {
            $pendente = DB::table('cadastros_pendentes')->where('email', $email)->exists();
            if ($pendente) {
                return response()->json([
                    'codigo' => 'CADASTRO_AGUARDANDO_CONFIRMACAO',
                    'mensagem' => 'Seu cadastro ainda aguarda a confirmação do e-mail.',
                ], 403);
            }
            return response()->json([
                'codigo' => 'CONTA_NAO_ENCONTRADA',
                'mensagem' => 'Conta não encontrada com este e-mail.',
            ], 404);
        }
        if (! Hash::check($dados['senha'], $usuario->senha_hash) || $usuario->bloqueado || $usuario->excluido_em || ! $usuario->email_verificado) {
            return response()->json(['mensagem' => 'E-mail ou senha inválidos.'], 401);
        }

        $usuario->tokens()->delete();
        $token = $usuario->createToken('nexodoa-angular')->plainTextToken;

        return response()->json(['usuario' => $this->usuarioPublico($usuario), 'token' => $token]);
    }

    public function verificarEmail(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'email' => 'required|email',
            'codigo' => ['required', 'string', 'regex:/^[0-9]{6}$/'],
        ]);

        $chavesLimite = $this->chavesTentativaVerificacao($request, strtolower($dados['email']));
        foreach ($chavesLimite as $chave => $limite) {
            if (RateLimiter::tooManyAttempts($chave, $limite)) {
                return response()->json([
                    'codigo' => 'LIMITE_TENTATIVAS',
                    'mensagem' => 'Muitas tentativas de confirmação. Aguarde alguns minutos e tente novamente.',
                    'aguardarSegundos' => RateLimiter::availableIn($chave),
                ], 429);
            }
        }

        $email = strtolower(trim($dados['email']));
        if (DB::table('cadastros_pendentes')->where('email', $email)->exists()) {
            return $this->confirmarCadastroPendente($email, $dados['codigo'], $chavesLimite);
        }

        $resultado = DB::transaction(function () use ($dados, $email): array {
            $usuario = Usuario::where('email', $email)->lockForUpdate()->first();
            if (! $usuario) {
                return ['estado' => 'invalido'];
            }
            if ($usuario->email_verificado) {
                $hashInformado = hash_hmac('sha256', $dados['codigo'], (string) config('app.key'));
                $tokenConsumido = DB::table('tokens_verificacao_email')
                    ->where('usuario_id', $usuario->id)
                    ->where('token_hash', $hashInformado)
                    ->whereNotNull('usado_em')
                    ->exists();
                return ['estado' => $tokenConsumido ? 'utilizado' : 'invalido'];
            }

            $token = DB::table('tokens_verificacao_email')
                ->where('usuario_id', $usuario->id)
                ->lockForUpdate()
                ->first();
            if (! $token || $token->usado_em) {
                return ['estado' => 'invalido'];
            }
            if (strtotime($token->expira_em) < time()) {
                return ['estado' => 'expirado'];
            }
            $dadosToken = (array) $token;
            $codigoCifrado = $dadosToken['token_cifrado'] ?? null;
            $hashCodigo = filled($codigoCifrado)
                ? hash_hmac('sha256', $dados['codigo'], (string) config('app.key'))
                : hash('sha256', $dados['codigo']);
            if (! hash_equals($token->token_hash, $hashCodigo)) {
                return ['estado' => 'invalido'];
            }

            DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->update(['usado_em' => now()]);
            $usuario->email_verificado = true;
            $usuario->save();

            return ['estado' => 'confirmado', 'usuario' => $usuario];
        });

        if ($resultado['estado'] === 'invalido') {
            foreach ($chavesLimite as $chave => $_limite) {
                RateLimiter::hit($chave, 900);
            }
            return response()->json([
                'codigo' => 'CODIGO_INVALIDO',
                'mensagem' => 'O código informado está incorreto. Confira os seis dígitos e tente novamente.',
            ], 422);
        }
        if ($resultado['estado'] === 'expirado') {
            return response()->json([
                'codigo' => 'CODIGO_EXPIRADO',
                'mensagem' => 'Este código expirou. Solicite um novo código para continuar.',
            ], 422);
        }
        if ($resultado['estado'] === 'utilizado') {
            return response()->json(['codigo' => 'CODIGO_UTILIZADO', 'mensagem' => 'Este e-mail já foi confirmado.'], 422);
        }
        foreach ($chavesLimite as $chave => $_limite) {
            RateLimiter::clear($chave);
        }

        return response()->json(['mensagem' => 'E-mail confirmado.', 'usuario' => $this->usuarioPublico($resultado['usuario'])]);
    }

    private function confirmarCadastroPendente(string $email, string $codigo, array $chavesLimite): JsonResponse
    {
        $resultado = DB::transaction(function () use ($email, $codigo): array {
            $cadastro = DB::table('cadastros_pendentes')->where('email', $email)->lockForUpdate()->first();
            if (! $cadastro) {
                return ['estado' => 'invalido'];
            }
            if (now()->greaterThanOrEqualTo($cadastro->expira_em)
                || now()->greaterThanOrEqualTo($cadastro->codigo_expira_em)) {
                return ['estado' => 'expirado'];
            }
            if ((int) $cadastro->tentativas >= 5) {
                return ['estado' => 'limite'];
            }

            $hashCodigo = hash_hmac('sha256', $codigo, (string) config('app.key'));
            if (! hash_equals($cadastro->codigo_hash, $hashCodigo)) {
                DB::table('cadastros_pendentes')->where('id', $cadastro->id)->increment('tentativas');
                return ['estado' => 'invalido'];
            }
            if (Usuario::whereRaw('LOWER(email) = ?', [$email])->exists()) {
                DB::table('cadastros_pendentes')->where('id', $cadastro->id)->delete();
                return ['estado' => 'invalido'];
            }

            $usuario = Usuario::create([
                'id' => (string) Str::uuid(),
                'nome' => $cadastro->nome,
                'email' => $cadastro->email,
                'senha_hash' => $cadastro->senha_hash,
                'perfil' => $cadastro->perfil,
                'telefone' => $cadastro->telefone,
                'email_verificado' => true,
                'bloqueado' => false,
                'aceitou_termos' => $cadastro->aceitou_termos,
                'criado_em' => now(),
            ]);
            Organizacao::create([
                'id' => (string) Str::uuid(),
                'usuario_id' => $usuario->id,
                'tipo' => $cadastro->perfil === 'EMPRESA_DOADORA' ? 'EMPRESA' : 'ONG',
                'razao_social' => $cadastro->razao_social,
                'cnpj' => $cadastro->cnpj,
                'responsavel' => $cadastro->responsavel,
                'criado_em' => now(),
            ]);
            DB::table('tokens_verificacao_email')->insert([
                'token_hash' => hash_hmac('sha256', $codigo, (string) config('app.key')),
                'token_cifrado' => null,
                'usuario_id' => $usuario->id,
                'expira_em' => now()->addMinutes(10),
                'usado_em' => now(),
                'criado_em' => now(),
            ]);
            DB::table('cadastros_pendentes')->where('id', $cadastro->id)->delete();

            return [
                'estado' => 'confirmado',
                'usuario' => $usuario,
                'token' => $usuario->createToken('nexodoa-angular')->plainTextToken,
            ];
        });

        if ($resultado['estado'] === 'invalido') {
            foreach ($chavesLimite as $chave => $_limite) {
                RateLimiter::hit($chave, 900);
            }
            return response()->json([
                'codigo' => 'CODIGO_INVALIDO',
                'mensagem' => 'O código informado está incorreto. Confira os seis dígitos e tente novamente.',
            ], 422);
        }
        if ($resultado['estado'] === 'expirado') {
            return response()->json([
                'codigo' => 'CODIGO_EXPIRADO',
                'mensagem' => 'Este código expirou. Solicite um novo código para continuar.',
            ], 422);
        }
        if ($resultado['estado'] === 'limite') {
            return response()->json([
                'codigo' => 'LIMITE_TENTATIVAS',
                'mensagem' => 'Muitas tentativas de confirmação. Solicite um novo código para continuar.',
            ], 429);
        }
        foreach ($chavesLimite as $chave => $_limite) {
            RateLimiter::clear($chave);
        }

        return response()->json([
            'mensagem' => 'E-mail confirmado. Sua conta está pronta para uso.',
            'usuario' => $this->usuarioPublico($resultado['usuario']),
            'token' => $resultado['token'],
        ]);
    }

    public function reenviarCodigo(Request $request): JsonResponse
    {
        $dados = $request->validate(['email' => 'required|email|max:160']);
        $email = strtolower(trim($dados['email']));
        $chaveIp = 'email-verificacao-reenvio:ip:' . hash('sha256', (string) $request->ip());
        $chaveEmail = 'email-verificacao-reenvio:email:' . hash('sha256', $email);
        $chaveIntervalo = 'email-verificacao-reenvio:intervalo:' . hash('sha256', $email);
        if (RateLimiter::tooManyAttempts($chaveIp, 20)) {
            return $this->respostaLimiteReenvio(RateLimiter::availableIn($chaveIp));
        }
        if (RateLimiter::tooManyAttempts($chaveEmail, 5)) {
            return $this->respostaLimiteReenvio(RateLimiter::availableIn($chaveEmail));
        }
        if (RateLimiter::tooManyAttempts($chaveIntervalo, 1)) {
            return response()->json(['mensagem' => 'Se a confirmação puder ser enviada, você receberá um código por e-mail.']);
        }
        RateLimiter::hit($chaveIp, 900);
        RateLimiter::hit($chaveEmail, 900);
        RateLimiter::hit($chaveIntervalo, 30);

        DB::table('cadastros_pendentes')->where('expira_em', '<=', now())->delete();
        $pendencia = DB::table('cadastros_pendentes')->where('email', $email)->first();
        if ($pendencia && now()->lessThan($pendencia->expira_em)) {
            $codigo = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            DB::table('cadastros_pendentes')->where('id', $pendencia->id)->update([
                'codigo_hash' => hash_hmac('sha256', $codigo, (string) config('app.key')),
                'tentativas' => 0,
                'codigo_expira_em' => now()->addMinutes(10),
                'ultimo_envio_em' => now(),
                'atualizado_em' => now(),
            ]);
            if ($this->smtpConfigurado()) {
                try {
                    Mail::to($email)->send(new CodigoVerificacaoMailable($codigo, $pendencia->nome));
                } catch (\Throwable) {
                }
            }
        } else {
            $usuario = Usuario::whereRaw('LOWER(email) = ?', [$email])->where('email_verificado', false)->first();
            if ($usuario) {
                $ultimoEnvio = DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->value('criado_em');
                if ($ultimoEnvio && strtotime($ultimoEnvio) > time() - 30) {
                    return response()->json(['mensagem' => 'Se a confirmação puder ser enviada, você receberá um código por e-mail.']);
                }
                $this->emitirCodigo($usuario, true);
            }
        }

        return response()->json(['mensagem' => 'Se a confirmação puder ser enviada, você receberá um código por e-mail.']);
    }

    public function sessao(Request $request): JsonResponse
    {
        $usuario = $request->user();
        return response()->json(['usuario' => $usuario ? $this->usuarioPublico($usuario) : null]);
    }

    public function sair(Request $request): JsonResponse
    {
        $request->user()?->currentAccessToken()?->delete();
        return response()->json(['usuario' => null]);
    }

    public function atualizarPerfil(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'nome' => 'required|string|min:2|max:160',
            'telefone' => 'required|string|min:1|max:30',
        ]);
        $usuario = $request->user();
        $usuario->update($dados);

        return response()->json(['usuario' => $this->usuarioPublico($usuario->fresh())]);
    }

    public function atualizarAvatar(Request $request): JsonResponse
    {
        $avatarId = $request->input('avatarId', $request->input('animal'));
        if (! is_string($avatarId) || ! $this->avatarValido($avatarId)) {
            return response()->json(['mensagem' => 'Selecione um avatar válido.'], 400);
        }

        $usuario = $request->user();
        $usuario->update(['avatar_id' => $avatarId]);

        return response()->json(['usuario' => $this->usuarioPublico($usuario->fresh())]);
    }

    public function atualizarFoto(Request $request): JsonResponse
    {
        if (! $request->hasFile('foto')) {
            return response()->json(['mensagem' => 'Use uma imagem JPEG, PNG ou WebP de até 5 MB.'], 400);
        }
        $request->validate(['foto' => 'required|file|max:5120']);
        $arquivo = $request->file('foto');
        $extensoes = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
        $mime = $arquivo->getMimeType();
        if (! isset($extensoes[$mime]) || ! $this->assinaturaImagemValida($arquivo, $mime)) {
            return response()->json(['mensagem' => 'O conteúdo do arquivo não corresponde a uma imagem válida.'], 422);
        }

        $diretorio = public_path('uploads');
        if (! is_dir($diretorio) && ! mkdir($diretorio, 0755, true) && ! is_dir($diretorio)) {
            return response()->json(['mensagem' => 'Não foi possível armazenar a foto.'], 500);
        }

        $usuario = $request->user();
        $anterior = $usuario->foto_url;
        $nome = (string) Str::uuid() . '.' . $extensoes[$mime];
        try {
            $arquivo->move($diretorio, $nome);
            $usuario->update(['foto_url' => '/api/uploads/' . $nome, 'foto' => null]);
        } catch (\Throwable $erro) {
            if (is_file($diretorio . DIRECTORY_SEPARATOR . $nome)) {
                unlink($diretorio . DIRECTORY_SEPARATOR . $nome);
            }
            report($erro);
            return response()->json(['mensagem' => 'Não foi possível armazenar a foto.'], 500);
        }

        $this->removerFotoAnterior($anterior);
        return response()->json(['usuario' => $this->usuarioPublico($usuario->fresh())]);
    }

    public function removerFoto(Request $request): JsonResponse
    {
        $usuario = $request->user();
        $anterior = $usuario->foto_url;
        $usuario->update(['foto_url' => null, 'foto' => null]);
        $this->removerFotoAnterior($anterior);

        return response()->json(['usuario' => $this->usuarioPublico($usuario->fresh())]);
    }

    public function excluirConta(Request $request): \Illuminate\Http\Response|JsonResponse
    {
        $senha = $request->input('senha');
        $usuario = $request->user();
        if (! is_string($senha) || $senha === '' || ! Hash::check($senha, $usuario->senha_hash)) {
            return response()->json([
                'codigo' => 'REAUTENTICACAO_NECESSARIA',
                'mensagem' => 'A senha informada está incorreta.',
            ], 401);
        }

        if ($usuario->perfil === 'ADMIN' && Usuario::where('perfil', 'ADMIN')
            ->where('bloqueado', false)
            ->whereNull('excluido_em')
            ->count() <= 1) {
            return response()->json(['mensagem' => 'Não é possível excluir o último administrador ativo.'], 409);
        }

        $foto = $usuario->foto_url ?: ($usuario->foto
            && ! str_starts_with($usuario->foto, 'animal:')
            && ! str_starts_with($usuario->foto, 'human:') ? $usuario->foto : null);
        $arquivoFoto = null;
        if ($foto && str_starts_with($foto, '/api/uploads/')) {
            $arquivoFoto = public_path('uploads/' . basename($foto));
            if (is_file($arquivoFoto) && ! unlink($arquivoFoto)) {
                return response()->json([
                    'mensagem' => 'Não foi possível concluir a exclusão dos dados pessoais. Tente novamente.',
                ], 500);
            }
        }

        $organizacaoId = DB::table('organizacoes')->where('usuario_id', $usuario->id)->value('id');
        $emailAnonimo = 'excluido+' . Str::uuid() . '@deleted.invalid';
        $senhaAnonima = Hash::make(Str::random(64));
        $agora = now();

        try {
            DB::transaction(function () use ($usuario, $organizacaoId, $emailAnonimo, $senhaAnonima, $agora): void {
                DB::table('sessoes')->where('usuario_id', $usuario->id)->delete();
                DB::table('personal_access_tokens')->where('tokenable_id', $usuario->id)->delete();
                DB::table('tokens_recuperacao')->where('usuario_id', $usuario->id)->delete();
                DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->delete();
                DB::table('tokens_alteracao_email')->where('usuario_id', $usuario->id)->delete();
                DB::table('preferencias_usuario')->where('usuario_id', $usuario->id)->delete();

                if ($organizacaoId) {
                    DB::table('interesses')->where('organizacao_id', $organizacaoId)->delete();
                    DB::table('preferencias_notificacao')->where('organizacao_id', $organizacaoId)->delete();
                    DB::table('notificacoes_internas')->where('organizacao_id', $organizacaoId)->delete();
                    DB::table('organizacoes')->where('id', $organizacaoId)->update([
                        'razao_social' => 'Organização excluída', 'cnpj' => '', 'responsavel' => '',
                        'endereco' => '', 'cidade' => '', 'estado' => '', 'descricao' => '', 'ativa' => false,
                    ]);
                }

                DB::table('denuncias_usuarios')->where('denunciante_id', $usuario->id)->update(['denunciante_id' => null]);
                DB::table('moderacao_auditoria')->where('ator_id', $usuario->id)->update(['ator_id' => null]);
                DB::table('logs_administrativos')->where('administrador_id', $usuario->id)->update(['administrador_id' => null]);
                DB::table('historico_doacoes')->where('usuario_id', $usuario->id)->update(['usuario_id' => null]);
                DB::table('notificacoes')->where('destinatario_email', $usuario->email)
                    ->update(['destinatario_email' => $emailAnonimo]);
                DB::table('moderacao_recursos')->where('usuario_id', $usuario->id)->update([
                    'informacao_adicional' => 'Informação removida após exclusão da conta.',
                    'expira_em' => $agora,
                    'situacao' => DB::raw("CASE WHEN situacao='PENDENTE' THEN 'REMOVIDA' ELSE situacao END"),
                    'decisao' => DB::raw("CASE WHEN situacao='PENDENTE' THEN 'Recurso encerrado após exclusão da conta.' ELSE decisao END"),
                ]);

                Usuario::where('id', $usuario->id)->update([
                    'nome' => 'Conta excluída', 'email' => $emailAnonimo, 'senha_hash' => $senhaAnonima,
                    'telefone' => '', 'foto' => null, 'avatar_id' => null, 'foto_url' => null,
                    'email_verificado' => false, 'bloqueado' => true, 'aceitou_termos' => false,
                    'excluido_em' => $agora,
                ]);

                DB::table('moderacao_auditoria')->insert([
                    'id' => (string) Str::uuid(), 'ator_id' => null, 'alvo_id' => $usuario->id,
                    'denuncia_id' => null, 'penalidade_id' => null, 'recurso_id' => null,
                    'acao' => 'CONTA_EXCLUIDA',
                    'detalhes' => 'Dados pessoais anonimizados; conteúdo e evidências relacionados foram preservados conforme retenção da plataforma.',
                    'criado_em' => $agora,
                ]);
            });
        } catch (\Throwable $erro) {
            report($erro);
            if ($arquivoFoto && is_file($arquivoFoto)) {
                return response()->json(['mensagem' => 'Não foi possível concluir a exclusão dos dados pessoais. Tente novamente.'], 500);
            }
            return response()->json(['mensagem' => 'Não foi possível concluir a exclusão da conta. Tente novamente.'], 500);
        }

        return response()->noContent();
    }

    public function reportarSuporte(Request $request): JsonResponse
    {
        $assuntoEntrada = $request->input('assunto');
        $descricao = $request->input('descricao');
        if (! is_string($assuntoEntrada) || ! is_string($descricao)) {
            return response()->json(['mensagem' => 'Informe um assunto e uma descrição com pelo menos 20 caracteres.'], 400);
        }
        $assunto = trim((string) preg_replace('/[\r\n]+/', ' ', $assuntoEntrada));
        $descricao = trim($descricao);
        if (mb_strlen($assunto) < 4 || mb_strlen($assunto) > 120 || mb_strlen($descricao) < 20 || mb_strlen($descricao) > 5000) {
            return response()->json(['mensagem' => 'Informe um assunto e uma descrição com pelo menos 20 caracteres.'], 400);
        }

        $destinatario = config('services.support.email');
        if (! filled($destinatario) || ! $this->smtpConfigurado()) {
            return response()->json([
                'codigo' => 'SUPORTE_NAO_CONFIGURADO',
                'mensagem' => 'O canal de suporte por e-mail ainda não está configurado pela plataforma.',
            ], 503);
        }

        $usuario = $request->user();
        try {
            Mail::to($destinatario)->send(new SuporteMailable(
                $assunto,
                $descricao,
                $usuario->id,
                $usuario->nome,
                $usuario->email,
                $usuario->perfil,
            ));
        } catch (\Throwable $erro) {
            report($erro);
            return response()->json([
                'mensagem' => 'Não foi possível encaminhar sua solicitação. Tente novamente mais tarde.',
            ], 503);
        }

        return response()->json(['mensagem' => 'Solicitação encaminhada ao suporte.'], 202);
    }

    public function atualizarSenha(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'senhaAtual' => 'required|string',
            'novaSenha' => 'required|string|min:8|max:255',
        ]);
        $usuario = $request->user();
        if (! Hash::check($dados['senhaAtual'], $usuario->senha_hash)) {
            return response()->json(['mensagem' => 'A senha atual está incorreta.'], 400);
        }
        if (Hash::check($dados['novaSenha'], $usuario->senha_hash)) {
            return response()->json(['mensagem' => 'A nova senha deve ser diferente da atual.'], 400);
        }

        $usuario->update(['senha_hash' => Hash::make($dados['novaSenha'])]);
        $tokenAtual = $usuario->currentAccessToken();
        if ($tokenAtual instanceof PersonalAccessToken) {
            $usuario->tokens()->where('id', '<>', $tokenAtual->getKey())->delete();
        }

        return response()->json(['mensagem' => 'Senha atualizada.']);
    }

    public function sessoes(Request $request): JsonResponse
    {
        $usuario = $request->user();
        $tokens = $usuario->tokens()
            ->where(function ($consulta): void {
                $consulta->whereNull('expires_at')->orWhere('expires_at', '>', now());
            });
        $total = (clone $tokens)->count();
        $tokenAtual = $usuario->currentAccessToken();
        $idTokenAtual = $tokenAtual instanceof PersonalAccessToken ? $tokenAtual->getKey() : null;

        return response()->json([
            'sessaoAtualAtiva' => true,
            'totalAtivas' => max($total, 1),
            'outrasSessoes' => $idTokenAtual ? (clone $tokens)->where('id', '<>', $idTokenAtual)->count() : max($total - 1, 0),
            'historicoAcessosDisponivel' => false,
        ]);
    }

    public function revogarOutrasSessoes(Request $request): JsonResponse
    {
        $usuario = $request->user();
        $tokenAtual = $usuario->currentAccessToken();
        if (! $tokenAtual instanceof PersonalAccessToken) {
            return response()->json(['sessoesRevogadas' => 0]);
        }

        $revogadas = $usuario->tokens()->where('id', '<>', $tokenAtual->getKey())->delete();
        return response()->json(['sessoesRevogadas' => $revogadas]);
    }

    public function solicitarRecuperacao(Request $request): JsonResponse
    {
        $dados = $request->validate(['email' => 'required|email|max:160']);
        $usuario = Usuario::where('email', strtolower($dados['email']))
            ->whereNull('excluido_em')
            ->first();
        $smtp = config('mail.mailers.smtp');
        $smtpConfigurado = config('mail.default') === 'smtp'
            && filled($smtp['host'] ?? null)
            && filled($smtp['username'] ?? null)
            && filled($smtp['password'] ?? null)
            && filled(config('mail.from.address'));

        if ($usuario && $smtpConfigurado) {
            $token = Str::random(64);
            $hash = hash('sha256', $token);
            DB::transaction(function () use ($usuario, $hash): void {
                DB::table('tokens_recuperacao')->where('usuario_id', $usuario->id)->delete();
                DB::table('tokens_recuperacao')->insert([
                    'token_hash' => $hash,
                    'usuario_id' => $usuario->id,
                    'expira_em' => now()->addHour(),
                    'usado_em' => null,
                ]);
            });

            try {
                Mail::to($usuario->email)->send(new RecuperarSenhaMailable($usuario->nome, $token));
            } catch (\Throwable $erro) {
                DB::table('tokens_recuperacao')->where('token_hash', $hash)->delete();
                report($erro);
            }
        }

        return response()->json([
            'mensagem' => 'Se a conta existir, a solicitação será processada. A entrega depende do serviço de e-mail.',
        ]);
    }

    public function redefinirSenha(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'token' => 'required|string|max:128',
            'senha' => 'required|string|min:8|max:255',
        ]);
        $hash = hash('sha256', $dados['token']);

        $redefinida = DB::transaction(function () use ($dados, $hash): bool {
            $token = DB::table('tokens_recuperacao')->where('token_hash', $hash)->lockForUpdate()->first();
            if (! $token || $token->usado_em || now()->greaterThanOrEqualTo($token->expira_em)) {
                return false;
            }

            $usuario = Usuario::where('id', $token->usuario_id)
                ->whereNull('excluido_em')
                ->where('bloqueado', false)
                ->first();
            if (! $usuario) {
                return false;
            }

            $usuario->update(['senha_hash' => Hash::make($dados['senha'])]);
            DB::table('tokens_recuperacao')->where('token_hash', $hash)->update(['usado_em' => now()]);
            DB::table('tokens_recuperacao')->where('usuario_id', $usuario->id)->where('token_hash', '<>', $hash)->delete();
            $usuario->tokens()->delete();

            return true;
        });

        if (! $redefinida) {
            return response()->json(['mensagem' => 'Token inválido ou expirado.'], 400);
        }

        return response()->json(['mensagem' => 'Senha redefinida. Entre novamente com a nova senha.']);
    }

    public function solicitarAlteracaoEmail(Request $request): JsonResponse
    {
        $dados = $request->validate([
            'email' => 'required|string|email|max:160',
            'senha' => 'required|string|max:255',
        ]);
        $email = strtolower(trim($dados['email']));
        $usuario = $request->user();

        if (! Hash::check($dados['senha'], $usuario->senha_hash)) {
            return response()->json([
                'codigo' => 'REAUTENTICACAO_NECESSARIA',
                'mensagem' => 'A senha atual está incorreta.',
            ], 401);
        }
        if ($email === strtolower($usuario->email)) {
            return response()->json(['mensagem' => 'Esse já é o e-mail cadastrado na conta.'], 400);
        }
        if (Usuario::whereRaw('LOWER(email) = ?', [$email])->where('id', '<>', $usuario->id)->exists()) {
            return response()->json([
                'codigo' => 'EMAIL_JA_CADASTRADO',
                'mensagem' => 'Esse e-mail já está associado a outra conta.',
            ], 409);
        }
        if (! $this->smtpConfigurado()) {
            return response()->json([
                'codigo' => 'EMAIL_NAO_CONFIGURADO',
                'mensagem' => 'A alteração depende do envio de e-mail, que não está configurado.',
            ], 503);
        }

        $token = Str::random(64);
        $hash = hash('sha256', $token);
        DB::transaction(function () use ($usuario, $email, $hash): void {
            DB::table('tokens_alteracao_email')->where('usuario_id', $usuario->id)->delete();
            DB::table('tokens_alteracao_email')->insert([
                'token_hash' => $hash,
                'usuario_id' => $usuario->id,
                'novo_email' => $email,
                'expira_em' => now()->addHour(),
                'criado_em' => now(),
            ]);
        });

        try {
            Mail::to($email)->send(new ConfirmarAlteracaoEmailMailable($usuario->nome, $token));
        } catch (\Throwable $erro) {
            DB::table('tokens_alteracao_email')->where('token_hash', $hash)->delete();
            report($erro);

            return response()->json([
                'codigo' => 'FALHA_ENVIO_EMAIL',
                'mensagem' => 'Não foi possível enviar a confirmação ao novo endereço. O e-mail cadastrado não foi alterado.',
            ], 503);
        }

        return response()->json([
            'mensagem' => 'Enviamos um link ao novo endereço. O e-mail da conta só muda após a confirmação.',
        ], 202);
    }

    public function confirmarAlteracaoEmail(Request $request): JsonResponse
    {
        $dados = $request->validate(['token' => 'required|string|max:128']);
        $hash = hash('sha256', $dados['token']);

        try {
            $resultado = DB::transaction(function () use ($hash): int {
                $pendencia = DB::table('tokens_alteracao_email')
                    ->where('token_hash', $hash)
                    ->lockForUpdate()
                    ->first();
                if (! $pendencia || now()->greaterThanOrEqualTo($pendencia->expira_em)) {
                    if ($pendencia) {
                        DB::table('tokens_alteracao_email')->where('token_hash', $hash)->delete();
                    }
                    return 400;
                }

                if (Usuario::whereRaw('LOWER(email) = ?', [strtolower($pendencia->novo_email)])
                    ->where('id', '<>', $pendencia->usuario_id)->exists()) {
                    DB::table('tokens_alteracao_email')->where('token_hash', $hash)->delete();
                    return 409;
                }

                $atualizada = DB::table('usuarios')
                    ->where('id', $pendencia->usuario_id)
                    ->whereNull('excluido_em')
                    ->update(['email' => $pendencia->novo_email, 'email_verificado' => true]);
                if (! $atualizada) {
                    DB::table('tokens_alteracao_email')->where('token_hash', $hash)->delete();
                    return 400;
                }

                DB::table('tokens_alteracao_email')->where('token_hash', $hash)->delete();
                DB::table('tokens_verificacao_email')->where('usuario_id', $pendencia->usuario_id)->delete();
                DB::table('sessoes')->where('usuario_id', $pendencia->usuario_id)->delete();
                DB::table('personal_access_tokens')->where('tokenable_id', $pendencia->usuario_id)->delete();

                return 200;
            });
        } catch (QueryException) {
            DB::table('tokens_alteracao_email')->where('token_hash', $hash)->delete();
            return response()->json(['mensagem' => 'Esse endereço de e-mail já está associado a outra conta.'], 409);
        }

        if ($resultado === 409) {
            return response()->json(['mensagem' => 'Esse endereço de e-mail já está associado a outra conta.'], 409);
        }
        if ($resultado !== 200) {
            return response()->json(['mensagem' => 'O link de confirmação é inválido ou expirou.'], 400);
        }

        return response()->json(['mensagem' => 'O e-mail foi alterado e confirmado. Entre novamente com o novo endereço.']);
    }

    private function smtpConfigurado(): bool
    {
        $smtp = config('mail.mailers.smtp');
        return config('mail.default') === 'smtp'
            && filled($smtp['host'] ?? null)
            && filled($smtp['username'] ?? null)
            && filled($smtp['password'] ?? null)
            && filled(config('mail.from.address'));
    }

    private function avatarValido(string $avatarId): bool
    {
        $animais = [
            'cat', 'dog', 'bear', 'fox', 'panda', 'bunny', 'frog', 'monkey', 'lion', 'tiger',
            'owl', 'koala', 'penguin', 'raccoon', 'deer', 'hedgehog', 'giraffe', 'unicorn', 'butterfly',
        ];
        return in_array($avatarId, $animais, true)
            || (bool) preg_match('/^[fm]-(0[1-9]|1[0-9]|2[0-8])$/', $avatarId);
    }

    private function assinaturaImagemValida(UploadedFile $arquivo, string $mime): bool
    {
        $assinatura = file_get_contents($arquivo->getRealPath(), false, null, 0, 12);
        return match ($mime) {
            'image/jpeg' => str_starts_with($assinatura, "\xFF\xD8\xFF"),
            'image/png' => str_starts_with($assinatura, "\x89PNG\r\n\x1A\n"),
            'image/webp' => strlen($assinatura) >= 12
                && substr($assinatura, 0, 4) === 'RIFF'
                && substr($assinatura, 8, 4) === 'WEBP',
            default => false,
        };
    }

    private function removerFotoAnterior(?string $url): void
    {
        if (! $url || ! str_starts_with($url, '/api/uploads/')) {
            return;
        }
        $nome = basename($url);
        if ($nome !== '' && $nome !== '.' && $nome !== '..') {
            $caminho = public_path('uploads/' . $nome);
            if (is_file($caminho)) {
                unlink($caminho);
            }
        }
    }

    private function emitirCodigo(Usuario $usuario, bool $forcarNovo = true): array
    {
        $dadosCodigo = DB::transaction(function () use ($forcarNovo, $usuario): array {
            Usuario::whereKey($usuario->id)->lockForUpdate()->first();
            $token = DB::table('tokens_verificacao_email')
                ->where('usuario_id', $usuario->id)
                ->lockForUpdate()
                ->first();

            $dadosToken = $token ? (array) $token : [];
            if (! $forcarNovo && $token && ! $dadosToken['usado_em'] && strtotime($dadosToken['expira_em']) >= time() && filled($dadosToken['token_cifrado'] ?? null)) {
                try {
                    return ['codigo' => Crypt::decryptString($dadosToken['token_cifrado']), 'codigoRenovado' => false];
                } catch (\Throwable) {
                    // A corrupted legacy token is replaced with a fresh code.
                }
            }

            $codigo = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            DB::table('tokens_verificacao_email')->where('usuario_id', $usuario->id)->delete();
            DB::table('tokens_verificacao_email')->insert([
                'token_hash' => hash_hmac('sha256', $codigo, (string) config('app.key')),
                'token_cifrado' => Crypt::encryptString($codigo),
                'usuario_id' => $usuario->id,
                'expira_em' => now()->addMinutes(10),
                'usado_em' => null,
                'criado_em' => now(),
            ]);

            return ['codigo' => $codigo, 'codigoRenovado' => true];
        });

        $transportador = (string) config('mail.default');
        if (in_array($transportador, ['log', 'array'], true)) {
            return ['enviado' => false, 'codigoRenovado' => $dadosCodigo['codigoRenovado']];
        }

        try {
            Mail::to($usuario->email)->send(new CodigoVerificacaoMailable($dadosCodigo['codigo'], $usuario->nome));
            return ['enviado' => true, 'codigoRenovado' => $dadosCodigo['codigoRenovado']];
        } catch (\Throwable) {
            return ['enviado' => false, 'codigoRenovado' => $dadosCodigo['codigoRenovado']];
        }
    }

    private function chavesTentativaVerificacao(Request $request, string $email): array
    {
        return [
            'email-verificacao:email:' . hash('sha256', $email) => 12,
            'email-verificacao:ip:' . hash('sha256', (string) $request->ip()) => 50,
        ];
    }

    private function respostaLimiteReenvio(int $aguardar): JsonResponse
    {
        return response()->json([
            'codigo' => 'LIMITE_TENTATIVAS',
            'mensagem' => 'Você solicitou códigos recentemente. Aguarde um pouco antes de tentar novamente.',
            'aguardarSegundos' => $aguardar,
        ], 429);
    }

    private function usuarioPublico(Usuario $usuario): array
    {
        $fotoLegada = $usuario->foto && ! str_starts_with($usuario->foto, 'animal:') && ! str_starts_with($usuario->foto, 'human:')
            ? $usuario->foto
            : null;
        $avatarLegado = $usuario->foto && (str_starts_with($usuario->foto, 'animal:') || str_starts_with($usuario->foto, 'human:'))
            ? substr($usuario->foto, strpos($usuario->foto, ':') + 1)
            : null;
        $avatarId = $this->avatarValido((string) $usuario->avatar_id)
            ? $usuario->avatar_id
            : ($this->avatarValido((string) $avatarLegado) ? $avatarLegado : 'cat');
        $fotoUrl = $usuario->foto_url ?: $fotoLegada;

        return [
            'id' => $usuario->id,
            'nome' => $usuario->nome,
            'email' => $usuario->email,
            'emailVerificado' => (bool) $usuario->email_verificado,
            'perfil' => $usuario->perfil,
            'telefone' => $usuario->telefone,
            'avatarId' => $avatarId,
            'fotoUrl' => $fotoUrl,
            'tipoImagem' => $fotoUrl ? 'foto' : 'avatar',
            'foto' => $fotoUrl ?: ((str_starts_with($avatarId, 'f-') || str_starts_with($avatarId, 'm-')) ? 'human:' : 'animal:') . $avatarId,
        ];
    }
}
