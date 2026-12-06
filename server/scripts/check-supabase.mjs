import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });
try {
  const { checkSchema } = await import('../src/cloud/connection.js');
  const stats = await checkSchema();
  if (!Number.isSafeInteger(Number(stats?.total))) throw Error('Unexpected database response.');
  console.log('Connected to the Namma Nagara Supabase schema. Shared reports:', stats.total);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
