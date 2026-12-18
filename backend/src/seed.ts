import './lib/localEnv';
import { ensureTables } from './lib/localTables';
import { resetAndSeed } from './lib/seedData';

await ensureTables();
await resetAndSeed();
console.log('seeded: 16 BLANKET, 12 JACKET across hub-north and hub-south');
