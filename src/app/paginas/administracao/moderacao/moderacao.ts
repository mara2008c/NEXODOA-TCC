import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { catchError, firstValueFrom, forkJoin, of } from 'rxjs';
import {
  AuditoriaModeracao,
  DenunciaUsuarioModeracao,
  DetalheDenunciaModeracao,
  PenalidadeModeracao,
  RecursoModeracao,
  ReincidenteModeracao,
  SituacaoDenunciaUsuario,
} from '../../../modelos/moderacao';
import { ModeracaoServico } from '../../../servicos/moderacao.servico';

@Component({
  imports: [DatePipe, DecimalPipe],
  standalone: true,
  selector: 'app-moderacao-administrativo',
  templateUrl: './moderacao.html',
})
export class ModeracaoAdministrativo implements OnInit {
  private readonly servico = inject(ModeracaoServico);
  protected denuncias: DenunciaUsuarioModeracao[] = [];
  protected denunciaSelecionada: DetalheDenunciaModeracao | null = null;
  protected penalidades: PenalidadeModeracao[] = [];
  protected recursos: RecursoModeracao[] = [];
  protected reincidencias: ReincidenteModeracao[] = [];
  protected auditoria: AuditoriaModeracao[] = [];
  protected carregando = true;
  protected erro = '';
  protected sucesso = '';
  protected readonly categorias = [
    ['VIOLENCIA_SEXUAL', 'Violência sexual'],
    ['ASSEDIO_SEXUAL', 'Assédio sexual'],
    ['IMPORTUNACAO_SEXUAL', 'Importunação sexual'],
    ['PERSEGUICAO_STALKING', 'Perseguição e stalking'],
    ['AMEACAS_INTIMIDACAO', 'Ameaças e intimidação'],
    ['VIOLENCIA_FISICA', 'Violência física'],
    ['DISCURSO_DE_ODIO_DISCRIMINACAO', 'Discurso de ódio e discriminação'],
    ['EXPLORACAO_ABUSO_MENORES', 'Exploração ou abuso de menores'],
    ['EXTORSAO_CHANTAGEM', 'Extorsão e chantagem'],
    ['DIVULGACAO_INTIMA_NAO_CONSENTIDA', 'Divulgação íntima não consentida'],
    ['FRAUDE_GOLPES', 'Fraude e golpes'],
    ['ASSEDIO_PERSISTENTE', 'Assédio persistente'],
    ['OUTRAS_VIOLACOES_GRAVES', 'Outras violações graves'],
  ];

  async ngOnInit(): Promise<void> {
    await this.carregar();
  }

  async carregar(): Promise<void> {
    this.carregando = true;
    this.erro = '';
    try {
      const resultado = await firstValueFrom(
        forkJoin({
          denuncias: this.servico.listarDenuncias().pipe(catchError(() => of([]))),
          penalidades: this.servico.listarPenalidades().pipe(catchError(() => of([]))),
          recursos: this.servico.listarRecursos().pipe(catchError(() => of([]))),
          reincidencias: this.servico.listarReincidencias().pipe(catchError(() => of([]))),
          auditoria: this.servico.listarAuditoria().pipe(catchError(() => of([]))),
        }),
      );
      this.denuncias = resultado.denuncias;
      this.penalidades = resultado.penalidades;
      this.recursos = resultado.recursos;
      this.reincidencias = resultado.reincidencias;
      this.auditoria = resultado.auditoria;
    } catch (erro) {
      this.erro = this.servico.mensagemErro(erro, 'Não foi possível carregar a Central de Moderação.');
    } finally {
      this.carregando = false;
    }
  }

  async selecionarDenuncia(denuncia: DenunciaUsuarioModeracao): Promise<void> {
    this.erro = '';
    this.sucesso = '';
    try {
      this.denunciaSelecionada = await firstValueFrom(this.servico.obterDenuncia(denuncia.id));
    } catch (erro) {
      this.erro = this.servico.mensagemErro(erro, 'Não foi possível abrir os detalhes da denúncia.');
    }
  }

  async atualizarDenuncia(
    evento: Event,
    situacao: string,
    decisao: string,
  ): Promise<void> {
    evento.preventDefault();
    const denuncia = this.denunciaSelecionada;
    if (!denuncia) return;
    this.erro = '';
    this.sucesso = '';
    try {
      await firstValueFrom(
        this.servico.atualizarDenuncia(denuncia.id, {
          situacao: situacao as SituacaoDenunciaUsuario,
          decisao,
        }),
      );
      this.sucesso = 'Análise da denúncia atualizada.';
      this.denunciaSelecionada = await firstValueFrom(this.servico.obterDenuncia(denuncia.id));
      await this.carregar();
    } catch (erro) {
      this.erro = this.servico.mensagemErro(erro, 'Não foi possível registrar a análise.');
    }
  }

  async aplicarPenalidade(
    evento: Event,
    tipo: string,
    categoria: string,
    motivo: string,
    duracao: string,
    observacoes: string,
  ): Promise<void> {
    evento.preventDefault();
    const denuncia = this.denunciaSelecionada;
    if (!denuncia) return;
    if (denuncia.situacao !== 'CONFIRMADA') {
      this.erro = 'Confirme a violação após analisar as evidências antes de aplicar uma penalidade.';
      return;
    }
    this.erro = '';
    this.sucesso = '';
    try {
      await firstValueFrom(
        this.servico.aplicarPenalidade({
          usuarioId: denuncia.denunciado.id,
          tipo,
          categoria,
          motivo,
          denunciaId: denuncia.id,
          duracaoHoras: duracao ? Number(duracao) : null,
          observacoes,
        }),
      );
      this.sucesso = 'Medida administrativa aplicada e registrada na auditoria.';
      await this.carregar();
    } catch (erro) {
      this.erro = this.servico.mensagemErro(erro, 'Não foi possível aplicar a medida.');
    }
  }

  async atualizarPreservacao(
    evidencia: DetalheDenunciaModeracao['evidencias'][number],
  ): Promise<void> {
    const denuncia = this.denunciaSelecionada;
    if (!denuncia) return;
    const preservar = !evidencia.preservada;
    const motivo = window.prompt(
      `${preservar ? 'Justifique a preservação' : 'Justifique o encerramento da preservação'} (mínimo 10 caracteres):`,
    );
    if (motivo === null) return;
    this.erro = '';
    try {
      await firstValueFrom(
        this.servico.atualizarPreservacaoEvidencia(evidencia.id, preservar, motivo),
      );
      this.denunciaSelecionada = await firstValueFrom(this.servico.obterDenuncia(denuncia.id));
      this.sucesso = preservar
        ? 'Preservação legal registrada; a evidência não será removida automaticamente.'
        : 'Preservação encerrada; o prazo de retenção foi reiniciado.';
      await this.carregar();
    } catch (erro) {
      this.erro = this.servico.mensagemErro(erro, 'Não foi possível atualizar a preservação da evidência.');
    }
  }

  async removerPenalidade(penalidade: PenalidadeModeracao): Promise<void> {
    const motivo = window.prompt('Informe a justificativa para remover esta penalidade (mínimo 10 caracteres):');
    if (motivo === null) return;
    this.erro = '';
    try {
      await firstValueFrom(this.servico.removerPenalidade(penalidade.id, motivo));
      this.sucesso = 'Penalidade removida.';
      await this.carregar();
    } catch (erro) {
      this.erro = this.servico.mensagemErro(erro, 'Não foi possível remover a penalidade.');
    }
  }

  async decidirRecurso(
    recurso: RecursoModeracao,
    decisao: 'MANTER_PENALIDADE' | 'REMOVER_PENALIDADE',
  ): Promise<void> {
    if (!recurso.podeRevisar) {
      this.erro = 'A revisão deve ser realizada por outro administrador.';
      return;
    }
    const motivo = window.prompt('Informe a fundamentação da decisão do recurso (mínimo 10 caracteres):');
    if (motivo === null) return;
    this.erro = '';
    try {
      await firstValueFrom(this.servico.decidirRecurso(recurso.id, decisao, motivo));
      this.sucesso = 'Decisão do recurso registrada.';
      await this.carregar();
    } catch (erro) {
      this.erro = this.servico.mensagemErro(erro, 'Não foi possível registrar a decisão do recurso.');
    }
  }

  rotuloSituacao(situacao: SituacaoDenunciaUsuario): string {
    const rotulos: Record<SituacaoDenunciaUsuario, string> = {
      ABERTA: 'Aberta',
      EM_INVESTIGACAO: 'Em investigação',
      CONFIRMADA: 'Confirmada',
      IMPROCEDENTE: 'Improcedente',
      ARQUIVADA: 'Arquivada',
    };
    return rotulos[situacao];
  }
}
