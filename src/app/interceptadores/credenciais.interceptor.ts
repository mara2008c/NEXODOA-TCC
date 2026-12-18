import { HttpInterceptorFn } from '@angular/common/http';

export const credenciaisInterceptor: HttpInterceptorFn = (requisicao, proximo) => {
  const token = localStorage.getItem('nexodoa_token');
  const requisicaoAutenticada = token
    ? requisicao.clone({ withCredentials: true, setHeaders: { Authorization: `Bearer ${token}` } })
    : requisicao.clone({ withCredentials: true });

  return proximo(requisicaoAutenticada);
};
