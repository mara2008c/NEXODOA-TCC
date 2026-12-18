import { CategoriaCatalogo, SituacaoDoacao } from './catalogo';

export interface CategoriaAdministracao extends CategoriaCatalogo {
  ativa: boolean;
  _count: { doacoes: number };
}

export interface EmpresaAdministracao {
  id: string;
  razaoSocial: string;
  cnpj: string;
  cidade: string;
  estado: string;
  ativa: boolean;
  user: { email: string };
  criadoEm: string;
}

export interface DoacaoAdministracao {
  id: string;
  titulo: string;
  situacao: SituacaoDoacao | 'EM_REVISAO' | 'REJEITADA';
  cidade: string;
  estado: string;
  category: { id: string; nome: string };
  doador: {
    email: string;
    perfil:
      | 'ADMIN'
      | 'EMPRESA_DOADORA'
      | 'ORGANIZACAO_RECEPTORA';
    company: { razaoSocial: string } | null;
  };
}

export interface DenunciaAdministracao {
  id: string;
  motivo: string;
  descricao: string | null;
  situacao: 'ABERTA' | 'EM_ANALISE' | 'RESOLVIDA' | 'REJEITADA';
  criadoEm: string;
  autor: { nome: string; email: string };
  donation: { id: string; titulo: string; doador: { email: string } };
}

export interface NotificacaoAdministracao {
  id: string;
  destinatarioEmail: string;
  tentativa: number;
  resultado: 'PENDENTE' | 'SUCESSO' | 'FALHA';
  erro: string | null;
  criadoEm: string;
  company: { razaoSocial: string };
  donation: {
    id: string;
    titulo: string;
    situacao: SituacaoDoacao;
    category: { nome: string };
  };
}
