import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';

@Component({
  imports: [RouterLink],
  standalone: true,
  selector: 'app-confirmar-alteracao-email',
  template: `
    <section class="pagina-autenticacao">
      <div class="cartao-formulario">
        <p class="etiqueta-formulario">Segurança da conta</p>
        <h1>Confirmar novo e-mail</h1>
        @if (carregando) {
          <p role="status">Validando o link…</p>
        } @else if (mensagem) {
          <p role="status">{{ mensagem }}</p>
          <a class="botao botao-destaque botao-largo" routerLink="/entrar">Ir para entrar</a>
        } @else {
          <p role="alert">{{ erro }}</p>
          <a class="botao botao-contorno botao-largo" routerLink="/configuracoes">Voltar às configurações</a>
        }
      </div>
    </section>
  `,
})
export class ConfirmarAlteracaoEmail implements OnInit {
  private readonly rota = inject(ActivatedRoute);
  private readonly autenticacao = inject(AutenticacaoServico);
  protected carregando = true;
  protected mensagem = '';
  protected erro = '';

  async ngOnInit(): Promise<void> {
    const token = this.rota.snapshot.queryParamMap.get('token') ?? '';
    if (!token) {
      this.erro = 'O link de confirmação está incompleto.';
      this.carregando = false;
      return;
    }
    try {
      const resposta = await firstValueFrom(this.autenticacao.confirmarAlteracaoEmail(token));
      this.mensagem = resposta.mensagem;
    } catch (erro: unknown) {
      this.erro = this.autenticacao.mensagemErro(erro, 'Não foi possível confirmar o novo e-mail.');
    } finally {
      this.carregando = false;
    }
  }
}
