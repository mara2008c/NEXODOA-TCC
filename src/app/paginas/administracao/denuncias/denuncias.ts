import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DenunciaAdministracao } from '../../../modelos/administracao';
import { AdministracaoServico } from '../../../servicos/administracao.servico';

@Component({
  standalone: true,
  selector: 'app-denuncias-administrativo',
  templateUrl: './denuncias.html',
})
export class DenunciasAdministrativo implements OnInit {
  protected readonly administracao = inject(AdministracaoServico);
  private readonly alteracoes = inject(ChangeDetectorRef);
  protected denuncias: DenunciaAdministracao[] = [];
  protected carregando = true;
  protected erro = '';

  async ngOnInit(): Promise<void> {
    await this.carregar();
  }

  async carregar(): Promise<void> {
    this.carregando = true;
    try {
      this.denuncias = await firstValueFrom(
        this.administracao.listarDenuncias(),
      );
      this.erro = '';
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(
        erro,
        'Não foi possível carregar as denúncias.',
      );
    } finally {
      this.carregando = false;
      this.alteracoes.detectChanges();
    }
  }

  async atualizar(
    denuncia: DenunciaAdministracao,
    evento: Event,
  ): Promise<void> {
    const situacao = (evento.target as HTMLSelectElement)
      .value as DenunciaAdministracao['situacao'];
    try {
      await firstValueFrom(
        this.administracao.atualizarSituacaoDenuncia(
          denuncia.id,
          situacao,
        ),
      );
      await this.carregar();
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(
        erro,
        'Não foi possível atualizar a denúncia.',
      );
    } finally {
      this.alteracoes.detectChanges();
    }
  }
}
