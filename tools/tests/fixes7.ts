// Правки по плейтесту 7 (2026-12-04): вассал воюет только вместе с сюзереном. npm run test:fixes7
import { newSim, sameAfterReload } from './common';
import * as diplo from '../../src/sim/diplomacy';

const ok = (name: string, v: boolean) => { console.log(v ? 'OK  ' : 'FAIL', name); if (!v) process.exitCode = 1; };
const step = (sim: ReturnType<typeof newSim>, n: number) => { for (let i = 0; i < n; i++) { sim.step(); sim.events = []; } };

// ---- 1. вассал вступает в войну, в которую сюзерен вступился за союзника ----
{
  const sim = newSim(['rome']);
  sim.treaties = sim.treaties.filter((t) => !['rome', 'egypt', 'seleucid', 'illyria'].includes(t.a) && !['rome', 'egypt', 'seleucid', 'illyria'].includes(t.b));
  diplo.sign(sim, 'alliance', 'rome', 'egypt');
  diplo.sign(sim, 'vassal', 'rome', 'illyria');
  ok('Египет напал на Селевкидов', sim.declareWar('egypt', 'seleucid'));
  ok('Рим (игрок) сам не вступил', !sim.atWar('rome', 'seleucid'));
  diplo.joinWar(sim, 'rome', 'egypt', 'seleucid');
  ok('Рим вступился за союзника', sim.atWar('rome', 'seleucid'));
  ok('вассал Рима вступил вместе с ним', sim.atWar('illyria', 'seleucid'));
  // вассал не заключает отдельный мир
  ok('вассал не может мириться отдельно', !sim.offerPeace('illyria', 'seleucid', false) && sim.atWar('illyria', 'seleucid'));
  // мир сюзерена — мир вассала
  sim.makePeace('rome', 'seleucid', []);
  ok('мир Рима закончил войну вассала', !sim.atWar('illyria', 'seleucid'));
  ok('детерминизм', sameAfterReload(sim, 48 * 2));
}

// ---- 2. новый вассал теряет свои союзы и не воюет против союзника сюзерена ----
{
  const sim = newSim(['rome']);
  const all = ['rome', 'egypt', 'macedon', 'thrace'];
  sim.treaties = sim.treaties.filter((t) => !all.includes(t.a) && !all.includes(t.b));
  sim.wars = sim.wars.filter((w) => !all.includes(w.a) && !all.includes(w.b));
  diplo.sign(sim, 'alliance', 'rome', 'egypt');
  diplo.sign(sim, 'alliance', 'thrace', 'macedon');
  diplo.sign(sim, 'vassal', 'rome', 'thrace');
  ok('союз вассала с Македонией расторгнут', !diplo.allied(sim, 'thrace', 'macedon'));
  // Македония нападает на союзника Рима — вассал Рима за Македонию не вступается
  sim.truces.clear();
  sim.declareWar('macedon', 'egypt');
  ok('вассал не воюет против союзника сюзерена', !sim.atWar('thrace', 'egypt'));
  // старое сохранение: вассал уже воюет против союзника сюзерена — порядок наводится сам
  sim.wars.push({ a: 'thrace', b: 'egypt', since: sim.tick, defender: 'egypt' });
  sim.treaties.push({ kind: 'alliance', a: 'thrace', b: 'macedon', since: sim.tick });
  step(sim, 12);
  ok('старая война вассала против союзника сюзерена закончилась', !sim.atWar('thrace', 'egypt'));
  ok('старый союз вассала снят', !diplo.allied(sim, 'thrace', 'macedon'));
}

// ---- 3. вассалы не входят в коалиции ----
{
  const sim = newSim(['__none']);
  const ov = 'rome', v = 'illyria';
  diplo.sign(sim, 'vassal', ov, v);
  sim.coalitions.set('macedon', new Set([v, 'thrace']));
  ok('вассал не вступает в войну коалиции', !diplo.coalitionJoiners(sim, 'macedon').includes(v));
}
