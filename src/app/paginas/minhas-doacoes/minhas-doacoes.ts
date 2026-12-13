import { Component, OnInit, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DoacaoCatalogo, HistoricoDoacao, SituacaoDoacao, SolicitacaoDoacao, SituacaoSolicitacao } from '../../modelos/catalogo';
import { CatalogoServico } from '../../servicos/catalogo.servico';

@Component({
  imports: [DatePipe, ReactiveFormsModule, RouterLink],
  standalone: true,
  selector: 'app-minhas-doacoes',
  templateUrl: './minhas-doacoes.html',
})
export class MinhasDoacoes implements OnInit {
  protected readonly catalogo = inject(CatalogoServico);
  private readonly formulario = inject(FormBuilder).nonNullable;
  protected readonly formularioEdicao = this.formulario.group({
    titulo: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    descricao: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(2000)]],
    quantidade: ['', [Validators.required, Validators.maxLength(100)]],
  });
  protected doacoes: DoacaoCatalogo[] = [];
  protected carregando = true;
  protected salvando = false;
  protected imagemRemovendoId: string | null = null;
  protected historicoAbertoId: string | null = null;
  protected historico: HistoricoDoacao[] = [];
  protected carregandoHistorico = false;
  protected editandoId: string | null = null;
  protected solicitacoes: SolicitacaoDoacao[] = [];
  protected erro = '';

  async ngOnInit(): Promise<void> {
    await this.carregar();
    await this.carregarSolicitacoes();
  }

  async carregar(): Promise<void> {
    this.carregando = true;
    this.erro = '';
    try {
      this.doacoes = await firstValueFrom(this.catalogo.listarMinhasDoacoes());
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível carregar suas doações.',
      );
    } finally {
      this.carregando = false;
    }
  }

  iniciarEdicao(doacao: DoacaoCatalogo): void {
    this.editandoId = doacao.id;
    this.formularioEdicao.setValue({
      titulo: doacao.titulo,
      descricao: doacao.descricao,
      quantidade: doacao.quantidade,
    });
    this.erro = '';
  }

  async carregarSolicitacoes(): Promise<void> {
    try {
      this.solicitacoes = await firstValueFrom(this.catalogo.listarSolicitacoes());
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível carregar as solicitações.');
    }
  }

  async atualizarSolicitacao(id: string, situacao: SituacaoSolicitacao): Promise<void> {
    this.erro = '';
    try {
      const atualizada = await firstValueFrom(this.catalogo.atualizarSituacaoSolicitacao(id, situacao));
      this.solicitacoes = this.solicitacoes.map((solicitacao) => solicitacao.id === id ? atualizada : solicitacao);
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível atualizar a solicitação.');
    }
  }

  rotuloSituacaoSolicitacao(situacao: SituacaoSolicitacao): string {
    const rotulos: Record<SituacaoSolicitacao, string> = {
      PENDENTE: 'Pendente',
      APROVADA: 'Aprovada',
      RECUSADA: 'Recusada',
      CANCELADA: 'Cancelada',
      RECEBIDA: 'Recebida',
      CONCLUIDA: 'Concluída',
    };
    return rotulos[situacao];
  }

  async salvarEdicao(id: string): Promise<void> {
    if (this.formularioEdicao.invalid) {
      this.formularioEdicao.markAllAsTouched();
      this.erro = 'Revise os campos antes de salvar.';
      return;
    }
    this.salvando = true;
    this.erro = '';
    try {
      const atualizada = await firstValueFrom(
        this.catalogo.atualizarDoacao(id, this.formularioEdicao.getRawValue()),
      );
      this.substituir(atualizada);
      this.editandoId = null;
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível atualizar a publicação.',
      );
    } finally {
      this.salvando = false;
    }
  }

  async mudarSituacao(
    id: string,
    situacao: SituacaoDoacao,
  ): Promise<void> {
    this.erro = '';
    try {
      const atualizada = await firstValueFrom(
        this.catalogo.atualizarSituacao(id, situacao),
      );
      this.substituir(atualizada);
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível atualizar a situação.',
      );
    }
  }

  async alternarHistorico(id: string): Promise<void> {
    if (this.historicoAbertoId === id) {
      this.historicoAbertoId = null;
      this.historico = [];
      return;
    }

    this.historicoAbertoId = id;
    this.historico = [];
    this.carregandoHistorico = true;
    this.erro = '';
    try {
      this.historico = await firstValueFrom(this.catalogo.listarHistorico(id));
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível carregar o histórico.');
    } finally {
      this.carregandoHistorico = false;
    }
  }

  async cancelar(id: string): Promise<void> {
    if (!window.confirm('Deseja cancelar esta publicação?')) return;
    this.erro = '';
    try {
      const atualizada = await firstValueFrom(
        this.catalogo.cancelarDoacao(id),
      );
      this.substituir(atualizada);
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível cancelar a publicação.',
      );
    }
  }

  async removerImagem(doacao: DoacaoCatalogo, imagemId: string): Promise<void> {
    this.imagemRemovendoId = imagemId;
    this.erro = '';
    try {
      await firstValueFrom(
        this.catalogo.removerImagem(doacao.id, imagemId),
      );
      this.doacoes = this.doacoes.map((item) =>
        item.id === doacao.id
          ? {
              ...item,
              imagens: item.imagens.filter((imagem) => imagem.id !== imagemId),
            }
          : item,
      );
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível remover a imagem.',
      );
    } finally {
      this.imagemRemovendoId = null;
    }
  }

  rotuloSituacao(situacao: SituacaoDoacao): string {
    const rotulos: Record<SituacaoDoacao, string> = {
      DISPONIVEL: 'Disponível',
      EM_NEGOCIACAO: 'Em negociação',
      CONCLUIDA: 'Concluída',
      CANCELADA: 'Cancelada',
      EXPIRADA: 'Expirada',
    };
    return rotulos[situacao];
  }

  private substituir(atualizada: DoacaoCatalogo): void {
    this.doacoes = this.doacoes.map((doacao) =>
      doacao.id === atualizada.id ? atualizada : doacao,
    );
  }
}
