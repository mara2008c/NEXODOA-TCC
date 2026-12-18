import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  signal,
  ViewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogoServico } from '../../servicos/catalogo.servico';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { CategoriaCatalogo, DoacaoCatalogo } from '../../modelos/catalogo';
import { firstValueFrom, forkJoin } from 'rxjs';
import { of } from 'rxjs';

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
  protected readonly filtrosMobileAbertos = signal(false);
  protected readonly detalheAberto = signal<string | null>(null);
  protected readonly detalhe = signal<DoacaoCatalogo | null>(null);
  protected readonly carregandoDetalhe = signal(false);
  protected readonly erroDetalhe = signal('');
  protected readonly denunciaAberta = signal<string | null>(null);
  protected readonly denunciaFeedbackId = signal<string | null>(null);
  protected readonly enviandoDenuncia = signal(false);
  protected readonly mensagemDenuncia = signal('');
  protected readonly erroDenuncia = signal('');
  protected readonly denunciaUsuarioAberta = signal<string | null>(null);
  protected readonly denunciaUsuarioFeedbackId = signal<string | null>(null);
  protected readonly mensagemDenunciaUsuario = signal('');
  protected readonly erroDenunciaUsuario = signal('');
  protected readonly enviandoDenunciaUsuario = signal(false);
  protected readonly categoriasDenunciaUsuario = [
    { valor: 'VIOLENCIA_SEXUAL', rotulo: 'Violência sexual' },
    { valor: 'ASSEDIO_SEXUAL', rotulo: 'Assédio sexual' },
    { valor: 'IMPORTUNACAO_SEXUAL', rotulo: 'Importunação sexual' },
    { valor: 'PERSEGUICAO_STALKING', rotulo: 'Perseguição e stalking' },
    { valor: 'AMEACAS_INTIMIDACAO', rotulo: 'Ameaças e intimidação' },
    { valor: 'VIOLENCIA_FISICA', rotulo: 'Violência física' },
    { valor: 'DISCURSO_DE_ODIO_DISCRIMINACAO', rotulo: 'Discurso de ódio e discriminação' },
    { valor: 'EXPLORACAO_ABUSO_MENORES', rotulo: 'Exploração ou abuso de menores' },
    { valor: 'EXTORSAO_CHANTAGEM', rotulo: 'Extorsão e chantagem' },
    { valor: 'DIVULGACAO_INTIMA_NAO_CONSENTIDA', rotulo: 'Divulgação íntima não consentida' },
    { valor: 'FRAUDE_GOLPES', rotulo: 'Fraude e golpes' },
    { valor: 'ASSEDIO_PERSISTENTE', rotulo: 'Assédio persistente' },
    { valor: 'OUTRAS_VIOLACOES_GRAVES', rotulo: 'Outras violações graves' },
  ];
  protected readonly solicitacaoAberta = signal<string | null>(null);
  protected readonly solicitacaoFeedback = signal<string | null>(null);
  protected readonly mensagemSolicitacao = signal('');
  protected readonly enviandoSolicitacao = signal(false);
  protected readonly salvosIds = signal<Set<string>>(new Set());
  protected readonly salvandoSalvoId = signal<string | null>(null);
  protected readonly erroSalvos = signal('');

  protected readonly localizacoes = computed(() =>
    [...new Set(this.doacoes().map((doacao) => this.formatarLocalizacao(doacao)))].sort(),
  );
  protected readonly conservacoes = computed(() =>
    [...new Set(this.doacoes().map((doacao) => doacao.conservacao))].sort(),
  );
  protected readonly filtrosAtivosQuantidade = computed(
    () =>
      Number(!!this.categoriaSelecionada()) +
      Number(!!this.localizacaoSelecionada()) +
      Number(!!this.conservacaoSelecionada()) +
      Number(!!this.quantidadeSelecionada().trim()),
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

  protected readonly filtrosAtivos = computed(() => this.filtrosAtivosQuantidade() > 0);

  @ViewChild('painelFiltros')
  private painelFiltros?: ElementRef<HTMLElement>;

  @ViewChild('botaoFiltrosMobile')
  private botaoFiltrosMobile?: ElementRef<HTMLButtonElement>;

  constructor() {
    this.carregar();
  }

  protected carregar(): void {
    this.carregando.set(true);
    this.erro.set('');
    forkJoin({
      categorias: this.catalogo.listarCategorias(),
      doacoes: this.catalogo.listarDoacoes(),
      salvos: this.autenticacao.usuario() ? this.catalogo.listarSalvos() : of([]),
    }).subscribe({
      next: ({ categorias, doacoes, salvos }) => {
        this.categorias.set(categorias);
        this.doacoes.set(doacoes);
        this.salvosIds.set(new Set(salvos.map(({ id }) => id)));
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

  protected abrirFiltrosMobile(): void {
    this.filtrosMobileAbertos.set(true);
    requestAnimationFrame(() => this.painelFiltros?.nativeElement.focus());
  }

  protected fecharFiltrosMobile(): void {
    if (!this.filtrosMobileAbertos()) return;
    this.filtrosMobileAbertos.set(false);
    requestAnimationFrame(() => this.botaoFiltrosMobile?.nativeElement.focus());
  }

  protected gerenciarTecladoFiltros(evento: KeyboardEvent): void {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      this.fecharFiltrosMobile();
      return;
    }

    if (evento.key !== 'Tab') return;

    const painel = evento.currentTarget as HTMLElement;
    const elementos = Array.from(
      painel.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((elemento) => elemento.getClientRects().length > 0);
    const primeiro = elementos[0];
    const ultimo = elementos[elementos.length - 1];
    if (!primeiro || !ultimo) return;

    const ativo = painel.ownerDocument.activeElement;
    if (evento.shiftKey && (ativo === primeiro || ativo === painel)) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && ativo === ultimo) {
      evento.preventDefault();
      primeiro.focus();
    }
  }

  @HostListener('window:resize')
  protected ajustarFiltrosAoRedimensionar(): void {
    if (window.innerWidth > 820 && this.filtrosMobileAbertos()) {
      this.filtrosMobileAbertos.set(false);
    }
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

  protected async alternarSalvo(doacaoId: string): Promise<void> {
    if (!this.autenticacao.usuario() || this.salvandoSalvoId()) return;
    this.salvandoSalvoId.set(doacaoId);
    this.erroSalvos.set('');
    try {
      if (this.salvosIds().has(doacaoId)) {
        await firstValueFrom(this.catalogo.removerSalvo(doacaoId));
        const atualizados = new Set(this.salvosIds());
        atualizados.delete(doacaoId);
        this.salvosIds.set(atualizados);
      } else {
        await firstValueFrom(this.catalogo.salvarDoacao(doacaoId));
        this.salvosIds.set(new Set(this.salvosIds()).add(doacaoId));
      }
    } catch (erro) {
      this.erroSalvos.set(this.catalogo.mensagemErro(erro, 'Não foi possível atualizar seus salvos.'));
    } finally {
      this.salvandoSalvoId.set(null);
    }
  }

  protected limparBusca(): void {
    this.termoBusca.set('');
    this.fecharDetalhe();
  }

  protected limparFiltros(): void {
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

  protected abrirDenunciaUsuario(id: string): void {
    this.denunciaUsuarioAberta.set(id);
    this.denunciaUsuarioFeedbackId.set(id);
    this.erroDenunciaUsuario.set('');
    this.mensagemDenunciaUsuario.set('');
  }

  protected cancelarDenunciaUsuario(): void {
    this.denunciaUsuarioAberta.set(null);
    this.erroDenunciaUsuario.set('');
  }

  protected async enviarDenunciaUsuario(
    evento: Event,
    doacaoId: string,
    categoria: string,
    descricao: string,
    ocorridoEm: string,
    arquivos: FileList | null,
  ): Promise<void> {
    evento.preventDefault();
    const evidencias = arquivos ? Array.from(arquivos) : [];
    if (descricao.trim().length < 20) {
      this.erroDenunciaUsuario.set('Descreva o ocorrido com pelo menos 20 caracteres.');
      return;
    }
    if (evidencias.length > 5) {
      this.erroDenunciaUsuario.set('Anexe no máximo 5 arquivos.');
      return;
    }

    this.enviandoDenunciaUsuario.set(true);
    this.erroDenunciaUsuario.set('');
    this.mensagemDenunciaUsuario.set('');
    try {
      await firstValueFrom(
        this.catalogo.denunciarUsuario(doacaoId, {
          categoria,
          descricao: descricao.trim(),
          ocorridoEm,
          evidencias,
        }),
      );
      this.mensagemDenunciaUsuario.set(
        'Denúncia confidencial enviada para análise. O usuário denunciado não verá sua identidade.',
      );
      this.denunciaUsuarioAberta.set(null);
    } catch (erro: unknown) {
      this.erroDenunciaUsuario.set(
        this.catalogo.mensagemErro(erro, 'Não foi possível registrar a denúncia.'),
      );
    } finally {
      this.enviandoDenunciaUsuario.set(false);
    }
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
    this.denunciaAberta.set(null);
    this.denunciaFeedbackId.set(null);
    this.mensagemDenuncia.set('');
    this.erroDenuncia.set('');
    this.denunciaUsuarioAberta.set(null);
    this.denunciaUsuarioFeedbackId.set(null);
    this.mensagemDenunciaUsuario.set('');
    this.erroDenunciaUsuario.set('');
  }
}
