import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { urlApi } from '../configuracao-api';
import {
  EstadoSessoes,
  PreferenciasUsuario,
  RespostaPreferenciasUsuario,
} from '../modelos/preferencias-usuario';

@Injectable({ providedIn: 'root' })
export class ConfiguracoesServico {
  private readonly http = inject(HttpClient);

  obterPreferencias(): Observable<RespostaPreferenciasUsuario> {
    return this.http.get<RespostaPreferenciasUsuario>(
      `${urlApi}/usuarios/me/preferencias`,
    );
  }

  salvarPreferencias(configuracoes: PreferenciasUsuario): Observable<{
    configuracoes: PreferenciasUsuario;
    atualizadoEm: string;
  }> {
    return this.http.put<{ configuracoes: PreferenciasUsuario; atualizadoEm: string }>(
      `${urlApi}/usuarios/me/preferencias`,
      { configuracoes },
    );
  }

  obterSessoes(): Observable<EstadoSessoes> {
    return this.http.get<EstadoSessoes>(`${urlApi}/usuarios/me/sessoes`);
  }

  revogarOutrasSessoes(): Observable<{ sessoesRevogadas: number }> {
    return this.http.delete<{ sessoesRevogadas: number }>(
      `${urlApi}/usuarios/me/sessoes/outras`,
    );
  }

  solicitarAlteracaoEmail(email: string, senha: string): Observable<{ mensagem: string }> {
    return this.http.post<{ mensagem: string }>(
      `${urlApi}/usuarios/me/alteracao-email`,
      { email, senha },
    );
  }

  reportarProblema(dados: { assunto: string; descricao: string }): Observable<{ mensagem: string }> {
    return this.http.post<{ mensagem: string }>(`${urlApi}/suporte`, dados);
  }

  mensagemErro(erro: unknown, padrao: string): string {
    if (erro instanceof HttpErrorResponse) {
      if (erro.status === 0) {
        return 'Não foi possível comunicar com o servidor. Verifique a conexão e tente novamente.';
      }
      const mensagem = erro.error?.mensagem;
      if (typeof mensagem === 'string') return mensagem;
    }
    return padrao;
  }
}
