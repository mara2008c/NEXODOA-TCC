import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogoServico } from '../../servicos/catalogo.servico';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { CategoriaCatalogo, DoacaoCatalogo } from '../../modelos/catalogo';
import { firstValueFrom, forkJoin } from 'rxjs';

const normalizarTexto = (texto: string): string =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

@Component({
  imports: [DatePipe, RouterLink],
  standalone: true,
  selector: 'app-doacoes',
  templateUrl: './doacoes.html',
})
export class Doacoes {
  protected readonly catalogo = inject(CatalogoServico);
  protected readonly autenticacao = inject(AutenticacaoServico);
  protected readonly doacoes = signal<DoacaoCatalogo[]>([]);
  protected readonly categorias = signal<CategoriaCatalogo[]>([]);
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly termoBusca = signal('');
  protected readonly categoriaSelecionada = signal('');
  protected readonly localizacaoSelecionada = signal('');
  protected readonly conservacaoSelecionada = signal('');
  protected readonly quantidadeSelecionada = signal('');
  protected readonly detalheAberto = signal<string | null>(null);
  protected readonly detalhe = signal<DoacaoCatalogo | null>(null);
  protected readonly carregandoDetalhe = signal(false);
  protected readonly erroDetalhe = signal('');
  protected readonly contatoId = signal<string | null>(null);
  protected readonly contatoUrl = signal<string | null>(null);
  protected readonly contatoLinkId = signal<string | null>(null);
  protected readonly erroContato = signal('');
  protected readonly denunciaAberta = signal<string | null>(null);
  protected readonly denunciaFeedbackId = signal<string | null>(null);
  protected readonly enviandoDenuncia = signal(false);
  protected readonly mensagemDenuncia = signal('');
  protected readonly erroDenuncia = signal('');
  protected readonly solicitacaoAberta = signal<string | null>(null);
  protected readonly solicitacaoFeedback = signal<string | null>(null);
  protected readonly mensagemSolicitacao = signal('');
  protected readonly enviandoSolicitacao = signal(false);

  protected readonly localizacoes = computed(() =>
    [...new Set(this.doacoes().map((doacao) => this.formatarLocalizacao(doacao)))].sort(),
  );
  protected readonly conservacoes = computed(() =>
    [...new Set(this.doacoes().map((doacao) => doacao.conservacao))].sort(),
  );

  protected readonly doacoesFiltradas = computed(() => {
    const busca = normalizarTexto(this.termoBusca().trim());
    const categoria = this.categoriaSelecionada();
    const localizacao = this.localizacaoSelecionada();
    const conservacao = this.conservacaoSelecionada();
    const quantidade = normalizarTexto(this.quantidadeSelecionada().trim());

    return this.doacoes().filter((doacao) => {
      const textoDoacao = [
        doacao.titulo,
        doacao.doadora,
        doacao.categoria.nome,
        this.formatarLocalizacao(doacao),
      ]
        .map(normalizarTexto)
        .join(' ');

      return (
        (!busca || textoDoacao.includes(busca)) &&
        (!categoria || doacao.categoria.id === categoria) &&
        (!localizacao || this.formatarLocalizacao(doacao) === localizacao) &&
        (!conservacao || doacao.conservacao === conservacao) &&
        (!quantidade || normalizarTexto(doacao.quantidade).includes(quantidade))
      );
    });
  });

  protected readonly filtrosAtivos = computed(
    () =>
      !!this.termoBusca().trim() ||
      !!this.categoriaSelecionada() ||
      !!this.localizacaoSelecionada() ||
      !!this.conservacaoSelecionada() ||
      !!this.quantidadeSelecionada().trim(),
  );

  constructor() {
    this.carregar();
  }

  protected carregar(): void {
    this.carregando.set(true);
    this.erro.set('');
    forkJoin({
      categorias: this.catalogo.listarCategorias(),
      doacoes: this.catalogo.listarDoacoes(),
    }).subscribe({
      next: ({ categorias, doacoes }) => {
        this.categorias.set(categorias);
        this.doacoes.set(doacoes);
        this.carregando.set(false);
      },
      error: (erro: unknown) => {
        this.erro.set(
          this.catalogo.mensagemErro(
            erro,
            'Não foi possível carregar o catálogo. Tente novamente.',
          ),
        );
        this.carregando.set(false);
      },
    });
  }

  protected atualizarBusca(termo: string): void {
    this.termoBusca.set(termo);
    this.fecharDetalhe();
  }

  protected atualizarCategoria(categoria: string): void {
    this.categoriaSelecionada.set(categoria);
    this.fecharDetalhe();
  }

  protected atualizarLocalizacao(localizacao: string): void {
    this.localizacaoSelecionada.set(localizacao);
    this.fecharDetalhe();
  }

  protected atualizarConservacao(conservacao: string): void {
    this.conservacaoSelecionada.set(conservacao);
    this.fecharDetalhe();
  }

  protected atualizarQuantidade(quantidade: string): void {
    this.quantidadeSelecionada.set(quantidade);
    this.fecharDetalhe();
  }

  protected limparFiltros(): void {
    this.termoBusca.set('');
    this.categoriaSelecionada.set('');
    this.localizacaoSelecionada.set('');
    this.conservacaoSelecionada.set('');
    this.quantidadeSelecionada.set('');
    this.fecharDetalhe();
  }

  protected alternarDetalhes(id: string): void {
    if (this.detalheAberto() === id) {
      this.detalheAberto.set(null);
      this.detalhe.set(null);
      this.erroDetalhe.set('');
      return;
    }

    this.detalheAberto.set(id);
    this.detalhe.set(null);
    this.contatoUrl.set(null);
    this.contatoLinkId.set(null);
    this.erroContato.set('');
    this.denunciaAberta.set(null);
    this.denunciaFeedbackId.set(null);
    this.mensagemDenuncia.set('');
    this.erroDenuncia.set('');
    this.carregarDetalhe(id);
  }

  protected carregarDetalhe(id: string): void {
    this.carregandoDetalhe.set(true);
    this.erroDetalhe.set('');
    this.catalogo.obterDoacao(id).subscribe({
      next: (doacao) => {
        if (this.detalheAberto() !== id) return;
        this.detalhe.set(doacao);
        this.carregandoDetalhe.set(false);
      },
      error: (erro: unknown) => {
        if (this.detalheAberto() !== id) return;
        this.erroDetalhe.set(
          this.catalogo.mensagemErro(
            erro,
            'Não foi possível carregar os detalhes desta doação.',
          ),
        );
        this.carregandoDetalhe.set(false);
      },
    });
  }

  protected formatarLocalizacao(doacao: DoacaoCatalogo): string {
    return `${doacao.cidade}, ${doacao.estado}`;
  }

  protected formatarConservacao(conservacao: DoacaoCatalogo['conservacao']): string {
    return conservacao === 'NOVO' ? 'Novo' : 'Usado';
  }

  protected formatarSituacao(situacao: DoacaoCatalogo['situacao']): string {
    const situacoes: Record<DoacaoCatalogo['situacao'], string> = {
      DISPONIVEL: 'Disponível',
      EM_NEGOCIACAO: 'Em negociação',
      CONCLUIDA: 'Concluída',
      CANCELADA: 'Cancelada',
      EXPIRADA: 'Expirada',
    };
    return situacoes[situacao];
  }

  protected obterContato(id: string): void {
    this.contatoId.set(id);
    this.contatoUrl.set(null);
    this.contatoLinkId.set(null);
    this.erroContato.set('');
    this.catalogo.obterContato(id).subscribe({
      next: ({ url }) => {
        this.contatoUrl.set(url);
        this.contatoLinkId.set(id);
        this.contatoId.set(null);
      },
      error: (erro: unknown) => {
        this.erroContato.set(
          this.catalogo.mensagemErro(
            erro,
            'Não foi possível obter o contato para esta doação.',
          ),
        );
        this.contatoId.set(null);
      },
    });
  }

  protected abrirSolicitacao(id: string): void {
    this.solicitacaoAberta.set(id);
    this.solicitacaoFeedback.set(null);
    this.mensagemSolicitacao.set('');
  }

  protected async enviarSolicitacao(evento: Event, id: string, quantidade: number, mensagem: string): Promise<void> {
    evento.preventDefault();
    this.enviandoSolicitacao.set(true);
    this.mensagemSolicitacao.set('');
    try {
      await firstValueFrom(this.catalogo.criarSolicitacao(id, quantidade, mensagem));
      this.solicitacaoAberta.set(null);
      this.solicitacaoFeedback.set(id);
      this.mensagemSolicitacao.set('Solicitação enviada ao doador.');
    } catch (erro) {
      this.mensagemSolicitacao.set(this.catalogo.mensagemErro(erro, 'Não foi possível enviar a solicitação.'));
    } finally {
      this.enviandoSolicitacao.set(false);
    }
  }

  protected abrirDenuncia(id: string): void {
    this.denunciaAberta.set(id);
    this.denunciaFeedbackId.set(id);
    this.erroDenuncia.set('');
    this.mensagemDenuncia.set('');
  }

  protected cancelarDenuncia(): void {
    this.denunciaAberta.set(null);
    this.erroDenuncia.set('');
  }

  protected async enviarDenuncia(
    evento: Event,
    doacaoId: string,
    motivo: string,
    descricao: string,
  ): Promise<void> {
    evento.preventDefault();
    if (!motivo.trim()) {
      this.erroDenuncia.set('Selecione o motivo da denúncia.');
      return;
    }
    this.enviandoDenuncia.set(true);
    this.erroDenuncia.set('');
    try {
      await firstValueFrom(
        this.catalogo.denunciar(doacaoId, motivo, descricao.trim()),
      );
      this.mensagemDenuncia.set('Denúncia registrada para análise.');
      this.denunciaAberta.set(null);
    } catch (erro: unknown) {
      this.erroDenuncia.set(
        this.catalogo.mensagemErro(
          erro,
          'Não foi possível registrar a denúncia.',
        ),
      );
    } finally {
      this.enviandoDenuncia.set(false);
    }
  }

  private fecharDetalhe(): void {
    this.detalheAberto.set(null);
    this.detalhe.set(null);
    this.carregandoDetalhe.set(false);
    this.erroDetalhe.set('');
    this.contatoUrl.set(null);
    this.contatoLinkId.set(null);
    this.denunciaAberta.set(null);
    this.denunciaFeedbackId.set(null);
    this.mensagemDenuncia.set('');
    this.erroDenuncia.set('');
  }
}
