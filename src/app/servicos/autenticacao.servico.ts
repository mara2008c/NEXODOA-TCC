import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { urlApi } from '../configuracao';
import {
  DadosCadastro,
  RespostaAutenticacao,
  Usuario,
} from '../modelos/autenticacao';

@Injectable({ providedIn: 'root' })
export class AutenticacaoServico {
  private readonly http = inject(HttpClient);
  readonly usuario = signal<Usuario | null>(null);

  entrar(email: string, senha: string): Observable<RespostaAutenticacao> {
    return this.http
      .post<RespostaAutenticacao>(`${urlApi}/auth/entrar`, { email, senha })
      .pipe(tap(({ usuario }) => this.usuario.set(usuario)));
  }

  cadastrar(dados: DadosCadastro): Observable<RespostaAutenticacao> {
    return this.http
      .post<RespostaAutenticacao>(`${urlApi}/auth/cadastrar`, dados)
      .pipe(tap(({ usuario }) => this.usuario.set(usuario)));
  }

  carregarSessao(): Observable<RespostaAutenticacao> {
    return this.http
      .get<RespostaAutenticacao>(`${urlApi}/auth/sessao`)
      .pipe(tap(({ usuario }) => this.usuario.set(usuario)));
  }

  atualizarAvatar(animal: string): Observable<RespostaAutenticacao> {
    return this.http
      .patch<RespostaAutenticacao>(`${urlApi}/usuarios/me/avatar`, { animal })
      .pipe(tap(({ usuario }) => this.usuario.set(usuario)));
  }

  atualizarPerfil(dados: { nome: string; telefone: string }): Observable<RespostaAutenticacao> {
    return this.http
      .patch<RespostaAutenticacao>(`${urlApi}/usuarios/me`, dados)
      .pipe(tap(({ usuario }) => this.usuario.set(usuario)));
  }

  atualizarSenha(senhaAtual: string, novaSenha: string): Observable<{ mensagem: string }> {
    return this.http.patch<{ mensagem: string }>(`${urlApi}/usuarios/me/senha`, {
      senhaAtual,
      novaSenha,
    });
  }

  atualizarFoto(arquivo: File): Observable<RespostaAutenticacao> {
    const dados = new FormData();
    dados.append('foto', arquivo, arquivo.name);
    return this.http
      .post<RespostaAutenticacao>(`${urlApi}/usuarios/me/foto`, dados)
      .pipe(tap(({ usuario }) => this.usuario.set(usuario)));
  }

  removerFoto(): Observable<RespostaAutenticacao> {
    return this.http
      .delete<RespostaAutenticacao>(`${urlApi}/usuarios/me/foto`)
      .pipe(tap(({ usuario }) => this.usuario.set(usuario)));
  }

  sair(): Observable<void> {
    return this.http.post<void>(`${urlApi}/auth/sair`, {}).pipe(
      tap(() => this.usuario.set(null)),
    );
  }

  solicitarRecuperacao(email: string): Observable<{ mensagem: string }> {
    return this.http.post<{ mensagem: string }>(
      `${urlApi}/auth/solicitar-recuperacao`,
      { email },
    );
  }

  redefinirSenha(token: string, senha: string): Observable<void> {
    return this.http.post<void>(`${urlApi}/auth/redefinir-senha`, {
      token,
      senha,
    });
  }

  verificarEmail(token: string): Observable<{ mensagem: string }> {
    return this.http.post<{ mensagem: string }>(
      `${urlApi}/auth/verificar-email`,
      { token },
    );
  }

  reenviarVerificacao(email: string): Observable<{ mensagem: string }> {
    return this.http.post<{ mensagem: string }>(
      `${urlApi}/auth/reenviar-verificacao`,
      { email },
    );
  }

  mensagemErro(erro: unknown, padrao: string): string {
    if (erro instanceof HttpErrorResponse) {
      const mensagem = erro.error?.mensagem;
      if (typeof mensagem === 'string') {
        return mensagem;
      }
    }
    return padrao;
  }
}
