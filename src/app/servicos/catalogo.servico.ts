import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { urlApi } from '../configuracao-api';
import {
  CategoriaCatalogo,
  DadosEmpresa,
  DadosNovaDoacao,
  DoacaoCatalogo,
  HistoricoDoacao,
  MensagemSolicitacao,
  NotificacaoInterna,
  PreferenciasNotificacao,
  NotificacaoDoacao,
  SolicitacaoDoacao,
  SituacaoDoacao,
  SituacaoSolicitacao,
} from '../modelos/catalogo';

export interface FiltrosCatalogo {
  busca?: string;
  categoriaId?: string;
  cidade?: string;
  estado?: string;
}

@Injectable({ providedIn: 'root' })
export class CatalogoServico {
  private readonly http = inject(HttpClient);

  listarCategorias(): Observable<CategoriaCatalogo[]> {
    return this.http.get<CategoriaCatalogo[]>(`${urlApi}/categorias`);
  }

  listarDoacoes(filtros: FiltrosCatalogo = {}): Observable<DoacaoCatalogo[]> {
    let parametros = new HttpParams();
    for (const [nome, valor] of Object.entries(filtros)) {
      if (valor) parametros = parametros.set(nome, valor);
    }

    return this.http.get<DoacaoCatalogo[]>(`${urlApi}/doacoes`, {
      params: parametros,
    });
  }

  obterDoacao(id: string): Observable<DoacaoCatalogo> {
    return this.http.get<DoacaoCatalogo>(`${urlApi}/doacoes/${id}`);
  }

  listarMinhasDoacoes(): Observable<DoacaoCatalogo[]> {
    return this.http.get<DoacaoCatalogo[]>(`${urlApi}/doacoes/minhas`);
  }

  listarSalvos(): Observable<DoacaoCatalogo[]> {
    return this.http.get<DoacaoCatalogo[]>(`${urlApi}/salvos`);
  }

  salvarDoacao(doacaoId: string): Observable<{ salvo: boolean }> {
    return this.http.post<{ salvo: boolean }>(`${urlApi}/salvos`, { doacaoId });
  }

  removerSalvo(doacaoId: string): Observable<void> {
    return this.http.delete<void>(`${urlApi}/salvos/${encodeURIComponent(doacaoId)}`);
  }

  criarDoacao(
    dados: DadosNovaDoacao,
  ): Observable<DoacaoCatalogo & { notificacoes: { enviadas?: number; disparadas?: number; falhas: number } }> {
    return this.http.post<
      DoacaoCatalogo & { notificacoes: { enviadas?: number; disparadas?: number; falhas: number } }
    >(`${urlApi}/doacoes`, dados);
  }

  atualizarDoacao(
    id: string,
    dados: Partial<DadosNovaDoacao>,
  ): Observable<DoacaoCatalogo> {
    return this.http.patch<DoacaoCatalogo>(`${urlApi}/doacoes/${id}`, dados);
  }

  atualizarSituacao(
    id: string,
    situacao: SituacaoDoacao,
  ): Observable<DoacaoCatalogo> {
    return this.http.patch<DoacaoCatalogo>(
      `${urlApi}/doacoes/${id}/situacao`,
      { situacao },
    );
  }

  cancelarDoacao(id: string): Observable<DoacaoCatalogo> {
    return this.http.delete<DoacaoCatalogo>(`${urlApi}/doacoes/${id}`);
  }

  adicionarImagem(id: string, arquivo: File) {
    const dados = new FormData();
    dados.append('arquivo', arquivo, arquivo.name);
    return this.http.post<{ id: string; url: string }>(
      `${urlApi}/doacoes/${id}/imagens`,
      dados,
    );
  }

  removerImagem(id: string, imagemId: string): Observable<void> {
    return this.http.delete<void>(
      `${urlApi}/doacoes/${id}/imagens/${imagemId}`,
    );
  }

  criarSolicitacao(id: string, quantidadeSolicitada: number, mensagem: string): Observable<SolicitacaoDoacao> {
    return this.http.post<SolicitacaoDoacao>(`${urlApi}/doacoes/${id}/solicitacoes`, {
      quantidadeSolicitada,
      mensagem,
    });
  }

  listarSolicitacoes(): Observable<SolicitacaoDoacao[]> {
    return this.http.get<SolicitacaoDoacao[]>(`${urlApi}/solicitacoes`);
  }

  atualizarSituacaoSolicitacao(id: string, situacao: SituacaoSolicitacao): Observable<SolicitacaoDoacao> {
    return this.http.patch<SolicitacaoDoacao>(`${urlApi}/solicitacoes/${id}/situacao`, { situacao });
  }

  listarMensagensSolicitacao(id: string): Observable<MensagemSolicitacao[]> {
    return this.http.get<MensagemSolicitacao[]>(`${urlApi}/solicitacoes/${id}/mensagens`);
  }

  enviarMensagemSolicitacao(id: string, mensagem: string): Observable<MensagemSolicitacao> {
    return this.http.post<MensagemSolicitacao>(`${urlApi}/solicitacoes/${id}/mensagens`, { mensagem });
  }

  listarHistorico(id: string): Observable<HistoricoDoacao[]> {
    return this.http.get<HistoricoDoacao[]>(`${urlApi}/doacoes/${id}/historico`);
  }

  obterContato(id: string): Observable<{ mensagem: string; codigo: string }> {
    return this.http.get<{ mensagem: string; codigo: string }>(
      `${urlApi}/doacoes/${id}/contato`,
    );
  }

  denunciar(
    doacaoId: string,
    motivo: string,
    descricao?: string,
  ): Observable<{ id: string; situacao: string }> {
    return this.http.post<{ id: string; situacao: string }>(
      `${urlApi}/denuncias`,
      { doacaoId, motivo, ...(descricao?.trim() ? { descricao: descricao.trim() } : {}) },
    );
  }

  denunciarUsuario(
    doacaoId: string,
    dados: {
      categoria: string;
      descricao: string;
      ocorridoEm: string;
      evidencias: File[];
    },
  ): Observable<{ id: string; situacao: string }> {
    const formulario = new FormData();
    formulario.append('categoria', dados.categoria);
    formulario.append('descricao', dados.descricao);
    if (dados.ocorridoEm) formulario.append('ocorridoEm', dados.ocorridoEm);
    for (const evidencia of dados.evidencias) {
      formulario.append('evidencias', evidencia, evidencia.name);
    }
    return this.http.post<{ id: string; situacao: string }>(
      `${urlApi}/doacoes/${encodeURIComponent(doacaoId)}/denuncias-usuario`,
      formulario,
    );
  }

  listarNotificacoes(): Observable<NotificacaoDoacao[]> {
    return this.http.get<NotificacaoDoacao[]>(`${urlApi}/notificacoes`);
  }

  urlImagem(url: string): string {
    return new URL(url, new URL(`${urlApi}/`, window.location.origin)).toString();
  }

  listarMeusInteresses(): Observable<CategoriaCatalogo[]> {
    return this.http.get<CategoriaCatalogo[]>(
      `${urlApi}/empresas/meus-interesses`,
    );
  }

  obterMinhaEmpresa(): Observable<DadosEmpresa> {
    return this.http.get<DadosEmpresa>(`${urlApi}/empresas/me`);
  }

  atualizarMinhaEmpresa(
    dados: Partial<Omit<DadosEmpresa, 'id' | 'ativa'>>,
  ): Observable<DadosEmpresa> {
    return this.http.patch<DadosEmpresa>(`${urlApi}/empresas/me`, dados);
  }

  atualizarMeusInteresses(
    categoriasIds: string[],
  ): Observable<CategoriaCatalogo[]> {
    return this.http.put<CategoriaCatalogo[]>(
      `${urlApi}/empresas/meus-interesses`,
      { categoriasIds },
    );
  }

  obterPreferenciasNotificacao(): Observable<PreferenciasNotificacao> {
    return this.http.get<PreferenciasNotificacao>(`${urlApi}/empresas/preferencias-notificacao`);
  }

  atualizarPreferenciasNotificacao(dados: Partial<PreferenciasNotificacao>): Observable<PreferenciasNotificacao> {
    return this.http.put<PreferenciasNotificacao>(`${urlApi}/empresas/preferencias-notificacao`, dados);
  }

  listarNotificacoesInternas(): Observable<NotificacaoInterna[]> {
    return this.http.get<NotificacaoInterna[]>(`${urlApi}/notificacoes/internas`);
  }

  marcarNotificacaoInternaComoLida(id: string): Observable<{ id: string; lida: boolean }> {
    return this.http.patch<{ id: string; lida: boolean }>(`${urlApi}/notificacoes/internas/${id}/lida`, {});
  }

  marcarTodasNotificacoesInternasComoLidas(): Observable<{ lidas: boolean }> {
    return this.http.patch<{ lidas: boolean }>(`${urlApi}/notificacoes/internas/lidas`, {});
  }

  mensagemErro(erro: unknown, padrao: string): string {
    if (erro instanceof HttpErrorResponse) {
      const mensagem = erro.error?.mensagem;
      if (typeof mensagem === 'string') return mensagem;
    }
    return padrao;
  }
}
