export type PerfilUsuario =
  | 'ADMIN'
  | 'EMPRESA_DOADORA'
  | 'ORGANIZACAO_RECEPTORA';

export interface Usuario {
  id: string;
  nome: string;
  email: string;
  perfil: PerfilUsuario;
  telefone: string;
  foto?: string;
}

export interface RespostaAutenticacao {
  usuario: Usuario | null;
  verificacaoEmailEnviada?: boolean;
}

export interface DadosCadastro {
  tipo: 'EMPRESA_DOADORA' | 'ORGANIZACAO_RECEPTORA';
  email: string;
  senha: string;
  telefone: string;
  aceitouTermos: boolean;
  nome?: string;
  razaoSocial?: string;
  cnpj?: string;
  responsavel?: string;
  endereco?: string;
  cidade?: string;
  estado?: string;
}
