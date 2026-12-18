import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { catchError, forkJoin, firstValueFrom, of } from 'rxjs';
import {
  DenunciaAdministracao,
  DoacaoAdministracao,
  EmpresaAdministracao,
  NotificacaoAdministracao,
} from '../../../modelos/administracao';
import { AdministracaoServico } from '../../../servicos/administracao.servico';

@Component({
  imports: [DatePipe],
  standalone: true,
  selector: 'app-painel-administrativo',
  templateUrl: './painel.html',
})
export class PainelAdministrativo implements OnInit {
  private readonly administracao = inject(AdministracaoServico);
  private readonly alteracoes = inject(ChangeDetectorRef);
  protected metricas: { valor: number; rotulo: string; icone: string }[] = [];
  protected situacoesDoacoes: { nome: string; quantidade: number; altura: number }[] = [];
  protected historico: { texto: string; data: string }[] = [];
  protected carregando = true;
  protected erro = '';

  async ngOnInit(): Promise<void> {
    try {
      const { empresas, doacoes, denuncias, notificacoes, resumo, logs } = await firstValueFrom(
        forkJoin({
          empresas: this.administracao.listarEmpresas().pipe(catchError(() => of([]))),
          doacoes: this.administracao.listarDoacoes().pipe(catchError(() => of([]))),
          denuncias: this.administracao.listarDenuncias().pipe(catchError(() => of([]))),
          notificacoes: this.administracao.listarNotificacoes().pipe(catchError(() => of([]))),
          resumo: this.administracao.obterResumo().pipe(catchError(() => of({}))),
          logs: this.administracao.listarLogs().pipe(catchError(() => of([]))),
        }),
      );
      this.atualizarMetricas(empresas, doacoes, denuncias, notificacoes);
      this.historico = logs.slice(0, 5).map((log) => ({
        texto: `${log.acao}${log.detalhes ? `: ${log.detalhes}` : ''}`,
        data: log.criadoEm,
      }));
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(
        erro,
        'Não foi possível carregar os indicadores administrativos.',
      );
    } finally {
      this.carregando = false;
      this.alteracoes.detectChanges();
    }
  }

  private atualizarMetricas(
    empresas: EmpresaAdministracao[],
    doacoes: DoacaoAdministracao[],
    denuncias: DenunciaAdministracao[],
    notificacoes: NotificacaoAdministracao[],
  ): void {
    this.metricas = [
      { valor: empresas.length, rotulo: 'Empresas cadastradas', icone: '▦' },
      {
        valor: empresas.filter((empresa) => empresa.ativa).length,
        rotulo: 'Empresas ativas',
        icone: '▣',
      },
      { valor: doacoes.length, rotulo: 'Doações publicadas', icone: '▰' },
      {
        valor: doacoes.filter((doacao) => doacao.situacao === 'CONCLUIDA').length,
        rotulo: 'Doações concluídas',
        icone: '●',
      },
      {
        valor: denuncias.filter((denuncia) => denuncia.situacao === 'ABERTA').length,
        rotulo: 'Denúncias abertas',
        icone: '⚑',
      },
      {
        valor: notificacoes.filter((aviso) => aviso.resultado === 'SUCESSO').length,
        rotulo: 'E-mails enviados',
        icone: '♧',
      },
    ];

    const situacoes: [string, DoacaoAdministracao['situacao']][] = [
      ['Disponível', 'DISPONIVEL'],
      ['Em negociação', 'EM_NEGOCIACAO'],
      ['Concluída', 'CONCLUIDA'],
      ['Cancelada', 'CANCELADA'],
      ['Expirada', 'EXPIRADA'],
    ];
    const quantidades = situacoes.map(
      ([, situacao]) =>
        doacoes.filter((doacao) => doacao.situacao === situacao).length,
    );
    const maior = Math.max(1, ...quantidades);
    this.situacoesDoacoes = situacoes.map(([nome], indice) => ({
      nome,
      quantidade: quantidades[indice],
      altura: Math.round((quantidades[indice] / maior) * 100),
    }));

    this.historico = [
      ...denuncias.map((denuncia) => ({
        texto: `Denúncia: ${denuncia.motivo} (${denuncia.situacao})`,
        data: denuncia.criadoEm,
      })),
      ...notificacoes.map((aviso) => ({
        texto: `E-mail ${aviso.resultado === 'SUCESSO' ? 'enviado' : 'com falha'}: ${aviso.donation.titulo}`,
        data: aviso.criadoEm,
      })),
    ]
      .sort((a, b) => Date.parse(b.data) - Date.parse(a.data))
      .slice(0, 5);
  }
}
