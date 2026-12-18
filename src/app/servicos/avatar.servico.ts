import { createAvatar } from '@avatar-generator/core';
import {
  ANIMALS,
  animals,
  type AnimalsOptions,
} from '@avatar-generator/style-animals';
import { Injectable, inject } from '@angular/core';
import { DomSanitizer, type SafeUrl } from '@angular/platform-browser';

type AnimalBase = NonNullable<AnimalsOptions['animal']>;
export type AnimalExtra =
  | 'lion'
  | 'tiger'
  | 'owl'
  | 'koala'
  | 'penguin'
  | 'raccoon'
  | 'deer'
  | 'hedgehog'
  | 'giraffe'
  | 'unicorn'
  | 'butterfly';

export type Animal = AnimalBase | AnimalExtra;
export type AvatarHumanoId = `f-${string}` | `m-${string}`;
export type AvatarId = Animal | AvatarHumanoId;
export type AvatarFonte = string | SafeUrl;

export interface AvatarHumano {
  id: AvatarHumanoId;
  genero: 'feminino' | 'masculino';
  rotulo: string;
  tomPele: string;
  cabelo: string;
  estiloCabelo: EstiloCabelo;
  peleHex: string;
  cabeloHex: string;
}

export interface PerfilImagem {
  avatarId?: string;
  fotoUrl?: string | null;
  foto?: string;
}

export type EstiloCabelo = (typeof estilosCabelo)[number];

const animaisExtras: readonly AnimalExtra[] = [
  'lion',
  'tiger',
  'owl',
  'koala',
  'penguin',
  'raccoon',
  'deer',
  'hedgehog',
  'giraffe',
  'unicorn',
  'butterfly',
];

const tonsPele = [
  { rotulo: 'pele com albinismo', hex: '#f5e6df' },
  { rotulo: 'pele muito clara', hex: '#f1d7c6' },
  { rotulo: 'pele clara', hex: '#e5bda0' },
  { rotulo: 'pele branca', hex: '#d8a987' },
  { rotulo: 'pele parda', hex: '#bc805c' },
  { rotulo: 'pele morena', hex: '#905d46' },
  { rotulo: 'pele preta retinta', hex: '#593a34' },
] as const;

const coresCabelo = [
  { rotulo: 'preto', hex: '#211e20' },
  { rotulo: 'castanho escuro', hex: '#493027' },
  { rotulo: 'castanho claro', hex: '#875735' },
  { rotulo: 'loiro', hex: '#d1a950' },
  { rotulo: 'ruivo', hex: '#a94d32' },
  { rotulo: 'grisalho', hex: '#889094' },
  { rotulo: 'branco', hex: '#ecebe6' },
] as const;

const estilosCabelo = [
  'liso curto',
  'liso comprido',
  'ondulado',
  'cacheado',
  'crespo',
  'trancas',
  'trancas afro',
  'raspado',
  'pixie',
  'locs',
  'coque',
  'ondas nos ombros',
  'bob ondulado',
  'afro arredondado',
] as const;

const coresRoupa = ['#2f806d', '#47699c', '#9c5870', '#b27336', '#556b53', '#765a9a'];

function criarAvataresHumanos(): AvatarHumano[] {
  const generos = [
    { prefixo: 'f', genero: 'feminino' },
    { prefixo: 'm', genero: 'masculino' },
  ] as const;

  return generos.flatMap(({ prefixo, genero }, deslocamento) =>
    Array.from({ length: 28 }, (_, indice) => {
      const pele = tonsPele[(indice * 5 + deslocamento) % tonsPele.length];
      const cabelo = coresCabelo[
        (indice * 3 + Math.floor(indice / coresCabelo.length) * 2 + deslocamento * 2) %
          coresCabelo.length
      ];
      const estiloCabelo = estilosCabelo[(indice * 5 + deslocamento) % estilosCabelo.length];
      const identificador = `${prefixo}-${String(indice + 1).padStart(2, '0')}` as AvatarHumanoId;
      const generoRotulo = genero === 'feminino' ? 'Feminino' : 'Masculino';

      return {
        id: identificador,
        genero,
        rotulo: `${generoRotulo} · ${pele.rotulo} · cabelo ${estiloCabelo} ${cabelo.rotulo}`,
        tomPele: pele.rotulo,
        cabelo: cabelo.rotulo,
        estiloCabelo,
        peleHex: pele.hex,
        cabeloHex: cabelo.hex,
      };
    }),
  );
}

function desenharCabeloAtras(estilo: EstiloCabelo, cor: string): string {
  if (['liso comprido', 'ondulado', 'trancas', 'locs', 'ondas nos ombros'].includes(estilo)) {
    return `<path d="M29 61q-4-38 35-43 39 5 35 43l-2 48H31Z" fill="${cor}"/>`;
  }
  if (estilo === 'coque') {
    return `<circle cx="64" cy="24" r="15" fill="${cor}"/><path d="M30 61q-2-36 34-41 36 5 34 41l-2 45H32Z" fill="${cor}"/>`;
  }
  if (estilo === 'trancas afro' || estilo === 'afro arredondado' || estilo === 'crespo') {
    return `<path d="M25 67q-8-43 39-50 47 7 39 50l-5 37H30Z" fill="${cor}"/>`;
  }
  return `<path d="M30 62q-4-37 34-43 38 6 34 43l-3 39H33Z" fill="${cor}"/>`;
}

function desenharCabeloFrente(estilo: EstiloCabelo, cor: string): string {
  switch (estilo) {
    case 'liso comprido':
      return `<path d="M34 54q1-34 30-36 29 2 30 36l-9-5-7-13q-13 12-36 12l-8 9Z" fill="${cor}"/>`;
    case 'ondulado':
    case 'ondas nos ombros':
    case 'bob ondulado':
      return `<path d="M34 57q-9-32 19-40 29-10 42 17l-5 16-8-7-6-16q-14 14-35 12l-7 18Z" fill="${cor}"/><path d="M34 54q-9 13-1 27m61-28q9 13 1 27" fill="none" stroke="${cor}" stroke-width="8" stroke-linecap="round"/>`;
    case 'cacheado':
      return `<path d="M31 59q-8-36 33-41 41 5 33 41l-10-6-4-16-9 10-10-13-11 13-11-8-5 15Z" fill="${cor}"/><g fill="${cor}"><circle cx="33" cy="48" r="8"/><circle cx="45" cy="29" r="9"/><circle cx="62" cy="21" r="9"/><circle cx="80" cy="28" r="9"/><circle cx="94" cy="45" r="8"/></g>`;
    case 'crespo':
    case 'afro arredondado':
      return `<path d="M28 66q-12-47 36-54 48 7 36 54l-9-10-3-18-9 10-10-16-9 15-12-13-8 19-6-5Z" fill="${cor}"/><g fill="${cor}"><circle cx="31" cy="44" r="8"/><circle cx="40" cy="28" r="9"/><circle cx="54" cy="18" r="8"/><circle cx="71" cy="18" r="9"/><circle cx="87" cy="28" r="9"/><circle cx="97" cy="45" r="8"/></g>`;
    case 'trancas':
    case 'trancas afro':
      return `<path d="M32 57q-4-38 32-40 36 2 32 40l-8-8-5-18q-19 12-39 1l-5 19Z" fill="${cor}"/><path d="M34 67q-6 10 2 17t0 17m58-34q6 10-2 17t0 17" fill="none" stroke="${cor}" stroke-width="8" stroke-linecap="round"/><path d="m31 78 8 5m-6 8 7 5m49-18-8 5m6 8-7 5" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2"/>`;
    case 'locs':
      return `<path d="M32 57q-4-38 32-40 36 2 32 40l-8-8-5-18q-19 12-39 1l-5 19Z" fill="${cor}"/><path d="M34 53v45m11-49v54m38-54v54m11-50v45" fill="none" stroke="${cor}" stroke-width="7" stroke-linecap="round"/><path d="M34 70h10m-9 15h9m39-15h10m-9 15h9" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="2"/>`;
    case 'coque':
      return `<path d="M34 56q-3-36 30-39 33 3 30 39l-8-7-6-17q-16 13-33 2l-5 17Z" fill="${cor}"/>`;
    case 'pixie':
      return `<path d="M34 58q-7-32 21-40 29-8 42 18l-5 15-11-8-7-14q-10 13-29 12l-7 20Z" fill="${cor}"/>`;
    case 'raspado':
      return `<path d="M36 50q2-29 28-31 26 2 28 31-13-10-28-10T36 50Z" fill="${cor}"/>`;
    case 'liso curto':
      return `<path d="M34 57q-5-35 30-39 35 4 30 39l-9-8-5-17q-16 12-35 6l-4 18Z" fill="${cor}"/>`;
    default:
      return `<path d="M34 57q-5-35 30-39 35 4 30 39l-9-8-5-17q-16 12-35 6l-4 18Z" fill="${cor}"/>`;
  }
}

function gerarSvgHumano(perfil: AvatarHumano, seed: string, size: number): string {
  const hash = [...`${perfil.id}:${seed}`].reduce(
    (valor, caractere) => (valor * 31 + caractere.charCodeAt(0)) >>> 0,
    11,
  );
  const fundo = fundos[hash % fundos.length];
  const roupa = coresRoupa[(hash >>> 4) % coresRoupa.length];
  const face = hash % 3 === 0
    ? 'M39 47q0-20 25-22 25 2 25 22v23q-4 26-25 31-21-5-25-31Z'
    : hash % 3 === 1
      ? 'M37 46q0-21 27-22 27 1 27 22v24q-5 26-27 31-22-5-27-31Z'
      : 'M38 46q0-20 26-22 26 2 26 22v24q-3 25-26 31-23-6-26-31Z';
  const sorriso = hash % 4 === 0
    ? 'M53 84q11 6 22 0'
    : hash % 4 === 1
      ? 'M53 83q11 10 22 0'
      : 'M54 84q10 4 20 0';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128"><circle cx="64" cy="64" r="62" fill="${fundo}"/><circle cx="64" cy="64" r="53" fill="#fff" opacity=".18"/><path d="M19 128q4-33 45-36 41 3 45 36Z" fill="${roupa}"/><path d="M54 91v19q10 8 20 0V91Z" fill="${perfil.peleHex}"/>${desenharCabeloAtras(perfil.estiloCabelo, perfil.cabeloHex)}<path d="${face}" fill="${perfil.peleHex}"/><path d="M37 62q-10-1-8 10 2 8 10 7m52-17q10-1 8 10-2 8-10 7" fill="${perfil.peleHex}"/>${desenharCabeloFrente(perfil.estiloCabelo, perfil.cabeloHex)}<path d="M48 62q6-4 12 0m8 0q6-4 12 0" fill="none" stroke="#493831" stroke-width="2.5" stroke-linecap="round"/><ellipse cx="54" cy="68" rx="2.4" ry="3" fill="#342e2d"/><ellipse cx="74" cy="68" rx="2.4" ry="3" fill="#342e2d"/><path d="M64 69q-1 8-4 11 4 2 8 0" fill="none" stroke="#9c6c56" stroke-width="2" stroke-linecap="round"/><path d="${sorriso}" fill="none" stroke="#8f514d" stroke-width="2.5" stroke-linecap="round"/><circle cx="46" cy="78" r="4" fill="#eaa19a" opacity=".4"/><circle cx="82" cy="78" r="4" fill="#eaa19a" opacity=".4"/></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

const ilustracoesExtras: Record<AnimalExtra, string> = {
  lion: `
    <path d="m64 13 12 10 16-6 7 15 16 8-7 16 8 15-15 10-3 17-18-1-16 12-14-12-18 1-3-17-15-10 8-15-7-16 16-8 7-15 16 6Z" fill="#d88a39"/>
    <circle cx="64" cy="61" r="34" fill="#f3c878"/>
    <path d="M37 48q8-10 17 0m20 0q9-10 17 0" fill="none" stroke="#48352d" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="64" cy="72" rx="18" ry="13" fill="#ffe5aa"/>
    <path d="m60 68 4-3 4 3-4 4Z" fill="#49352d"/>
    <path d="M64 72v5m0 0q-6 7-11 0m11 0q6 7 11 0" fill="none" stroke="#49352d" stroke-width="3" stroke-linecap="round"/>
    <circle cx="50" cy="58" r="3" fill="#49352d"/><circle cx="78" cy="58" r="3" fill="#49352d"/>`,
  tiger: `
    <path d="M34 38 29 24l17 9q18-10 36 0l17-9-5 16q10 16 4 36-8 25-34 25T30 76q-6-22 4-38Z" fill="#ed9343"/>
    <path d="m40 34 5 15-12-8m50-7-5 15 12-8M57 32l7 17 7-17M33 59l14 5-12 5m60-10-14 5 12 5M52 93l6-14m18 14-6-14" fill="none" stroke="#573a32" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <ellipse cx="64" cy="70" rx="27" ry="22" fill="#f8c37c"/>
    <circle cx="51" cy="63" r="3" fill="#49352d"/><circle cx="77" cy="63" r="3" fill="#49352d"/>
    <ellipse cx="64" cy="76" rx="13" ry="9" fill="#ffe5b6"/>
    <path d="m60 72 4-3 4 3-4 4Z" fill="#49352d"/>
    <path d="M64 76v4m0 0q-5 6-10 0m10 0q5 6 10 0" fill="none" stroke="#49352d" stroke-width="3" stroke-linecap="round"/>`,
  owl: `
    <path d="m30 47 4-24 19 14q11-5 22 0l19-14 4 24q10 15 4 36-8 29-38 29T30 83q-6-21 0-36Z" fill="#96684d"/>
    <ellipse cx="64" cy="74" rx="31" ry="28" fill="#f4e3bd"/>
    <circle cx="48" cy="61" r="14" fill="#fffaf0"/><circle cx="80" cy="61" r="14" fill="#fffaf0"/>
    <circle cx="49" cy="62" r="6" fill="#44352e"/><circle cx="79" cy="62" r="6" fill="#44352e"/>
    <circle cx="51" cy="60" r="2" fill="#fff"/><circle cx="81" cy="60" r="2" fill="#fff"/>
    <path d="m59 76 5-5 5 5-5 8Z" fill="#e99c44"/>
    <path d="M48 101q16 10 32 0m-43-4-10 9m62-9 10 9" fill="none" stroke="#614735" stroke-width="4" stroke-linecap="round"/>`,
  koala: `
    <circle cx="32" cy="48" r="23" fill="#aeb6b7"/><circle cx="96" cy="48" r="23" fill="#aeb6b7"/>
    <circle cx="32" cy="48" r="12" fill="#f2b8a6"/><circle cx="96" cy="48" r="12" fill="#f2b8a6"/>
    <circle cx="64" cy="64" r="41" fill="#aeb6b7"/>
    <ellipse cx="64" cy="77" rx="21" ry="18" fill="#e9e9df"/>
    <circle cx="49" cy="59" r="3" fill="#38434a"/><circle cx="79" cy="59" r="3" fill="#38434a"/>
    <ellipse cx="64" cy="72" rx="9" ry="13" fill="#38434a"/>
    <path d="M64 84q-7 7-13 1m13-1q7 7 13 1" fill="none" stroke="#38434a" stroke-width="3" stroke-linecap="round"/>
    <path d="M36 42q-3-10 4-16m52 16q3-10-4-16" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`,
  penguin: `
    <ellipse cx="64" cy="70" rx="39" ry="48" fill="#33475c"/>
    <path d="M39 69q0-30 25-35 25 5 25 35v28q-25 17-50 0Z" fill="#fffaf0"/>
    <path d="M27 65q-13 13-7 36 12 2 21-9m60-27q13 13 7 36-12 2-21-9" fill="#33475c"/>
    <circle cx="52" cy="53" r="4" fill="#26313d"/><circle cx="76" cy="53" r="4" fill="#26313d"/>
    <path d="m57 64 7-5 7 5-7 8Z" fill="#f5a344"/>
    <path d="M51 111q13 7 26 0" fill="none" stroke="#ed9a3e" stroke-width="6" stroke-linecap="round"/>`,
  raccoon: `
    <path d="M34 42 29 22l22 12q13-5 26 0l22-12-5 20q11 17 4 39-9 25-34 25T30 81q-7-22 4-39Z" fill="#aeb7bd"/>
    <path d="M35 55q13-13 29 1 16-14 29-1l-6 18q-12-8-23 0-11-8-23 0Z" fill="#414b56"/>
    <ellipse cx="49" cy="61" rx="7" ry="6" fill="#fff"/><ellipse cx="79" cy="61" rx="7" ry="6" fill="#fff"/>
    <circle cx="50" cy="62" r="3" fill="#26313d"/><circle cx="78" cy="62" r="3" fill="#26313d"/>
    <ellipse cx="64" cy="79" rx="15" ry="11" fill="#eef0ec"/>
    <path d="m60 74 4-3 4 3-4 4Z" fill="#303941"/>
    <path d="M64 78v5m0 0q-6 6-11 0m11 0q6 6 11 0" fill="none" stroke="#424c55" stroke-width="3" stroke-linecap="round"/>`,
  deer: `
    <path d="M43 40q-6-12-17-13m17 13q-4-14 0-22m42 22q6-12 17-13M85 40q4-14 0-22M26 27l-8-7m8 7 8-8m68 8 8-7m-8 7-8-8" fill="none" stroke="#80543c" stroke-width="5" stroke-linecap="round"/>
    <path d="M39 42 28 34q-3 17 12 22m49-14 11-8q3 17-12 22" fill="#c98d5c"/>
    <path d="M38 49q0-22 26-23 26 1 26 23v30q-9 21-26 21T38 79Z" fill="#d9a875"/>
    <circle cx="51" cy="61" r="3" fill="#46372f"/><circle cx="77" cy="61" r="3" fill="#46372f"/>
    <ellipse cx="64" cy="78" rx="19" ry="15" fill="#f5e5c9"/>
    <ellipse cx="64" cy="73" rx="6" ry="5" fill="#493831"/>
    <path d="M64 78v5m0 0q-6 6-11 0m11 0q6 6 11 0" fill="none" stroke="#493831" stroke-width="3" stroke-linecap="round"/>
    <circle cx="45" cy="43" r="4" fill="#f3dfb9"/><circle cx="83" cy="43" r="4" fill="#f3dfb9"/>`,
  hedgehog: `
    <path d="M23 77 19 57l18 7-2-22 19 12 7-23 12 23 19-12-2 22 19-7-5 23q-12 23-39 23T23 77Z" fill="#8c664f"/>
    <path d="M35 82q0-28 29-31 27 3 29 31-4 24-29 24T35 82Z" fill="#dcae83"/>
    <circle cx="53" cy="77" r="3" fill="#493a32"/><circle cx="77" cy="77" r="3" fill="#493a32"/>
    <ellipse cx="65" cy="88" rx="8" ry="6" fill="#493a32"/>
    <path d="M52 96q13 9 26 0" fill="none" stroke="#493a32" stroke-width="3" stroke-linecap="round"/>
    <circle cx="44" cy="88" r="5" fill="#e98f85" opacity=".8"/><circle cx="86" cy="88" r="5" fill="#e98f85" opacity=".8"/>`,
  giraffe: `
    <path d="M40 43 29 30q-4 15 11 22m48-9 11-13q4 15-11 22" fill="#e9bd57"/>
    <path d="M45 32q-4-12-11-16m49 16q4-12 11-16m-60 0v-8m49 8v-8" fill="none" stroke="#9d6835" stroke-width="5" stroke-linecap="round"/>
    <circle cx="34" cy="16" r="6" fill="#e9bd57"/><circle cx="94" cy="16" r="6" fill="#e9bd57"/>
    <path d="M38 48q0-25 26-25t26 25v34q-9 20-26 20T38 82Z" fill="#f2cf72"/>
    <path d="m48 48 7-6 6 5-4 8-8 1Zm24-3 8-4 6 7-5 7-8-2Zm-28 21 7-5 7 5-2 8-9 1Zm31 2 7-6 8 5-3 8-9 1Z" fill="#b8793e"/>
    <circle cx="52" cy="58" r="3" fill="#45362f"/><circle cx="76" cy="58" r="3" fill="#45362f"/>
    <ellipse cx="64" cy="74" rx="15" ry="11" fill="#fff0bf"/>
    <path d="M64 70v5m0 0q-5 5-10 0m10 0q5 5 10 0" fill="none" stroke="#493831" stroke-width="3" stroke-linecap="round"/>`,
  unicorn: `
    <path d="M36 40q-18 17-9 43l13 22 14-16m28-49q20 16 17 42l-12 24-14-17" fill="#a77fbd"/>
    <path d="m52 39 12-29 12 31Z" fill="#f3c45f"/>
    <path d="M39 44q0-24 25-27 25 3 25 27v33q-8 22-25 22T39 77Z" fill="#f7eee9"/>
    <path d="M46 34q12-19 31-10M43 43q-8 7-5 19m47-21q9 9 6 22" fill="none" stroke="#d59bc2" stroke-width="8" stroke-linecap="round"/>
    <circle cx="52" cy="60" r="3" fill="#483a44"/><circle cx="76" cy="60" r="3" fill="#483a44"/>
    <ellipse cx="64" cy="74" rx="17" ry="12" fill="#fffaf7"/>
    <path d="M64 72v4m0 0q-6 7-12 0m12 0q6 7 12 0" fill="none" stroke="#8c6475" stroke-width="3" stroke-linecap="round"/>
    <path d="m91 37 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="#f5c45d"/>`,
  butterfly: `
    <path d="M60 59C45 30 18 27 17 49q-1 18 34 22-24 4-23 23 2 18 31-1l5-19Z" fill="#ef89aa"/>
    <path d="M68 59c15-29 42-32 43-10q1 18-34 22 24 4 23 23-2 18-31-1l-5-19Z" fill="#8d8cda"/>
    <path d="M60 74C47 61 34 63 36 76q2 12 24 12m8-14c13-13 26-11 24 2q-2 12-24 12" fill="#f3bf63"/>
    <path d="M64 44v56" fill="none" stroke="#513f61" stroke-width="7" stroke-linecap="round"/>
    <path d="M61 46q-9-13-15-9m21 9q9-13 15-9" fill="none" stroke="#513f61" stroke-width="3" stroke-linecap="round"/>
    <circle cx="32" cy="49" r="5" fill="#fff4e8"/><circle cx="96" cy="49" r="5" fill="#fff4e8"/>
    <circle cx="48" cy="78" r="4" fill="#fff4e8"/><circle cx="80" cy="78" r="4" fill="#fff4e8"/>`,
};

const fundos = ['#d9f3e2', '#dceefa', '#ffedcf', '#ece1f4', '#ffe2df'];

@Injectable({ providedIn: 'root' })
export class AvatarServico {
  private readonly sanitizador = inject(DomSanitizer);
  readonly animais: readonly Animal[] = [...ANIMALS, ...animaisExtras];
  readonly humanos = criarAvataresHumanos();

  gerar(animal: Animal, seed: string, size = 128): SafeUrl {
    const dataUri = this.ehAnimalBase(animal)
      ? createAvatar(animals, { seed, animal, size }).toDataUri()
      : this.gerarIlustracaoExtra(animal, seed, size);
    return this.sanitizador.bypassSecurityTrustUrl(dataUri);
  }

  gerarAvatar(avatarId: AvatarId, seed: string, size = 128): SafeUrl {
    if (this.ehAnimal(avatarId)) return this.gerar(avatarId, seed, size);
    const humano = this.humanos.find((item) => item.id === avatarId);
    if (!humano) throw new Error(`Identificador de avatar humano inválido: ${avatarId}`);
    return this.sanitizador.bypassSecurityTrustUrl(gerarSvgHumano(humano, seed, size));
  }

  resolverImagemPerfil(perfil: PerfilImagem | null | undefined, seed: string, size = 128): AvatarFonte {
    const fotoLegada = perfil?.foto && !perfil.foto.startsWith('animal:') && !perfil.foto.startsWith('human:')
      ? perfil.foto
      : null;
    const fotoUrl = perfil?.fotoUrl || fotoLegada;
    if (fotoUrl && /^(https?:\/\/|\/api\/uploads\/)/.test(fotoUrl)) return fotoUrl;

    const avatarIdInformado = perfil?.avatarId;
    const avatarId = avatarIdInformado && this.ehAvatar(avatarIdInformado)
      ? avatarIdInformado
      : this.avatarDaFoto(perfil?.foto) ?? 'cat';
    return this.gerarAvatar(avatarId, seed, size);
  }

  ehAnimal(valor: string): valor is Animal {
    return this.animais.some((animal) => animal === valor);
  }

  ehAvatarHumano(valor: string): valor is AvatarHumanoId {
    return this.humanos.some((humano) => humano.id === valor);
  }

  ehAvatar(valor: string): valor is AvatarId {
    return this.ehAnimal(valor) || this.ehAvatarHumano(valor);
  }

  avatarDaFoto(foto: string | undefined): AvatarId | null {
    if (foto?.startsWith('animal:')) {
      const animal = foto.slice(7);
      return this.ehAnimal(animal) ? animal : null;
    }
    if (foto?.startsWith('human:')) {
      const avatarId = foto.slice(6);
      return this.ehAvatarHumano(avatarId) ? avatarId : null;
    }
    return null;
  }

  private ehAnimalBase(animal: Animal): animal is AnimalBase {
    return ANIMALS.some((item) => item === animal);
  }

  private gerarIlustracaoExtra(animal: AnimalExtra, seed: string, size: number): string {
    const hash = [...seed].reduce((valor, caractere) => (
      (valor * 31 + caractere.charCodeAt(0)) >>> 0
    ), 7);
    const fundo = fundos[hash % fundos.length];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128"><circle cx="64" cy="64" r="62" fill="${fundo}"/><circle cx="64" cy="64" r="53" fill="#fff" opacity=".18"/><g stroke="#433a37" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">${ilustracoesExtras[animal]}</g></svg>`;
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  }
}
