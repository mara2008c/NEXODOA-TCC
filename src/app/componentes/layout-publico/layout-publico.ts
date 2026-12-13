import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Marca } from '../marca/marca';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { AvatarServico } from '../../servicos/avatar.servico';
import { Notificacoes } from '../../paginas/notificacoes/notificacoes';

@Component({
  imports: [Marca, Notificacoes, RouterLink, RouterLinkActive, RouterOutlet],
  standalone: true,
  selector: 'app-layout-publico',
  templateUrl: './layout-publico.html',
})
export class LayoutPublico {
  protected readonly autenticacao = inject(AutenticacaoServico);
  private readonly avatar = inject(AvatarServico);
  protected readonly mensagemErro = signal('');
  protected readonly menuAberto = signal(false);
  protected readonly notificacoesAberta = signal(false);
  protected readonly usuarioAberto = signal(false);
  private readonly roteador = inject(Router);

  protected alternarMenu(): void {
    this.notificacoesAberta.set(false);
    this.usuarioAberto.set(false);
    this.menuAberto.update((aberto) => !aberto);
  }

  protected fecharMenu(): void {
    this.menuAberto.set(false);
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

  protected avatarUri(): string | null {
    return this.avatar.gerarDaFoto(
      this.autenticacao.usuario()?.foto,
      this.autenticacao.usuario()?.id ?? 'usuario',
      34,
    );
  }

  protected sair(): void {
    this.mensagemErro.set('');
    this.autenticacao.sair().subscribe({
      next: () => void this.roteador.navigateByUrl('/'),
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
    ].includes(rota);
  }
}
