import { createAvatar } from '@avatar-generator/core';
import {
  ANIMALS,
  animals,
  type AnimalsOptions,
} from '@avatar-generator/style-animals';
import { Injectable } from '@angular/core';

export type Animal = NonNullable<AnimalsOptions['animal']>;

@Injectable({ providedIn: 'root' })
export class AvatarServico {
  readonly animais = ANIMALS;

  gerar(animal: Animal, seed: string, size = 128): string {
    return createAvatar(animals, { seed, animal, size }).toDataUri();
  }

  gerarDaFoto(foto: string | undefined, seed: string, size = 128): string | null {
    if (!foto) return null;

    if (foto.startsWith('animal:')) {
      const animal = foto.slice(7);
      if (ANIMALS.includes(animal as Animal)) {
        return this.gerar(animal as Animal, seed, size);
      }
      return null;
    }

    if (/^(data:image\/svg\+xml|https?:\/\/|\/api\/)/.test(foto)) {
      return foto;
    }

    return null;
  }
}
