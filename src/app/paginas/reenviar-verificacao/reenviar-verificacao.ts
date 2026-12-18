import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

@Component({
  imports: [RouterLink],
  standalone: true,
  selector: 'app-reenviar-verificacao',
  templateUrl: './reenviar-verificacao.html',
})
export class ReenviarVerificacao {
  private readonly rota = inject(ActivatedRoute);
  private readonly roteador = inject(Router);
  protected readonly email = this.rota.snapshot.queryParamMap.get('email') ?? '';

  constructor() {
    if (this.email) {
      void this.roteador.navigate(['/verificar-email'], {
        queryParams: { email: this.email },
        replaceUrl: true,
      });
    }
  }
}
