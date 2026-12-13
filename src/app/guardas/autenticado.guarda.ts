import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of, throwError } from 'rxjs';
import { AutenticacaoServico } from '../servicos/autenticacao.servico';

export const autenticadoGuarda: CanActivateFn = (_rota, estado) => {
  const autenticacao = inject(AutenticacaoServico);
  const roteador = inject(Router);
  const destino = roteador.createUrlTree(['/entrar'], {
    queryParams: { voltar: estado.url },
  });

  return autenticacao.carregarSessao().pipe(
    map(({ usuario }) => (usuario ? true : destino)),
    catchError((erro: unknown) => {
      if (erro instanceof HttpErrorResponse && erro.status === 401) {
        autenticacao.usuario.set(null);
        return of(destino);
      }
      return throwError(() => erro);
    }),
  );
};
