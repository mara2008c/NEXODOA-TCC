import { Routes } from '@angular/router';
import { LayoutAdministrativo } from './componentes/layout-administrativo/layout-administrativo';
import { LayoutPublico } from './componentes/layout-publico/layout-publico';
import { Cadastro } from './paginas/cadastro/cadastro';
import { Doacoes } from './paginas/doacoes/doacoes';
import { Entrar } from './paginas/entrar/entrar';
import { Configuracoes } from './paginas/configuracoes/configuracoes';
import { EditarPerfil } from './paginas/editar-perfil/editar-perfil';
import { MinhasDoacoes } from './paginas/minhas-doacoes/minhas-doacoes';
import { NaoEncontrada } from './paginas/nao-encontrada/nao-encontrada';
import { Notificacoes } from './paginas/notificacoes/notificacoes';
import { Publicar } from './paginas/publicar/publicar';
import { RecuperarAcesso } from './paginas/recuperar-acesso/recuperar-acesso';
import { CategoriasAdministrativo } from './paginas/administracao/categorias/categorias';
import { ConfiguracoesAdministrativo } from './paginas/administracao/configuracoes/configuracoes';
import { DenunciasAdministrativo } from './paginas/administracao/denuncias/denuncias';
import { DoacoesAdministracao } from './paginas/administracao/doacoes-administracao/doacoes-administracao';
import { EmpresasAdministrativo } from './paginas/administracao/empresas/empresas';
import { NotificacoesAdministracao } from './paginas/administracao/notificacoes-administracao/notificacoes-administracao';
import { PerfilAdministrativo } from './paginas/administracao/perfil/perfil';
import { PessoasAdministrativo } from './paginas/administracao/pessoas/pessoas';
import { PainelAdministrativo } from './paginas/administracao/painel/painel';
import { autenticadoGuarda } from './guardas/autenticado.guarda';
import { perfilGuarda } from './guardas/perfil.guarda';
import { RedefinirSenha } from './paginas/redefinir-senha/redefinir-senha';
import { VerificarEmail } from './paginas/verificar-email/verificar-email';
import { ReenviarVerificacao } from './paginas/reenviar-verificacao/reenviar-verificacao';

export const rotas: Routes = [
  {
    path: 'administracao',
    component: LayoutAdministrativo,
    canActivate: [perfilGuarda],
    data: { perfis: ['ADMIN'] },
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'painel' },
      {
        path: 'painel',
        component: PainelAdministrativo,
        title: 'Visão geral administrativa | NexoDoa',
      },
      { path: 'empresas', component: EmpresasAdministrativo, title: 'Empresas | NexoDoa' },
      {
        path: 'pessoas',
        component: PessoasAdministrativo,
        title: 'Pessoas físicas | NexoDoa',
      },
      {
        path: 'doacoes',
        component: DoacoesAdministracao,
        title: 'Doações | Administração | NexoDoa',
      },
      {
        path: 'categorias',
        component: CategoriasAdministrativo,
        title: 'Categorias | NexoDoa',
      },
      {
        path: 'notificacoes',
        component: NotificacoesAdministracao,
        title: 'Notificações | Administração | NexoDoa',
      },
      {
        path: 'denuncias',
        component: DenunciasAdministrativo,
        title: 'Denúncias | NexoDoa',
      },
      {
        path: 'configuracoes',
        component: ConfiguracoesAdministrativo,
        title: 'Configurações | NexoDoa',
      },
      {
        path: 'perfil',
        component: PerfilAdministrativo,
        title: 'Perfil administrativo | NexoDoa',
      },
    ],
  },
  {
    path: '',
    component: LayoutPublico,
    children: [
      { path: '', component: Entrar, title: 'Entrar | NexoDoa' },
      { path: 'entrar', component: Entrar, title: 'Entrar | NexoDoa' },
      { path: 'cadastro', component: Cadastro, title: 'Cadastro | NexoDoa' },
      {
        path: 'recuperar-acesso',
        component: RecuperarAcesso,
        title: 'Recuperar acesso | NexoDoa',
      },
      {
        path: 'redefinir-senha',
        component: RedefinirSenha,
        title: 'Redefinir senha | NexoDoa',
      },
      {
        path: 'verificar-email',
        component: VerificarEmail,
        title: 'Confirmar e-mail | NexoDoa',
      },
      {
        path: 'reenviar-verificacao',
        component: ReenviarVerificacao,
        title: 'Reenviar verificação | NexoDoa',
      },
      { path: 'home', component: Doacoes, title: 'Home | Catálogo | NexoDoa' },
      { path: 'doacoes', component: Doacoes, title: 'Catálogo | NexoDoa' },
      {
        path: 'publicar',
        component: Publicar,
        canActivate: [perfilGuarda],
        data: { perfis: ['EMPRESA_DOADORA'] },
        title: 'Publicar doação | NexoDoa',
      },
      {
        path: 'minhas-doacoes',
        component: MinhasDoacoes,
        canActivate: [perfilGuarda],
        data: { perfis: ['EMPRESA_DOADORA'] },
        title: 'Minhas doações | NexoDoa',
      },
      {
        path: 'notificacoes',
        component: Notificacoes,
        canActivate: [perfilGuarda],
        data: {
          perfis: ['EMPRESA_DOADORA', 'ORGANIZACAO_RECEPTORA'],
        },
        title: 'Notificações | NexoDoa',
      },
      {
        path: 'configuracoes',
        component: Configuracoes,
        canActivate: [autenticadoGuarda],
        title: 'Configurações | NexoDoa',
      },
      {
        path: 'editar-perfil',
        component: EditarPerfil,
        canActivate: [autenticadoGuarda],
        title: 'Editar perfil | NexoDoa',
      },
      { path: 'painel', redirectTo: 'configuracoes', pathMatch: 'full' },
      { path: '**', component: NaoEncontrada, title: 'Página não encontrada | NexoDoa' },
    ],
  },
];
