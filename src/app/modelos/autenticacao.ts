export type PerfilUsuario =
  | 'ADMIN'
  | 'EMPRESA_DOADORA'
  | 'ORGANIZACAO_RECEPTORA';

export interface Usuario {
  id: string;
  nome: string;
  email: string;
  emailVerificado?: boolean;
  perfil: PerfilUsuario;
  telefone: string;
  demonstracao?: boolean;
  foto?: string;
  avatarId?: string;
  fotoUrl?: string | null;
  tipoImagem?: 'avatar' | 'foto';
}

export interface RespostaAutenticacao {
  usuario: Usuario | null;
  verificacaoEmailEnviada?: boolean;
  codigoRenovado?: boolean;
  emailAlterado?: boolean;
  mensagem?: string;
  token?: string;
}

export type PerfilDemonstracao = 'ONG' | 'EMPRESA' | 'ADMIN';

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
