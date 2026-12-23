import { hashString, makeRng } from './dmath.ts';
import type { Genome } from './genome.ts';
import { isDaily } from './link.ts';

export interface Lore { title: string; epithet: string; city: string; ship: string; hunter: string; echoes: [string, string, string]; zones: Record<string, string> }

const KIND = { serpent: ['Coil', 'Long Tide', 'River'], whale: ['Cathedral', 'Drowned Bell', 'Slow Thunder'], tortoise: ['Island', 'Patient Hill', 'Walking Shore'], drake: ['Crown', 'Broken Mast', 'Red Horizon'], isopod: ['Fortress', 'Thousand Doors', 'Armoured Dark'] } as const;
const SKY = { storm: 'of Storms', dusk: 'at the End of Day', dawn: 'before Morning', fog: 'without Shores', night: 'under No Stars' } as const;

export function makeLore(g: Genome): Lore {
  const r = makeRng(hashString(g.key, 4242));
  const syl = () => r.pick(['ost', 'mar', 'vel', 'kha', 'sel', 'dro', 'ith', 'une', 'bal', 'ora', 'cyr', 'neth']);
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  const city = cap(syl() + syl() + r.pick(['a', 'eth', 'os', 'ium', 'ar']));
  const ship = r.pick(['Patience', 'Second Sorrow', 'Lantern', 'Good Intent', 'Halcyon', 'Last Letter', 'Persephone', 'Winter Bride']);
  const hunter = cap(syl() + r.pick(['en', 'a', 'is', 'or'])) + ' ' + cap(syl() + r.pick(['mark', 'wright', 'low', 'strand']));
  const years = r.int(90, 900);
  const daily = isDaily(g.name);
  const pretty = g.name.replace(/[-_]+/g, ' ').trim().replace(/(^|\s)\S/g, (c) => c.toLocaleUpperCase());
  const title = daily ? 'Beast of ' + new Date(g.key.slice(6) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : pretty || 'Nameless';
  return {
    title, city, ship, hunter,
    epithet: `The ${r.pick(KIND[g.kind])} ${SKY[g.weather]}`,
    echoes: [
      r.pick([`The ${ship} did not sink. She ran aground on something that breathed.`, `Log of the ${ship}: "The island has moved again. The captain says islands do not move."`]),
      r.pick([`${city} has stood here for ${years} years. The children learn to walk by the rhythm of its lungs.`, `In ${city} nobody owns a level table. They build for the lean, and bow when it sleeps.`]),
      r.pick([`${hunter} drove the first harpoon at dawn and wept by noon. "It looked back," the diary says.`, `${hunter} reached the heart and came down again. Asked why, she said only: "It was dreaming of us."`]),
    ],
    zones: { wrecks: `The ${ship} Shoals`, forest: 'The Breathing Wood', city: `The City of ${city}`, rifts: 'The Gill Rifts', neck: `${hunter.split(' ')[1]}'s Ladder`, crown: 'The Crown' },
  };
}
