import { Routes } from '@angular/router';
import { LayoutPublico } from './componentes/layout-publico/layout-publico';
import { autenticadoGuarda } from './guardas/autenticado.guarda';
import { perfilGuarda } from './guardas/perfil.guarda';

export const rotas: Routes = [
  {
    path: 'administracao',
    component: LayoutPublico,
    canActivate: [perfilGuarda],
    data: { perfis: ['ADMIN'] },
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'painel' },
      {
        path: 'painel',
        loadComponent: () => import('./paginas/administracao/painel/painel').then((pagina) => pagina.PainelAdministrativo),
        title: 'Visão geral administrativa | NexoDoa',
      },
      {
        path: 'empresas',
        loadComponent: () => import('./paginas/administracao/empresas/empresas').then((pagina) => pagina.EmpresasAdministrativo),
        title: 'Empresas | NexoDoa',
      },
      {
        path: 'doacoes',
        loadComponent: () => import('./paginas/administracao/doacoes-administracao/doacoes-administracao').then((pagina) => pagina.DoacoesAdministracao),
        title: 'Doações | Administração | NexoDoa',
      },
      {
        path: 'categorias',
        loadComponent: () => import('./paginas/administracao/categorias/categorias').then((pagina) => pagina.CategoriasAdministrativo),
        title: 'Categorias | NexoDoa',
      },
      {
        path: 'notificacoes',
        loadComponent: () => import('./paginas/administracao/notificacoes-administracao/notificacoes-administracao').then((pagina) => pagina.NotificacoesAdministracao),
        title: 'Notificações | Administração | NexoDoa',
      },
      {
        path: 'denuncias',
        loadComponent: () => import('./paginas/administracao/denuncias/denuncias').then((pagina) => pagina.DenunciasAdministrativo),
        title: 'Denúncias | NexoDoa',
      },
      {
        path: 'moderacao',
        loadComponent: () => import('./paginas/administracao/moderacao/moderacao').then((pagina) => pagina.ModeracaoAdministrativo),
        title: 'Central de Moderação | NexoDoa',
      },
      {
        path: 'configuracoes',
        loadComponent: () => import('./paginas/administracao/configuracoes/configuracoes').then((pagina) => pagina.ConfiguracoesAdministrativo),
        title: 'Configurações | NexoDoa',
      },
      {
        path: 'perfil',
        loadComponent: () => import('./paginas/administracao/perfil/perfil').then((pagina) => pagina.PerfilAdministrativo),
        title: 'Perfil administrativo | NexoDoa',
      },
    ],
  },
  {
    path: '',
    component: LayoutPublico,
    children: [
      {
        path: '',
        loadComponent: () => import('./paginas/entrar/entrar').then((pagina) => pagina.Entrar),
        title: 'Entrar | NexoDoa',
      },
      {
        path: 'entrar',
        loadComponent: () => import('./paginas/entrar/entrar').then((pagina) => pagina.Entrar),
        title: 'Entrar | NexoDoa',
      },
      {
        path: 'cadastro',
        loadComponent: () => import('./paginas/cadastro/cadastro').then((pagina) => pagina.Cadastro),
        title: 'Cadastro | NexoDoa',
      },
      {
        path: 'recuperar-acesso',
        loadComponent: () => import('./paginas/recuperar-acesso/recuperar-acesso').then((pagina) => pagina.RecuperarAcesso),
        title: 'Recuperar acesso | NexoDoa',
      },
      {
        path: 'redefinir-senha',
        loadComponent: () => import('./paginas/redefinir-senha/redefinir-senha').then((pagina) => pagina.RedefinirSenha),
        title: 'Redefinir senha | NexoDoa',
      },
      {
        path: 'verificar-email',
        loadComponent: () => import('./paginas/verificar-email/verificar-email').then((pagina) => pagina.VerificarEmail),
        title: 'Confirmar e-mail | NexoDoa',
      },
      {
        path: 'reenviar-verificacao',
        loadComponent: () => import('./paginas/reenviar-verificacao/reenviar-verificacao').then((pagina) => pagina.ReenviarVerificacao),
        title: 'Reenviar verificação | NexoDoa',
      },
      {
        path: 'confirmar-alteracao-email',
        loadComponent: () => import('./paginas/confirmar-alteracao-email/confirmar-alteracao-email').then((pagina) => pagina.ConfirmarAlteracaoEmail),
        title: 'Confirmar novo e-mail | NexoDoa',
      },
      {
        path: 'recorrer-penalidade',
        loadComponent: () => import('./paginas/recorrer-penalidade/recorrer-penalidade').then((pagina) => pagina.RecorrerPenalidade),
        title: 'Contestar penalidade | NexoDoa',
      },
      {
        path: 'home',
        loadComponent: () => import('./paginas/doacoes/doacoes').then((pagina) => pagina.Doacoes),
        title: 'Home | Catálogo | NexoDoa',
      },
      {
        path: 'doacoes',
        loadComponent: () => import('./paginas/doacoes/doacoes').then((pagina) => pagina.Doacoes),
        title: 'Catálogo | NexoDoa',
      },
      {
        path: 'publicar',
        loadComponent: () => import('./paginas/publicar/publicar').then((pagina) => pagina.Publicar),
        canActivate: [perfilGuarda],
        data: { perfis: ['EMPRESA_DOADORA'] },
        title: 'Publicar doação | NexoDoa',
      },
      {
        path: 'minhas-doacoes',
        loadComponent: () => import('./paginas/minhas-doacoes/minhas-doacoes').then((pagina) => pagina.MinhasDoacoes),
        canActivate: [perfilGuarda],
        data: { perfis: ['EMPRESA_DOADORA', 'ORGANIZACAO_RECEPTORA'] },
        title: 'Minhas doações | NexoDoa',
      },
      {
        path: 'notificacoes',
        loadComponent: () => import('./paginas/notificacoes/notificacoes').then((pagina) => pagina.Notificacoes),
        canActivate: [perfilGuarda],
        data: {
          perfis: ['EMPRESA_DOADORA', 'ORGANIZACAO_RECEPTORA'],
        },
        title: 'Notificações | NexoDoa',
      },
      {
        path: 'mensagens',
        loadComponent: () => import('./paginas/mensagens/mensagens').then((pagina) => pagina.Mensagens),
        canActivate: [perfilGuarda],
        data: { perfis: ['EMPRESA_DOADORA', 'ORGANIZACAO_RECEPTORA', 'ADMIN'] },
        title: 'Mensagens | NexoDoa',
      },
      {
        path: 'salvos',
        loadComponent: () => import('./paginas/salvos/salvos').then((pagina) => pagina.Salvos),
        canActivate: [autenticadoGuarda],
        title: 'Salvos | NexoDoa',
      },
      {
        path: 'configuracoes/notificacoes',
        loadComponent: () =>
          import('./paginas/configuracoes-notificacoes/configuracoes-notificacoes').then(
            (pagina) => pagina.ConfiguracoesNotificacoes,
          ),
        canActivate: [autenticadoGuarda],
        title: 'Configurações de notificações | NexoDoa',
      },
      {
        path: 'configuracoes',
        loadComponent: () =>
          import('./paginas/configuracoes/configuracoes').then(
            (pagina) => pagina.Configuracoes,
          ),
        canActivate: [autenticadoGuarda],
        title: 'Configurações | NexoDoa',
      },
      {
        path: 'editar-perfil',
        redirectTo: 'configuracoes',
        pathMatch: 'full',
      },
      { path: 'painel', redirectTo: 'configuracoes', pathMatch: 'full' },
      {
        path: '**',
        loadComponent: () => import('./paginas/nao-encontrada/nao-encontrada').then((pagina) => pagina.NaoEncontrada),
        title: 'Página não encontrada | NexoDoa',
      },
    ],
  },
];
