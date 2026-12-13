import { inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of, throwError } from 'rxjs';
import { PerfilUsuario } from '../modelos/autenticacao';
import { AutenticacaoServico } from '../servicos/autenticacao.servico';

export const perfilGuarda: CanActivateFn = (rota, estado) => {
  const autenticacao = inject(AutenticacaoServico);
  const roteador = inject(Router);
  const permitidos = rota.data['perfis'] as PerfilUsuario[];

  return autenticacao.carregarSessao().pipe(
    map(({ usuario }) => {
      if (!usuario) {
        return roteador.createUrlTree(['/entrar'], {
          queryParams: { voltar: estado.url },
        });
      }
      return permitidos.includes(usuario.perfil)
        ? true
        : roteador.createUrlTree(['/home']);
    }),
    catchError((erro: unknown) => {
      if (erro instanceof HttpErrorResponse && erro.status === 401) {
        autenticacao.usuario.set(null);
        return of(
          roteador.createUrlTree(['/entrar'], {
            queryParams: { voltar: '/administracao/painel' },
          }),
        );
      }
      return throwError(() => erro);
    }),
  );
};
