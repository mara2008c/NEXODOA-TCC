import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DoacaoCatalogo } from '../../modelos/catalogo';
import { CatalogoServico } from '../../servicos/catalogo.servico';

@Component({
  imports: [RouterLink],
  standalone: true,
  selector: 'app-salvos',
  templateUrl: './salvos.html',
})
export class Salvos implements OnInit {
  protected readonly catalogo = inject(CatalogoServico);
  private readonly alteracoes = inject(ChangeDetectorRef);
  protected itens: DoacaoCatalogo[] = [];
  protected carregando = true;
  protected removendoId: string | null = null;
  protected erro = '';

  async ngOnInit(): Promise<void> {
    await this.carregar();
  }

  async carregar(): Promise<void> {
    this.carregando = true;
    this.erro = '';
    try {
      this.itens = await firstValueFrom(this.catalogo.listarSalvos());
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível carregar seus itens salvos.');
    } finally {
      this.carregando = false;
      this.alteracoes.detectChanges();
    }
  }

  async remover(doacaoId: string): Promise<void> {
    this.removendoId = doacaoId;
    this.erro = '';
    try {
      await firstValueFrom(this.catalogo.removerSalvo(doacaoId));
      this.itens = this.itens.filter((item) => item.id !== doacaoId);
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível remover este item dos salvos.');
    } finally {
      this.removendoId = null;
      this.alteracoes.detectChanges();
    }
  }
}