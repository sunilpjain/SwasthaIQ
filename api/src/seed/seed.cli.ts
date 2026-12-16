import { loadConfig } from '../config/config';
import { createDb } from '../db/database';
import { logger } from '../logging/logger';
import { S3FileStore } from '../files/file-store';
import { seed } from './seed';

async function main(): Promise<void> {
  const config = await loadConfig();
  const db = createDb({ connectionString: config.databaseUrl, ssl: config.databaseSsl, max: 1 });
  try {
    // DIG-118: the synthetic photos go to the private bucket; with no bucket (local) they are left out.
    const files = config.filesBucket ? new S3FileStore(config.filesBucket, config.awsRegion) : undefined;
    const result = await seed(db, files);
    logger.info(result, 'seed complete');
  } finally {
    await db.destroy();
  }
}

main().catch((err: unknown) => {
  logger.error({ err: (err as Error).message }, 'seed failed');
  process.exit(1);
});
