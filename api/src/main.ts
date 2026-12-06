import 'reflect-metadata';
import { AwsCognitoAdmin } from './auth/cognito-admin';
import { CognitoTokenVerifier } from './auth/token-verifier';
import { createApp } from './bootstrap';
import { loadConfig } from './config/config';
import { createDb } from './db/database';
import { migrate } from './db/migrate';
import { MemoryFileStore, S3FileStore } from './files/file-store';
import { InlineJobQueue, SqsJobQueue } from './jobs/job-queue';
import { SarvamSpeechEngine } from './dictation/sarvam-engine';
import { BedrockNoteStructurer, UnavailableNoteStructurer } from './dictation/note-structurer';
import { UnavailableSpeechEngine } from './dictation/speech-engine';
import { BedrockLabReader, UnavailableLabReader } from './labs/lab-reader';
import { TextractOcrReader } from './scans/textract-ocr';
import { VisionOcrReader } from './scans/vision-ocr';
import { logger } from './logging/logger';

async function main(): Promise<void> {
  const config = await loadConfig();
  const db = createDb({ connectionString: config.databaseUrl, ssl: config.databaseSsl });

  if (process.env.MIGRATE_ON_START !== 'false') {
    const ran = await migrate(db);
    if (ran.length) logger.info({ applied: ran }, 'migrations applied');
  }

  const app = await createApp({
    db,
    verifier: new CognitoTokenVerifier(
      config.cognito.issuer,
      config.cognito.appClientIds,
      undefined,
      config.cognito.jwksUrl,
    ),
    cognitoAdmin: new AwsCognitoAdmin(config.cognito.userPoolId, config.awsRegion),
    version: config.version,
    files: config.filesBucket ? new S3FileStore(config.filesBucket, config.awsRegion) : new MemoryFileStore(),
    jobs: config.jobsQueueUrl ? new SqsJobQueue(config.jobsQueueUrl, config.awsRegion) : new InlineJobQueue(),
    // On AWS (a files bucket is set) lab reports are read by Bedrock; locally, reading is off.
    labReader: config.filesBucket ? new BedrockLabReader(config.awsRegion) : new UnavailableLabReader(),
    // DIG-57: dictation relays to Sarvam when its key is set (Secrets Manager); otherwise it is off.
    speech: config.sarvamApiKey ? new SarvamSpeechEngine(config.sarvamApiKey) : new UnavailableSpeechEngine(),
    // DIG-59: on AWS, like lab reading; locally the transcript card keeps "Add to …".
    structurer: config.filesBucket
      ? new BedrockNoteStructurer(config.awsRegion)
      : new UnavailableNoteStructurer(),
    // DIG-63: scanned pages are read by Textract and Claude vision on AWS; locally, reading is off.
    ...(config.filesBucket
      ? { ocrReaders: [new TextractOcrReader(config.awsRegion), new VisionOcrReader(config.awsRegion)] }
      : {}),
  });
  await app.listen(config.port, '0.0.0.0');
  logger.info({ port: config.port, env: config.env, version: config.version }, 'api listening');
}

main().catch((err: unknown) => {
  logger.fatal({ err: (err as Error).message }, 'api failed to start');
  process.exit(1);
});
