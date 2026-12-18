export type SituacaoDenunciaUsuario =
  | 'ABERTA'
  | 'EM_INVESTIGACAO'
  | 'CONFIRMADA'
  | 'IMPROCEDENTE'
  | 'ARQUIVADA';

export interface DenunciaUsuarioModeracao {
  id: string;
  categoria: string;
  descricao: string;
  ocorridoEm: string | null;
  situacao: SituacaoDenunciaUsuario;
  decisao: string | null;
  criadaEm: string;
  atualizadaEm: string;
  referencia: { tipo: string; id: string; titulo: string } | null;
  denunciado: { id: string; nome: string; email: string; perfil: string };
  denunciante: { nome: string; email: string } | null;
  denunciasRelacionadas: number;
  evidencias: number;
}

export interface DetalheDenunciaModeracao extends Omit<DenunciaUsuarioModeracao, 'evidencias'> {
  evidencias: EvidenciaModeracao[];
  relacionadas: { id: string; categoria: string; situacao: SituacaoDenunciaUsuario; criadaEm: string }[];
  historico: { id: string; acao: string; detalhes: string; criadaEm: string; administrador: string | null }[];
}

export interface EvidenciaModeracao {
  id: string;
  nome: string;
  tipo: string;
  tamanhoBytes: number;
  criadaEm: string;
  retencaoAte: string | null;
  preservada: boolean;
  motivoPreservacao: string | null;
  preservadaPor: string | null;
  url: string;
}

export interface PenalidadeModeracao {
  id: string;
  usuario: { id: string; nome: string; email: string };
  administrador: string;
  denunciaId: string | null;
  tipo: string;
  categoria: string;
  motivo: string;
  observacoes: string | null;
  criadaEm: string;
  expiraEm: string | null;
  situacao: 'ATIVA' | 'REMOVIDA' | 'EXPIRADA';
  removidaEm: string | null;
  motivoRemocao: string | null;
}

export interface RecursoModeracao {
  id: string;
  usuario: { id: string; nome: string; email: string };
  penalidadeId: string;
  penalidade: { tipo: string; motivo: string };
  informacao: string;
  situacao: 'PENDENTE' | 'MANTIDA' | 'REMOVIDA';
  criadaEm: string;
  expiraEm: string;
  decisao: string | null;
  decididaEm: string | null;
  podeRevisar: boolean;
}

export interface AuditoriaModeracao {
  id: string;
  acao: string;
  detalhes: string;
  criadaEm: string;
  ator: string;
  alvo: string | null;
  denunciaId: string | null;
  penalidadeId: string | null;
  recursoId: string | null;
}

export interface ReincidenteModeracao {
  id: string;
  nome: string;
  email: string;
  denuncias: number;
  confirmadas: number;
  penalidades: number;
}
