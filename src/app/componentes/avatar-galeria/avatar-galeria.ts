import { Component, ElementRef, OnDestroy, ViewChild, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import {
  AvatarServico,
  type Animal,
  type AvatarFonte,
  type AvatarId,
  type AvatarHumano,
} from '../../servicos/avatar.servico';

type GrupoAvatar = 'animais' | 'femininos' | 'masculinos';

interface OpcaoAvatar {
  id: AvatarId;
  grupo: GrupoAvatar;
  rotulo: string;
  descricao: string;
}

@Component({
  standalone: true,
  selector: 'app-avatar-galeria',
  templateUrl: './avatar-galeria.html',
})
export class AvatarGaleria implements OnDestroy {
  private readonly autenticacao = inject(AutenticacaoServico);
  private readonly avatar = inject(AvatarServico);
  private readonly trilhos: Partial<Record<GrupoAvatar, HTMLDivElement>> = {};
  private readonly observadoresTrilho: Partial<Record<GrupoAvatar, ResizeObserver>> = {};
  private botaoGerenciar?: HTMLButtonElement;
  private urlFotoTemporaria: string | null = null;

  protected readonly animais = this.avatar.animais;
  protected readonly humanos = this.avatar.humanos;
  protected readonly selecionado = signal<AvatarId | null>(null);
  protected readonly modalAberto = signal(false);
  protected readonly salvando = signal(false);
  protected readonly mensagem = signal('');
  protected readonly arquivoFoto = signal<File | null>(null);
  protected readonly previaFoto = signal<string | null>(null);
  protected readonly confirmandoRemocao = signal(false);
  protected readonly podeVoltar = {
    animais: signal(false),
    femininos: signal(false),
    masculinos: signal(false),
  };
  protected readonly podeAvancar = {
    animais: signal(false),
    femininos: signal(false),
    masculinos: signal(false),
  };
  protected readonly rotulosAnimais: Record<Animal, string> = {
    cat: 'Gato',
    dog: 'Cachorro',
    bear: 'Urso',
    fox: 'Raposa',
    panda: 'Panda',
    bunny: 'Coelho',
    frog: 'Sapo',
    monkey: 'Macaco',
    lion: 'Leão',
    tiger: 'Tigre',
    owl: 'Coruja',
    koala: 'Coala',
    penguin: 'Pinguim',
    raccoon: 'Guaxinim',
    deer: 'Cervo',
    hedgehog: 'Ouriço',
    giraffe: 'Girafa',
    unicorn: 'Unicórnio',
    butterfly: 'Borboleta',
  };
  protected readonly opcoes: readonly OpcaoAvatar[] = [
    ...this.animais.map((animal) => ({
      id: animal,
      grupo: 'animais' as const,
      rotulo: this.rotulosAnimais[animal],
      descricao: this.rotulosAnimais[animal],
    })),
    ...this.humanos.map((humano) => ({
      id: humano.id,
      grupo: humano.genero === 'feminino' ? 'femininos' as const : 'masculinos' as const,
      rotulo: this.rotuloHumanoCurto(humano),
      descricao: humano.rotulo,
    })),
  ];
  protected readonly opcoesAnimais = this.opcoes.filter((opcao) => opcao.grupo === 'animais');
  protected readonly opcoesFemininas = this.opcoes.filter((opcao) => opcao.grupo === 'femininos');
  protected readonly opcoesMasculinas = this.opcoes.filter((opcao) => opcao.grupo === 'masculinos');

  @ViewChild('botaoGerenciar')
  protected set elementoBotaoGerenciar(elemento: ElementRef<HTMLButtonElement> | undefined) {
    this.botaoGerenciar = elemento?.nativeElement;
  }

  @ViewChild('janelaAvatar')
  protected set elementoJanelaAvatar(elemento: ElementRef<HTMLElement> | undefined) {
    if (elemento) queueMicrotask(() => elemento.nativeElement.focus());
  }

  @ViewChild('trilhoAnimais')
  protected set elementoTrilhoAnimais(elemento: ElementRef<HTMLDivElement> | undefined) {
    this.configurarTrilho('animais', elemento);
  }

  @ViewChild('trilhoFemininas')
  protected set elementoTrilhoFemininas(elemento: ElementRef<HTMLDivElement> | undefined) {
    this.configurarTrilho('femininos', elemento);
  }

  @ViewChild('trilhoMasculinos')
  protected set elementoTrilhoMasculinos(elemento: ElementRef<HTMLDivElement> | undefined) {
    this.configurarTrilho('masculinos', elemento);
  }

  protected abrirModal(): void {
    this.selecionado.set(this.avatarAtual());
    this.mensagem.set('');
    this.confirmandoRemocao.set(false);
    this.modalAberto.set(true);
  }

  protected cancelar(): void {
    if (this.salvando()) return;
    this.limparFotoTemporaria();
    this.confirmandoRemocao.set(false);
    this.mensagem.set('');
    this.fecharModal();
  }

  protected avatarSelecionadoAlterado(): boolean {
    const avatarId = this.selecionado();
    return avatarId !== null && avatarId !== this.avatarAtual();
  }

  protected gerenciarTeclado(evento: KeyboardEvent): void {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      this.cancelar();
      return;
    }

    if (evento.key !== 'Tab') return;

    const janela = evento.currentTarget as HTMLElement;
    const elementos = Array.from(
      janela.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
      ),
    );
    const primeiro = elementos[0];
    const ultimo = elementos[elementos.length - 1];
    if (!primeiro || !ultimo) return;

    const ativo = janela.ownerDocument.activeElement;
    if (evento.shiftKey && ativo === primeiro) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && ativo === ultimo) {
      evento.preventDefault();
      primeiro.focus();
    }
  }

  protected moverCarrossel(grupo: GrupoAvatar, direcao: -1 | 1): void {
    const trilho = this.trilhos[grupo];
    if (!trilho) return;
    trilho.scrollBy({
      left: direcao * Math.max(trilho.clientWidth, 280),
      behavior: 'smooth',
    });
  }

  protected atualizarSetas(grupo: GrupoAvatar): void {
    const trilho = this.trilhos[grupo];
    if (!trilho) {
      this.podeVoltar[grupo].set(false);
      this.podeAvancar[grupo].set(false);
      return;
    }

    this.podeVoltar[grupo].set(trilho.scrollLeft > 2);
    this.podeAvancar[grupo].set(
      trilho.scrollLeft + trilho.clientWidth < trilho.scrollWidth - 2,
    );
  }

  protected selecionar(avatarId: AvatarId): void {
    this.limparFotoTemporaria();
    this.selecionado.set(avatarId);
    this.confirmandoRemocao.set(false);
    this.mensagem.set('');
  }

  protected selecionarAleatorio(): void {
    const indice = Math.floor(Math.random() * this.opcoes.length);
    const opcao = this.opcoes[indice];
    if (opcao) this.selecionar(opcao.id);
  }

  protected fotoAtual(): AvatarFonte {
    const usuario = this.autenticacao.usuario();
    return this.avatar.resolverImagemPerfil(
      usuario,
      usuario?.id ?? 'usuario',
      128,
    );
  }

  protected uri(avatarId: AvatarId): AvatarFonte {
    return this.avatar.gerarAvatar(
      avatarId,
      this.autenticacao.usuario()?.id ?? 'usuario',
      128,
    );
  }

  protected descricaoSelecionado(): string {
    const avatarId = this.selecionado();
    return this.opcoes.find((opcao) => opcao.id === avatarId)?.descricao ?? '';
  }

  protected previsualizarFoto(evento: Event): void {
    const entrada = evento.target as HTMLInputElement;
    const arquivo = entrada.files?.[0];
    if (!arquivo) return;

    const tiposPermitidos = ['image/jpeg', 'image/png', 'image/webp'];
    if (!tiposPermitidos.includes(arquivo.type)) {
      this.mensagem.set('Escolha uma imagem JPEG, PNG ou WebP.');
    } else if (arquivo.size === 0 || arquivo.size > 5 * 1024 * 1024) {
      this.mensagem.set('A imagem deve ter entre 1 byte e 5 MB.');
    } else {
      this.limparFotoTemporaria();
      this.urlFotoTemporaria = URL.createObjectURL(arquivo);
      this.arquivoFoto.set(arquivo);
      this.previaFoto.set(this.urlFotoTemporaria);
      this.selecionado.set(null);
      this.confirmandoRemocao.set(false);
      this.mensagem.set('');
    }

    entrada.value = '';
  }

  protected async salvarFoto(): Promise<void> {
    const arquivo = this.arquivoFoto();
    if (!arquivo) return;

    this.salvando.set(true);
    this.mensagem.set('');
    try {
      await firstValueFrom(this.autenticacao.atualizarFoto(arquivo));
      this.limparFotoTemporaria();
      this.mensagem.set('Foto atualizada com sucesso.');
      this.fecharModal();
    } catch (erro) {
      this.mensagem.set(this.autenticacao.mensagemErro(erro, 'Não foi possível atualizar sua foto. Tente novamente.'));
    } finally {
      this.salvando.set(false);
    }
  }

  protected solicitarRemocaoFoto(): void {
    this.limparFotoTemporaria();
    this.selecionado.set(null);
    this.confirmandoRemocao.set(true);
    this.mensagem.set('');
  }

  protected cancelarRemocaoFoto(): void {
    this.confirmandoRemocao.set(false);
  }

  protected async removerFoto(): Promise<void> {
    if (!this.confirmandoRemocao()) return;

    this.salvando.set(true);
    this.mensagem.set('');
    try {
      await firstValueFrom(this.autenticacao.removerFoto());
      this.selecionado.set(null);
      this.confirmandoRemocao.set(false);
      this.mensagem.set('Foto removida.');
      this.fecharModal();
    } catch (erro) {
      this.mensagem.set(this.autenticacao.mensagemErro(erro, 'Não foi possível remover a foto.'));
    } finally {
      this.salvando.set(false);
    }
  }

  protected async confirmar(): Promise<void> {
    const avatarId = this.selecionado();
    if (!avatarId) return;

    this.salvando.set(true);
    this.mensagem.set('');
    try {
      await firstValueFrom(this.autenticacao.atualizarAvatar(avatarId));
      this.mensagem.set('Avatar atualizado com sucesso.');
      this.fecharModal();
    } catch (erro) {
      this.mensagem.set(this.autenticacao.mensagemErro(erro, 'Não foi possível atualizar seu avatar. Tente novamente.'));
    } finally {
      this.salvando.set(false);
    }
  }

  private avatarAtual(): AvatarId | null {
    const usuario = this.autenticacao.usuario();
    if (this.avatar.ehAvatar(usuario?.avatarId ?? '')) return usuario?.avatarId as AvatarId;
    return this.avatar.avatarDaFoto(usuario?.foto) ?? 'cat';
  }

  private fecharModal(): void {
    this.modalAberto.set(false);
    requestAnimationFrame(() => this.botaoGerenciar?.focus());
  }

  private limparFotoTemporaria(): void {
    if (this.urlFotoTemporaria) URL.revokeObjectURL(this.urlFotoTemporaria);
    this.urlFotoTemporaria = null;
    this.arquivoFoto.set(null);
    this.previaFoto.set(null);
  }

  private configurarTrilho(
    grupo: GrupoAvatar,
    elemento: ElementRef<HTMLDivElement> | undefined,
  ): void {
    this.observadoresTrilho[grupo]?.disconnect();
    delete this.observadoresTrilho[grupo];

    const trilho = elemento?.nativeElement;
    if (!trilho) {
      delete this.trilhos[grupo];
      this.podeVoltar[grupo].set(false);
      this.podeAvancar[grupo].set(false);
      return;
    }

    this.trilhos[grupo] = trilho;
    const observador = new ResizeObserver(() => this.atualizarSetas(grupo));
    this.observadoresTrilho[grupo] = observador;
    observador.observe(trilho);
    queueMicrotask(() => this.atualizarSetas(grupo));
  }

  private rotuloHumanoCurto(humano: AvatarHumano): string {
    const numero = humano.id.slice(2);
    return `${humano.genero === 'feminino' ? 'F' : 'M'} ${numero}`;
  }

  ngOnDestroy(): void {
    this.limparFotoTemporaria();
    for (const observador of Object.values(this.observadoresTrilho)) {
      observador?.disconnect();
    }
  }
}
