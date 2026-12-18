export type CanalNotificacao = 'email' | 'plataforma';
export type CategoriaNotificacao =
  | 'novasMensagens'
  | 'atualizacoesPublicacoes'
  | 'comentariosInteracoes'
  | 'doacoesRecebidas'
  | 'atualizacoesCampanhas'
  | 'avisosPlataforma'
  | 'segurancaConta'
  | 'novidades';

export interface PreferenciasUsuario {
  notificacoes: {
    canais: Record<CanalNotificacao, boolean>;
    categorias: Record<CategoriaNotificacao, Record<CanalNotificacao, boolean>>;
  };
  acessibilidade: {
    tamanhoFonte: 'menor' | 'padrao' | 'maior';
    altoContraste: boolean;
    reduzirAnimacoes: boolean;
    legibilidade: boolean;
  };
  aparencia: { tema: 'escuro' | 'claro' | 'sistema' };
  privacidade: { compartilharTelefone: boolean };
  gerais: { lembrarCategoria: boolean; categoriaInicial: string };
}

export interface RespostaPreferenciasUsuario {
  configuracoes: PreferenciasUsuario;
  emailVerificado?: boolean;
  suporteDisponivel?: boolean;
  atualizadoEm?: string | null;
}

export interface EstadoSessoes {
  sessaoAtualAtiva: boolean;
  totalAtivas: number;
  outrasSessoes: number;
  historicoAcessosDisponivel: boolean;
}

export const categoriasPreferenciasNotificacao: {
  chave: CategoriaNotificacao;
  rotulo: string;
}[] = [
  { chave: 'novasMensagens', rotulo: 'Novas mensagens' },
  { chave: 'atualizacoesPublicacoes', rotulo: 'Atualizações de publicações' },
  { chave: 'comentariosInteracoes', rotulo: 'Comentários e interações' },
  { chave: 'doacoesRecebidas', rotulo: 'Doações recebidas' },
  { chave: 'atualizacoesCampanhas', rotulo: 'Atualizações de campanhas' },
  { chave: 'avisosPlataforma', rotulo: 'Avisos importantes da plataforma' },
  { chave: 'segurancaConta', rotulo: 'Segurança da conta' },
  { chave: 'novidades', rotulo: 'Novidades e comunicados' },
];
