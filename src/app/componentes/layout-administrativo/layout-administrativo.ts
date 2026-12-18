import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { AvatarServico, type AvatarFonte } from '../../servicos/avatar.servico';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  standalone: true,
  selector: 'app-layout-administrativo',
  templateUrl: './layout-administrativo.html',
})
export class LayoutAdministrativo {
  protected readonly autenticacao = inject(AutenticacaoServico);
  private readonly avatar = inject(AvatarServico);
  private readonly roteador = inject(Router);
  protected readonly mensagemErro = signal('');

  protected readonly secoes = [
    { nome: 'Visão geral', icone: '◉', rota: '/administracao/painel' },
    { nome: 'Central de Moderação', icone: '◈', rota: '/administracao/moderacao' },
    { nome: 'Empresas', icone: '▦', rota: '/administracao/empresas' },
    { nome: 'Doações', icone: '▰', rota: '/administracao/doacoes' },
    { nome: 'Categorias', icone: '◆', rota: '/administracao/categorias' },
    { nome: 'Notificações', icone: '♧', rota: '/administracao/notificacoes' },
    { nome: 'Denúncias', icone: '⚑', rota: '/administracao/denuncias' },
    { nome: 'Configurações', icone: '⚙', rota: '/administracao/configuracoes' },
  ];

  protected avatarUri(): AvatarFonte {
    const usuario = this.autenticacao.usuario();
    return this.avatar.resolverImagemPerfil(
      usuario,
      usuario?.id ?? 'usuario',
      40,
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
}
