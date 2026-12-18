import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { urlApi } from '../configuracao-api';
import {
  DadosCadastro,
  PerfilDemonstracao,
  RespostaAutenticacao,
  Usuario,
} from '../modelos/autenticacao';
import type { AvatarId } from './avatar.servico';

@Injectable({ providedIn: 'root' })
export class AutenticacaoServico {
  private readonly http = inject(HttpClient);
  private versaoUsuario = 0;
  readonly usuario = signal<Usuario | null>(null);

  entrar(email: string, senha: string): Observable<RespostaAutenticacao> {
    return this.http
      .post<RespostaAutenticacao>(`${urlApi}/auth/entrar`, { email, senha })
      .pipe(tap(({ usuario, token }) => {
        if (token) localStorage.setItem('nexodoa_token', token);
        this.definirUsuario(usuario);
      }));
  }

  demonstracaoHabilitada(): Observable<{ habilitado: boolean }> {
    return this.http.get<{ habilitado: boolean }>(`${urlApi}/auth/demo`);
  }

  entrarDemonstracao(perfil: PerfilDemonstracao): Observable<RespostaAutenticacao> {
    return this.http
      .post<RespostaAutenticacao>(`${urlApi}/auth/demo`, { perfil })
      .pipe(tap(({ usuario }) => this.definirUsuario(usuario)));
  }

  cadastrar(dados: DadosCadastro): Observable<{ email: string; mensagem: string }> {
    return this.http.post<{ email: string; mensagem: string }>(`${urlApi}/auth/cadastrar`, dados);
  }

  carregarSessao(): Observable<RespostaAutenticacao> {
    const versao = this.versaoUsuario;
    return this.http
      .get<RespostaAutenticacao>(`${urlApi}/auth/sessao`)
      .pipe(
        tap(({ usuario }) => {
          if (versao === this.versaoUsuario) this.definirUsuario(usuario);
        }),
      );
  }

  atualizarAvatar(avatarId: AvatarId): Observable<RespostaAutenticacao> {
    return this.http
      .patch<RespostaAutenticacao>(`${urlApi}/usuarios/me/avatar`, { avatarId })
      .pipe(tap(({ usuario }) => this.definirUsuario(usuario)));
  }

  atualizarPerfil(dados: { nome: string; telefone: string }): Observable<RespostaAutenticacao> {
    return this.http
      .patch<RespostaAutenticacao>(`${urlApi}/usuarios/me`, dados)
      .pipe(tap(({ usuario }) => this.definirUsuario(usuario)));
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
      .pipe(tap(({ usuario }) => this.definirUsuario(usuario)));
  }

  removerFoto(): Observable<RespostaAutenticacao> {
    return this.http
      .delete<RespostaAutenticacao>(`${urlApi}/usuarios/me/foto`)
      .pipe(tap(({ usuario }) => this.definirUsuario(usuario)));
  }

  sair(): Observable<void> {
    return this.http.post<void>(`${urlApi}/auth/sair`, {}).pipe(
      tap(() => {
        localStorage.removeItem('nexodoa_token');
        this.definirUsuario(null);
      }),
    );
  }

  excluirConta(senha: string): Observable<void> {
    return this.http.delete<void>(`${urlApi}/usuarios/me`, { body: { senha } }).pipe(
      tap(() => {
        localStorage.removeItem('nexodoa_token');
        this.definirUsuario(null);
      }),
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

  verificarCodigoEmail(email: string, codigo: string): Observable<{ usuario: Usuario; mensagem: string; token?: string }> {
    return this.http.post<{ usuario: Usuario; mensagem: string; token?: string }>(
      `${urlApi}/auth/verificar-email`,
      { email, codigo },
    ).pipe(tap(({ usuario, token }) => {
      if (!token) return;
      localStorage.setItem('nexodoa_token', token);
      this.definirUsuario(usuario);
    }));
  }

  reenviarVerificacao(email: string): Observable<{ mensagem: string }> {
    return this.http.post<{ mensagem: string }>(
      `${urlApi}/auth/reenviar-verificacao`,
      { email },
    );
  }

  confirmarAlteracaoEmail(token: string): Observable<{ mensagem: string }> {
    return this.http
      .post<{ mensagem: string }>(`${urlApi}/auth/confirmar-alteracao-email`, { token })
      .pipe(tap(() => {
        localStorage.removeItem('nexodoa_token');
        this.definirUsuario(null);
      }));
  }

  mensagemErro(erro: unknown, padrao: string): string {
    if (erro instanceof HttpErrorResponse) {
      if (erro.status === 0) {
        return 'Não foi possível comunicar com o servidor. Verifique a conexão e tente novamente.';
      }
      const mensagem = erro.error?.mensagem;
      if (typeof mensagem === 'string') {
        return mensagem;
      }
    }
    return padrao;
  }

  private definirUsuario(usuario: Usuario | null): void {
    this.versaoUsuario++;
    this.usuario.set(usuario);
  }
}
