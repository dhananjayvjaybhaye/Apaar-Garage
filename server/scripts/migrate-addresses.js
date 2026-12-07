import mongoose from 'mongoose';
import { connectDatabase, DatabaseConnectionError } from '../src/services/database.js';
import { migrateAddresses } from '../src/services/legacy-addresses.js';

const flags = process.argv.slice(2);
if (flags.length > 1 || (flags.length && flags[0] !== '--apply')) {
  console.error('Run npm run migrate:addresses for a dry run, or add -- --apply to save changes.');
  process.exitCode = 1;
} else {
  try {
    await connectDatabase();
    const apply = flags[0] === '--apply';
    const totals = await migrateAddresses({ apply });
    process.stdout.write((apply ? 'Applied ' : 'Dry run ') + JSON.stringify(totals) + '\n');
  } catch (error) {
    console.error(
      error instanceof DatabaseConnectionError
        ? error.message
        : 'Address migration could not finish. It is safe to retry.',
    );
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
