import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  CategoriaAdministracao,
  DenunciaAdministracao,
  DoacaoAdministracao,
  EmpresaAdministracao,
  NotificacaoAdministracao,
} from '../modelos/administracao';
import { urlApi } from '../configuracao';

@Injectable({ providedIn: 'root' })
export class AdministracaoServico {
  private readonly http = inject(HttpClient);

  listarCategorias(): Observable<CategoriaAdministracao[]> {
    return this.http.get<CategoriaAdministracao[]>(
      `${urlApi}/admin/categorias`,
    );
  }

  criarCategoria(dados: { nome: string; descricao?: string }) {
    return this.http.post<CategoriaAdministracao>(
      `${urlApi}/admin/categorias`,
      dados,
    );
  }

  atualizarCategoria(
    id: string,
    dados: { nome?: string; descricao?: string; ativa?: boolean },
  ) {
    return this.http.patch<CategoriaAdministracao>(
      `${urlApi}/admin/categorias/${id}`,
      dados,
    );
  }

  listarEmpresas(busca = ''): Observable<EmpresaAdministracao[]> {
    const parametros = busca ? new HttpParams().set('busca', busca) : undefined;
    return this.http.get<EmpresaAdministracao[]>(`${urlApi}/admin/empresas`, {
      params: parametros,
    });
  }

  atualizarAtividadeEmpresa(id: string, ativa: boolean) {
    return this.http.patch<EmpresaAdministracao>(
      `${urlApi}/admin/empresas/${id}/ativa`,
      { ativa },
    );
  }

  listarDoacoes(): Observable<DoacaoAdministracao[]> {
    return this.http.get<DoacaoAdministracao[]>(`${urlApi}/admin/doacoes`);
  }

  cancelarDoacao(id: string) {
    return this.http.post<{ id: string; situacao: string }>(
      `${urlApi}/admin/doacoes/${id}/cancelar`,
      {},
    );
  }

  listarDenuncias(): Observable<DenunciaAdministracao[]> {
    return this.http.get<DenunciaAdministracao[]>(
      `${urlApi}/admin/denuncias`,
    );
  }

  atualizarSituacaoDenuncia(
    id: string,
    situacao: DenunciaAdministracao['situacao'],
  ) {
    return this.http.patch<DenunciaAdministracao>(
      `${urlApi}/admin/denuncias/${id}/situacao`,
      { situacao },
    );
  }

  obterResumo() {
    return this.http.get<Record<string, number>>(`${urlApi}/admin/resumo`);
  }

  listarLogs() {
    return this.http.get<{ id: string; acao: string; detalhes: string | null; criadoEm: string; administrador: { nome: string; email: string } | null }[]>(`${urlApi}/admin/logs`);
  }

  listarNotificacoes(): Observable<NotificacaoAdministracao[]> {
    return this.http.get<NotificacaoAdministracao[]>(
      `${urlApi}/admin/notificacoes`,
    );
  }

  mensagemErro(erro: unknown, padrao: string): string {
    if (erro instanceof HttpErrorResponse) {
      const mensagem = erro.error?.mensagem;
      if (typeof mensagem === 'string') return mensagem;
    }
    return padrao;
  }
}
