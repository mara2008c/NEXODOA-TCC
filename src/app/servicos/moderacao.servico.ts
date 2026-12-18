import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, timeout } from 'rxjs';
import { urlApi } from '../configuracao-api';
import {
  AuditoriaModeracao,
  DenunciaUsuarioModeracao,
  DetalheDenunciaModeracao,
  PenalidadeModeracao,
  RecursoModeracao,
  ReincidenteModeracao,
  SituacaoDenunciaUsuario,
} from '../modelos/moderacao';

@Injectable({ providedIn: 'root' })
export class ModeracaoServico {
  private readonly tempoLimiteMs = 8000;

  private comTempoLimite<T>(requisicao: Observable<T>): Observable<T> {
    return requisicao.pipe(timeout(this.tempoLimiteMs));
  }
  private readonly http = inject(HttpClient);

  listarDenuncias(): Observable<DenunciaUsuarioModeracao[]> {
    return this.comTempoLimite(this.http.get<DenunciaUsuarioModeracao[]>(
      `${urlApi}/admin/moderacao/denuncias`,
    ))
  }

  obterDenuncia(id: string): Observable<DetalheDenunciaModeracao> {
    return this.http.get<DetalheDenunciaModeracao>(
      `${urlApi}/admin/moderacao/denuncias/${encodeURIComponent(id)}`,
    );
  }

  atualizarPreservacaoEvidencia(
    id: string,
    preservar: boolean,
    motivo: string,
  ): Observable<{ id: string; preservada: boolean; motivoPreservacao: string; retencaoAte: string | null }> {
    return this.http.patch<{ id: string; preservada: boolean; motivoPreservacao: string; retencaoAte: string | null }>(
      `${urlApi}/admin/moderacao/evidencias/${encodeURIComponent(id)}/preservacao`,
      { preservar, motivo },
    );
  }

  atualizarDenuncia(
    id: string,
    dados: { situacao: SituacaoDenunciaUsuario; decisao?: string },
  ): Observable<{ id: string; situacao: SituacaoDenunciaUsuario; decisao: string | null }> {
    return this.http.patch<{ id: string; situacao: SituacaoDenunciaUsuario; decisao: string | null }>(
      `${urlApi}/admin/moderacao/denuncias/${encodeURIComponent(id)}`,
      dados,
    );
  }

  listarPenalidades(): Observable<PenalidadeModeracao[]> {
    return this.comTempoLimite(this.http.get<PenalidadeModeracao[]>(
      `${urlApi}/admin/moderacao/penalidades`,
    ))
  }

  aplicarPenalidade(dados: {
    usuarioId: string;
    tipo: string;
    categoria: string;
    motivo: string;
    denunciaId: string;
    duracaoHoras: number | null;
    observacoes: string;
  }): Observable<{ id: string; tipo: string; situacao: string; expiraEm: string | null }> {
    return this.http.post<{ id: string; tipo: string; situacao: string; expiraEm: string | null }>(
      `${urlApi}/admin/moderacao/penalidades`,
      dados,
    );
  }

  removerPenalidade(id: string, motivo: string): Observable<{ id: string; situacao: string }> {
    return this.http.patch<{ id: string; situacao: string }>(
      `${urlApi}/admin/moderacao/penalidades/${encodeURIComponent(id)}/remover`,
      { motivo },
    );
  }

  listarRecursos(): Observable<RecursoModeracao[]> {
    return this.comTempoLimite(this.http.get<RecursoModeracao[]>(
      `${urlApi}/admin/moderacao/recursos`,
    ))
  }

  decidirRecurso(
    id: string,
    decisao: 'MANTER_PENALIDADE' | 'REMOVER_PENALIDADE',
    motivo: string,
  ): Observable<{ id: string; situacao: string; decisao: string }> {
    return this.http.patch<{ id: string; situacao: string; decisao: string }>(
      `${urlApi}/admin/moderacao/recursos/${encodeURIComponent(id)}`,
      { decisao, motivo },
    );
  }

  listarReincidencias(): Observable<ReincidenteModeracao[]> {
    return this.comTempoLimite(this.http.get<ReincidenteModeracao[]>(
      `${urlApi}/admin/moderacao/reincidencias`,
    ))
  }

  listarAuditoria(): Observable<AuditoriaModeracao[]> {
    return this.comTempoLimite(this.http.get<AuditoriaModeracao[]>(
      `${urlApi}/admin/moderacao/auditoria`,
    ))
  }

  enviarRecurso(dados: {
    email: string;
    senha: string;
    informacao: string;
  }): Observable<{ id: string; token: string; situacao: string; mensagem: string }> {
    return this.http.post<{ id: string; token: string; situacao: string; mensagem: string }>(
      `${urlApi}/moderacao/recursos`,
      dados,
    );
  }

  consultarRecurso(id: string, token: string): Observable<{
    id: string;
    situacao: string;
    decisao: string | null;
    decididaEm: string | null;
  }> {
    return this.http.post<{
      id: string;
      situacao: string;
      decisao: string | null;
      decididaEm: string | null;
    }>(`${urlApi}/moderacao/recursos/${encodeURIComponent(id)}/consulta`, { token });
  }

  mensagemErro(erro: unknown, padrao: string): string {
    if (erro instanceof HttpErrorResponse) {
      const mensagem = erro.error?.mensagem;
      if (typeof mensagem === 'string') return mensagem;
    }
    return padrao;
  }
}
