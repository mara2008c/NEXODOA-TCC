import { Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { Animal, AvatarServico } from '../../servicos/avatar.servico';

@Component({
  standalone: true,
  selector: 'app-avatar-galeria',
  templateUrl: './avatar-galeria.html',
})
export class AvatarGaleria {
  private readonly autenticacao = inject(AutenticacaoServico);
  private readonly avatar = inject(AvatarServico);

  protected readonly animais = this.avatar.animais;
  protected readonly selecionado = signal<Animal | null>(this.animalAtual());
  protected readonly popoverAberto = signal(false);
  protected readonly salvando = signal(false);
  protected readonly mensagem = signal('');

  protected readonly rotulos: Record<Animal, string> = {
    cat: 'Gato',
    dog: 'Cachorro',
    bear: 'Urso',
    fox: 'Raposa',
    panda: 'Panda',
    bunny: 'Coelho',
    frog: 'Sapo',
    monkey: 'Macaco',
  };

  protected abrirPopover(): void {
    this.popoverAberto.set(true);
  }

  protected fecharPopover(): void {
    this.popoverAberto.set(false);
  }

  protected selecionar(animal: Animal): void {
    this.selecionado.set(animal);
    this.mensagem.set('');
  }

  protected selecionarAleatorio(): void {
    const indice = Math.floor(Math.random() * this.animais.length);
    this.selecionar(this.animais[indice]);
  }

  protected fotoAtual(): string | null {
    return this.avatar.gerarDaFoto(
      this.autenticacao.usuario()?.foto,
      this.autenticacao.usuario()?.id ?? 'usuario',
      128,
    );
  }

  protected uri(animal: Animal): string {
    return this.avatar.gerar(animal, this.autenticacao.usuario()?.id ?? 'usuario', 128);
  }

  protected async enviarFoto(evento: Event): Promise<void> {
    const arquivo = (evento.target as HTMLInputElement).files?.[0];
    if (!arquivo) return;

    this.salvando.set(true);
    this.mensagem.set('');
    try {
      await firstValueFrom(this.autenticacao.atualizarFoto(arquivo));
      this.selecionado.set(null);
      this.mensagem.set('Foto atualizada.');
      this.fecharPopover();
    } catch {
      this.mensagem.set('Não foi possível enviar a foto.');
    } finally {
      this.salvando.set(false);
    }
  }

  protected async removerFoto(): Promise<void> {
    this.salvando.set(true);
    this.mensagem.set('');
    try {
      await firstValueFrom(this.autenticacao.removerFoto());
      this.selecionado.set(null);
      this.mensagem.set('Foto removida.');
      this.fecharPopover();
    } catch {
      this.mensagem.set('Não foi possível remover a foto.');
    } finally {
      this.salvando.set(false);
    }
  }

  protected async confirmar(): Promise<void> {
    const animal = this.selecionado();
    if (!animal) return;

    this.salvando.set(true);
    this.mensagem.set('');
    try {
      await firstValueFrom(this.autenticacao.atualizarAvatar(animal));
      this.mensagem.set('Avatar atualizado.');
      this.fecharPopover();
    } catch {
      this.mensagem.set('Não foi possível salvar o avatar.');
    } finally {
      this.salvando.set(false);
    }
  }

  private animalAtual(): Animal | null {
    const foto = this.autenticacao.usuario()?.foto;
    if (!foto?.startsWith('animal:')) return null;
    const animal = foto.slice(7);
    return this.avatar.animais.includes(animal as Animal) ? (animal as Animal) : null;
  }
}
