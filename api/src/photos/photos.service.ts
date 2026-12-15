import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BODY_SITES,
  PHOTO_EYES,
  PHOTO_SIDES,
  PHOTO_TYPES,
  REPORT_MAX_BYTES,
  type BodySite,
  type PatientPhoto,
  type PhotoEye,
  type PhotoSide,
  type PhotoType,
  type VisitPhoto,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import type { FileStore } from '../files/file-store';
import { FILES } from '../jobs/tokens';
import { logger } from '../logging/logger';
import { assertUuid } from '../patients/patient-row';
import { sniffType, type UploadPart } from '../reports/report-files';

/**
 * DIG-94: photos on a visit: fundus, slit-lamp, a photo of a paper sketch (instead of drawing),
 * or other. Uploaded through the API like reports and scans (DIG-65/62), so the phone's upload
 * queue holds them while offline and a retry (same clientUploadId) is stored once. Files go to the
 * private bucket under ids only. Only the visit's own doctor adds or removes them; once the visit
 * is signed they can still be added (shown as added later) but not removed (also a DB trigger).
 */

export interface PhotoInput {
  photoType: PhotoType;
  eye: PhotoEye | null;
  bodySite: BodySite | null;
  side: PhotoSide | null;
  clientUploadId: string | null;
}

const bad = (code: string, message: string) => new BadRequestException({ code, message });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The multipart form fields: photoType, optional eye and clientUploadId; bodySite (and side) for clinical. */
export function parsePhotoInput(body: Record<string, unknown>): PhotoInput {
  const photoType = body.photoType;
  if (typeof photoType !== 'string' || !(PHOTO_TYPES as readonly string[]).includes(photoType)) {
    throw bad('bad_photo_type', `photoType must be one of ${PHOTO_TYPES.join(', ')}`);
  }
  const eye = body.eye === undefined || body.eye === '' ? null : body.eye;
  if (eye !== null && (typeof eye !== 'string' || !(PHOTO_EYES as readonly string[]).includes(eye))) {
    throw bad('bad_eye', `eye must be one of ${PHOTO_EYES.join(', ')}`);
  }
  const pick = <T extends string>(k: string, list: readonly T[]): T | null => {
    const v = body[k] === undefined || body[k] === '' ? null : body[k];
    if (v !== null && (typeof v !== 'string' || !(list as readonly string[]).includes(v))) {
      throw bad(`bad_${k === 'bodySite' ? 'body_site' : k}`, `${k} must be one of ${list.join(', ')}`);
    }
    return v as T | null;
  };
  const bodySite = pick('bodySite', BODY_SITES);
  const side = pick('side', PHOTO_SIDES);
  if (photoType === 'clinical' && !bodySite) {
    throw bad('body_site_needed', 'A clinical photo needs its body site');
  }
  if (photoType !== 'clinical' && (bodySite || side)) {
    throw bad('body_site_clinical_only', 'Only clinical photos have a body site');
  }
  const id = body.clientUploadId;
  if (id !== undefined && id !== '' && (typeof id !== 'string' || !UUID.test(id))) {
    throw bad('bad_client_upload_id', 'clientUploadId must be a UUID');
  }
  return {
    photoType: photoType as PhotoType,
    eye: eye as PhotoEye | null,
    bodySite,
    side,
    clientUploadId: typeof id === 'string' && id ? id.toLowerCase() : null,
  };
}

type PhotoRow = {
  id: string;
  patient_id: string;
  visit_id: string | null;
  photo_type: PhotoType | null;
  eye: PhotoEye | null;
  body_site: BodySite | null;
  photo_side: PhotoSide | null;
  mime_type: string;
  bytes: number;
  created_at: Date;
  created_by: string;
  display_name: string;
  visit_status: 'draft' | 'signed';
  visit_doctor: string;
  signed_at: Date | null;
};

const toPhoto = (r: PhotoRow, userId: string): VisitPhoto => ({
  id: r.id,
  patientId: r.patient_id,
  visitId: r.visit_id ?? '',
  photoType: r.photo_type ?? 'other',
  eye: r.eye,
  bodySite: r.body_site,
  side: r.photo_side,
  mimeType: r.mime_type,
  bytes: r.bytes,
  createdAt: new Date(r.created_at).toISOString(),
  createdByName: r.display_name,
  addedAfterSigning: !!r.signed_at && new Date(r.created_at) > new Date(r.signed_at),
  canRemove: r.visit_status === 'draft' && r.visit_doctor === userId,
});

@Injectable()
export class PhotosService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILES) private readonly files: FileStore,
  ) {}

  /** One JPG or PNG photo per upload, at most 10 MB. */
  async upload(user: AuthUser, visitId: string, input: PhotoInput, parts: UploadPart[]): Promise<VisitPhoto> {
    assertUuid(visitId, 'Visit');
    const visit = await this.db
      .selectFrom('visits')
      .select(['patient_id', 'doctor_id'])
      .where('id', '=', visitId)
      .executeTakeFirst();
    if (!visit) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
    if (visit.doctor_id !== user.id) {
      throw new ForbiddenException({
        code: 'not_your_visit',
        message: 'This visit belongs to another doctor',
      });
    }

    const earlier = await this.byClientId(user.id, input.clientUploadId);
    if (earlier) return this.one(user, earlier);

    const [part, ...extra] = parts;
    if (!part) throw bad('no_file', 'Add a photo');
    if (extra.length) throw bad('one_photo', 'Add one photo at a time');
    if (part.size > REPORT_MAX_BYTES) throw bad('too_large', 'A photo can be at most 10 MB');
    const type = sniffType(part.buffer);
    if (type !== 'image/jpeg' && type !== 'image/png') {
      throw bad('unsupported_file', 'Photos must be JPG or PNG');
    }

    const id = randomUUID();
    const key = `patients/${visit.patient_id}/photos/${id}.${type === 'image/png' ? 'png' : 'jpg'}`;
    await this.files.put(key, part.buffer, type);
    try {
      await this.db
        .insertInto('attachments')
        .values({
          id,
          patient_id: visit.patient_id,
          visit_id: visitId,
          kind: 'photo',
          photo_type: input.photoType,
          eye: input.eye,
          body_site: input.bodySite,
          photo_side: input.side,
          s3_key: key,
          mime_type: type,
          bytes: part.buffer.length,
          pages: 1,
          status: 'ready',
          client_upload_id: input.clientUploadId,
          created_by: user.id,
        })
        .execute();
    } catch (err) {
      const winner = await this.byClientId(user.id, input.clientUploadId);
      if (winner) return this.one(user, winner);
      throw err;
    }
    logger.info(
      { photoId: id, visitId, photoType: input.photoType, bytes: part.buffer.length },
      'photo uploaded',
    );
    return this.one(user, id);
  }

  /** The visit's photos, oldest first. Both doctors can see them. */
  async list(user: AuthUser, visitId: string): Promise<VisitPhoto[]> {
    assertUuid(visitId, 'Visit');
    const rows = await this.query()
      .where('attachments.visit_id', '=', visitId)
      .orderBy('attachments.created_at')
      .execute();
    return rows.map((r) => toPhoto(r, user.id));
  }

  /**
   * DIG-132: a patient's photos across visits (any doctor), oldest visit first, for comparing one
   * body site over time. With a site, only clinical photos of that site.
   */
  async forPatient(user: AuthUser, patientId: string, site: string | undefined): Promise<PatientPhoto[]> {
    assertUuid(patientId, 'Patient');
    if (site !== undefined && !(BODY_SITES as readonly string[]).includes(site)) {
      throw bad('bad_body_site', `site must be one of ${BODY_SITES.join(', ')}`);
    }
    const patient = await this.db
      .selectFrom('patients')
      .select('id')
      .where('id', '=', patientId)
      .executeTakeFirst();
    if (!patient) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
    let q = this.query().where('attachments.patient_id', '=', patientId);
    if (site) q = q.where('attachments.body_site', '=', site as BodySite);
    const rows = await q.orderBy('visits.visit_date').orderBy('attachments.created_at').execute();
    return rows.map((r) => ({ ...toPhoto(r, user.id), visitDate: r.visit_date }));
  }

  /** Only the visit's own doctor, only while the visit is a draft. */
  async remove(user: AuthUser, id: string): Promise<void> {
    assertUuid(id, 'Photo');
    const row = await this.query().where('attachments.id', '=', id).executeTakeFirst();
    if (!row) throw new NotFoundException({ code: 'not_found', message: 'Photo not found' });
    if (row.visit_doctor !== user.id) {
      throw new ForbiddenException({
        code: 'not_your_visit',
        message: 'This visit belongs to another doctor',
      });
    }
    if (row.visit_status === 'signed') {
      throw new ConflictException({
        code: 'visit_signed',
        message: 'Photos of a signed visit stay with the record',
      });
    }
    // The file stays in the private bucket (as for cleared test visits); the record goes.
    await this.db.deleteFrom('attachments').where('id', '=', id).execute();
    logger.info({ photoId: id, visitId: row.visit_id }, 'photo removed');
  }

  private async one(user: AuthUser, id: string): Promise<VisitPhoto> {
    const row = await this.query().where('attachments.id', '=', id).executeTakeFirst();
    if (!row) throw new NotFoundException({ code: 'not_found', message: 'Photo not found' });
    return toPhoto(row, user.id);
  }

  private async byClientId(userId: string, clientUploadId: string | null): Promise<string | null> {
    if (!clientUploadId) return null;
    const row = await this.db
      .selectFrom('attachments')
      .select('id')
      .where('created_by', '=', userId)
      .where('client_upload_id', '=', clientUploadId)
      .where('kind', '=', 'photo')
      .executeTakeFirst();
    return row?.id ?? null;
  }

  private query() {
    return this.db
      .selectFrom('attachments')
      .innerJoin('users', 'users.id', 'attachments.created_by')
      .innerJoin('visits', 'visits.id', 'attachments.visit_id')
      .select([
        'attachments.id',
        'attachments.patient_id',
        'attachments.visit_id',
        'attachments.photo_type',
        'attachments.eye',
        'attachments.body_site',
        'attachments.photo_side',
        'visits.visit_date',
        'attachments.mime_type',
        'attachments.bytes',
        'attachments.created_at',
        'attachments.created_by',
        'users.display_name',
        'visits.status as visit_status',
        'visits.doctor_id as visit_doctor',
        'visits.signed_at',
      ])
      .where('attachments.kind', '=', 'photo');
  }
}
