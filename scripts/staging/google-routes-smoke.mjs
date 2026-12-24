import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GoogleRoutesProvider } from '../../backend/src/pricing/google-routes.ts';

const requireBackend = createRequire(resolve('backend/package.json'));
const lab = requireBackend('dotenv').parse(readFileSync('.env.provider-lab'));
const key = lab.GOOGLE_ROUTES_API_KEY?.trim();
if (!key) {
  console.error('Fill GOOGLE_ROUTES_API_KEY in ignored .env.provider-lab first.');
  process.exit(1);
}
try {
  const provider = new GoogleRoutesProvider(key, {
    getOptionalPositiveIntSetting: async () => 5000,
    getSetting: async (_key, schema) => schema.parse(1.7),
  }, reason => console.error('Routes provider status: ' + reason));
  const result = await provider.distance({ lat: 27.51, lng: 94.50 }, { lat: 27.50, lng: 94.51 });
  if (result.source !== 'maps') throw new Error('Provider fallback');
  console.log('PASS: Google Routes returned ' + result.meters + ' metres for a synthetic test route.');
} catch {
  console.error('Google Routes test did not return a real mapped distance. No key or raw response printed.');
  process.exitCode = 1;
}
