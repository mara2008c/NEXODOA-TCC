import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { urlApi } from '../../configuracao-api';
import { Component, ElementRef, HostListener, OnInit, inject, signal, ViewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Marca } from '../marca/marca';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { AvatarServico, type AvatarFonte } from '../../servicos/avatar.servico';
import { Notificacoes } from '../../paginas/notificacoes/notificacoes';

@Component({
  imports: [Marca, Notificacoes, RouterLink, RouterLinkActive, RouterOutlet],
  standalone: true,
  selector: 'app-layout-publico',
  templateUrl: './layout-publico.html',
})
export class LayoutPublico implements OnInit {
  protected readonly autenticacao = inject(AutenticacaoServico);
  private readonly avatar = inject(AvatarServico);
  private readonly http = inject(HttpClient);
  protected readonly mensagemErro = signal('');
  protected readonly menuAberto = signal(false);
  protected readonly onboardingAberto = signal(false);
  protected readonly autorizacaoEmail = signal<boolean | null>(null);
  protected readonly categoriasOnboarding = signal<{ id: string; nome: string; descricao?: string | null }[]>([]);
  protected readonly categoriasSelecionadas = signal<string[]>([]);
  protected readonly salvandoOnboarding = signal(false);
  protected readonly erroOnboarding = signal('');
  protected readonly notificacoesAberta = signal(false);
  protected readonly usuarioAberto = signal(false);
  private readonly roteador = inject(Router);
  protected readonly secoesAdministrativas = [
    { nome: 'Visão geral', icone: '◉', rota: '/administracao/painel' },
    { nome: 'Empresas e ONGs', icone: '▦', rota: '/administracao/empresas' },
    { nome: 'Publicações e doações', icone: '▰', rota: '/administracao/doacoes' },
    { nome: 'Categorias', icone: '◆', rota: '/administracao/categorias' },
    { nome: 'Notificações', icone: '♧', rota: '/administracao/notificacoes' },
    { nome: 'Denúncias', icone: '⚑', rota: '/administracao/denuncias' },
    { nome: 'Moderação', icone: '◈', rota: '/administracao/moderacao' },
    { nome: 'Configurações administrativas', icone: '⚙', rota: '/administracao/configuracoes' },
  ];

  @ViewChild('menuLateral')
  private menuLateral?: ElementRef<HTMLElement>;

  @ViewChild('botaoMenu')
  private botaoMenu?: ElementRef<HTMLButtonElement>;

  @ViewChild('botaoPerfil')
  private botaoPerfil?: ElementRef<HTMLButtonElement>;

  @ViewChild('popoverPerfil')
  private popoverPerfil?: ElementRef<HTMLElement>;

  ngOnInit(): void {
    if (this.autenticacao.usuario()) void this.carregarOnboarding();
    else {
      this.autenticacao.carregarSessao().subscribe({
        next: () => void this.carregarOnboarding(),
        error: (erro: unknown) => this.tratarErroSessao(erro),
      });
    }
  }

  private tratadoSessaoErro = false;

  constructor() {
    if (!this.autenticacao.usuario()) {
      this.autenticacao.carregarSessao().subscribe({
        error: (erro: unknown) => {
          if (erro instanceof HttpErrorResponse && erro.status === 401) {
            this.autenticacao.usuario.set(null);
            return;
          }
          this.mensagemErro.set(
            this.autenticacao.mensagemErro(
              erro,
              'Não foi possível restaurar a sessão. Tente novamente.',
            ),
          );
        },
      });
    }
  }

  protected async carregarOnboarding(): Promise<void> {
    const usuario = this.autenticacao.usuario();
    if (!usuario || usuario.perfil !== 'ORGANIZACAO_RECEPTORA' || usuario.emailVerificado === false) return;
    try {
      const [preferencias, categorias, interesses] = await Promise.all([
        firstValueFrom(this.http.get<{ onboarding?: { concluido?: boolean; dispensado?: boolean } }>(`${urlApi}/usuarios/me/preferencias`)),
        firstValueFrom(this.http.get<{ id: string; nome: string; descricao?: string | null }[]>(`${urlApi}/categorias`)),
        firstValueFrom(this.http.get<{ id: string }[]>(`${urlApi}/empresas/meus-interesses`)),
      ]);
      if (preferencias.onboarding?.concluido) return;
      this.categoriasOnboarding.set(categorias);
      this.categoriasSelecionadas.set(interesses.map((item) => item.id));
      this.autorizacaoEmail.set(null);
      this.erroOnboarding.set('');
      this.onboardingAberto.set(true);
    } catch {
      this.onboardingAberto.set(false);
    }
  }

  protected escolherAutorizacao(valor: boolean): void {
    this.autorizacaoEmail.set(valor);
    if (!valor) this.categoriasSelecionadas.set([]);
  }

  protected alternarCategoriaOnboarding(categoriaId: string, selecionada: boolean): void {
    this.categoriasSelecionadas.update((atuais) => selecionada
      ? (atuais.includes(categoriaId) ? atuais : [...atuais, categoriaId])
      : atuais.filter((id) => id !== categoriaId));
  }

  protected selecionarTodasCategorias(): void {
    this.categoriasSelecionadas.set(this.categoriasOnboarding().map((categoria) => categoria.id));
  }

  protected limparCategorias(): void {
    this.categoriasSelecionadas.set([]);
  }

  protected async salvarOnboarding(): Promise<void> {
    if (this.autorizacaoEmail() === null) {
      this.erroOnboarding.set('Escolha se deseja receber notificações por e-mail.');
      return;
    }
    await this.persistirOnboarding(this.autorizacaoEmail() === true);
  }

  protected async adiarOnboarding(): Promise<void> {
    await this.persistirOnboarding(false, true);
  }

  protected async configurarConta(): Promise<void> {
    const sucesso = await this.persistirOnboarding(this.autorizacaoEmail() === true, true);
    if (sucesso) void this.roteador.navigate(['/configuracoes/notificacoes']);
  }

  private async persistirOnboarding(ativo: boolean, dispensado = false): Promise<boolean> {
    this.salvandoOnboarding.set(true);
    this.erroOnboarding.set('');
    try {
      await firstValueFrom(this.http.put(`${urlApi}/usuarios/me/preferencias`, {
        configuracoes: {
          notificacoes: { canais: { email: ativo, plataforma: true } },
          onboarding: {
            concluido: true,
            dispensado,
            exibidoEm: new Date().toISOString(),
          },
        },
      }));
      await firstValueFrom(this.http.put(`${urlApi}/empresas/meus-interesses`, {
        categoriasIds: ativo ? this.categoriasSelecionadas() : [],
      }));
      this.onboardingAberto.set(false);
      return true;
    } catch {
      this.erroOnboarding.set('Não foi possível salvar suas preferências. Tente novamente.');
      return false;
    } finally {
      this.salvandoOnboarding.set(false);
    }
  }

  private tratarErroSessao(erro: unknown): void {
    if (erro instanceof HttpErrorResponse && erro.status === 401) {
      this.autenticacao.usuario.set(null);
      return;
    }
  }

  protected alternarMenu(): void {
    this.notificacoesAberta.set(false);
    this.usuarioAberto.set(false);
    const aberto = !this.menuAberto();
    this.menuAberto.set(aberto);
    requestAnimationFrame(() => {
      if (aberto) {
        this.menuLateral?.nativeElement.querySelector<HTMLElement>('a, button')?.focus();
      } else {
        this.botaoMenu?.nativeElement.focus();
      }
    });
  }

  protected fecharMenu(): void {
    const estavaAberto = this.menuAberto();
    this.menuAberto.set(false);
    if (estavaAberto) requestAnimationFrame(() => this.botaoMenu?.nativeElement.focus());
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected fecharMenuComEscape(evento: Event): void {
    if (!(evento instanceof KeyboardEvent)) return;
    if (this.usuarioAberto()) {
      evento.preventDefault();
      this.fecharUsuario();
      this.botaoPerfil?.nativeElement.focus();
    } else if (this.notificacoesAberta()) {
      evento.preventDefault();
      this.fecharNotificacoes();
    } else if (this.menuAberto()) {
      evento.preventDefault();
      this.fecharMenu();
    }
  }

  @HostListener('document:click', ['$event'])
  protected fecharPopoverAoClicarFora(evento: MouseEvent): void {
    if (!this.usuarioAberto()) return;
    const alvo = evento.target;
    if (!(alvo instanceof Node)) return;
    if (this.botaoPerfil?.nativeElement.contains(alvo)) return;
    if (this.popoverPerfil?.nativeElement.contains(alvo)) return;
    this.fecharUsuario();
  }

  @HostListener('window:resize')
  protected fecharMenuAoRedimensionar(): void {
    if (window.innerWidth > 820 && this.menuAberto()) {
      this.menuAberto.set(false);
    }
  }

  protected gerenciarTecladoMenu(evento: KeyboardEvent): void {
    if (evento.key !== 'Tab') return;

    const menu = evento.currentTarget as HTMLElement;
    const elementos = Array.from(
      menu.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((elemento) => elemento.getClientRects().length > 0);
    const primeiro = elementos[0];
    const ultimo = elementos[elementos.length - 1];
    if (!primeiro || !ultimo) return;

    const ativo = menu.ownerDocument.activeElement;
    if (evento.shiftKey && (ativo === primeiro || ativo === menu)) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && ativo === ultimo) {
      evento.preventDefault();
      primeiro.focus();
    }
  }

  protected alternarNotificacoes(): void {
    this.menuAberto.set(false);
    this.usuarioAberto.set(false);
    this.notificacoesAberta.update((aberta) => !aberta);
  }

  protected fecharNotificacoes(): void {
    this.notificacoesAberta.set(false);
  }

  protected alternarUsuario(): void {
    this.menuAberto.set(false);
    this.notificacoesAberta.set(false);
    this.usuarioAberto.update((aberto) => !aberto);
  }

  protected fecharUsuario(): void {
    this.usuarioAberto.set(false);
  }

  protected avatarUri(): AvatarFonte {
    const usuario = this.autenticacao.usuario();
    return this.avatar.resolverImagemPerfil(
      usuario,
      usuario?.id ?? 'usuario',
      34,
    );
  }

  protected get ehAdministrador(): boolean {
    return this.autenticacao.usuario()?.perfil === 'ADMIN';
  }

  protected get ehDemonstracao(): boolean {
    return this.autenticacao.usuario()?.demonstracao === true;
  }

  protected get rotaMinhasDoacoes(): string {
    return this.ehAdministrador ? '/administracao/doacoes' : '/minhas-doacoes';
  }

  protected get podePublicarDoacao(): boolean {
    return this.autenticacao.usuario()?.perfil === 'EMPRESA_DOADORA';
  }

  protected sair(): void {
    this.encerrarSessao('/');
  }

  protected trocarConta(): void {
    this.encerrarSessao('/entrar');
  }

  private encerrarSessao(destino: string): void {
    this.fecharUsuario();
    this.mensagemErro.set('');
    this.autenticacao.sair().subscribe({
      next: () => void this.roteador.navigateByUrl(destino),
      error: (erro: unknown) =>
        this.mensagemErro.set(
          this.autenticacao.mensagemErro(
            erro,
            'Não foi possível encerrar a sessão. Tente novamente.',
          ),
        ),
    });
  }

  protected ehRotaPublica(): boolean {
    const rota = this.roteador.url.split('?')[0];
    return [
      '/',
      '/entrar',
      '/cadastro',
      '/recuperar-acesso',
      '/redefinir-senha',
      '/verificar-email',
      '/reenviar-verificacao',
      '/confirmar-alteracao-email',
    ].includes(rota);
  }
}
