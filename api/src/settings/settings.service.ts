import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { OCR_ENGINE_SETTINGS, type OcrEngineConfig, type OcrEngineSetting } from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';

/** DIG-63: settings the admin changes at run time, kept in app_settings. */
@Injectable()
export class SettingsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Which OCR engines read scanned pages: both (default), or one forced by the admin. */
  async ocrEngine(): Promise<OcrEngineConfig> {
    const row = await this.db
      .selectFrom('app_settings')
      .select('value')
      .where('key', '=', 'ocr_engine')
      .executeTakeFirst();
    const value = row?.value as OcrEngineSetting | undefined;
    return { engine: value && OCR_ENGINE_SETTINGS.includes(value) ? value : 'both' };
  }

  async setOcrEngine(admin: AuthUser, engine: unknown): Promise<OcrEngineConfig> {
    if (typeof engine !== 'string' || !(OCR_ENGINE_SETTINGS as readonly string[]).includes(engine)) {
      throw new BadRequestException({
        code: 'invalid_body',
        message: `engine must be one of ${OCR_ENGINE_SETTINGS.join(', ')}`,
      });
    }
    await this.db
      .insertInto('app_settings')
      .values({ key: 'ocr_engine', value: engine, updated_by: admin.id })
      .onConflict((oc) =>
        oc.column('key').doUpdateSet({ value: engine, updated_by: admin.id, updated_at: new Date() }),
      )
      .execute();
    return { engine: engine as OcrEngineSetting };
  }
}
