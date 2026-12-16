import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { REPORT_MAX_BYTES, type PatientPhoto, type VisitPhoto } from '@swasthyaiq/shared';
import { Audit } from '../audit/audit.interceptor';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { parsePhotoInput, PhotosService } from './photos.service';

/**
 * DIG-94: photos on a visit (fundus, slit-lamp, a photo of a sketch, other; DIG-132: clinical,
 * with a body site). Doctors only.
 */
@ApiTags('photos')
@ApiBearerAuth()
@Roles('doctor')
@Controller()
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  /**
   * Multipart form: `photoType` (fundus | slit_lamp | sketch | other | clinical), optional `eye`
   * (OD | OS | OU) and `clientUploadId`, `bodySite` (required for clinical) and `side` (left |
   * right | both | midline), and `files` (one JPG or PNG, at most 10 MB).
   * View the photo with GET /reports/:id/file.
   */
  @Post('visits/:id/photos')
  @Audit('photo.upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FilesInterceptor('files', 1, {
      limits: { fileSize: REPORT_MAX_BYTES, files: 1, fields: 6, fieldSize: 200 },
    }),
  )
  upload(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) visitId: string,
    @UploadedFiles() files: { buffer: Buffer; size: number }[] | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<VisitPhoto> {
    return this.photos.upload(
      user,
      visitId,
      parsePhotoInput(body ?? {}),
      (files ?? []).map((f) => ({ buffer: f.buffer, size: f.size })),
    );
  }

  @Get('visits/:id/photos')
  list(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) visitId: string,
  ): Promise<VisitPhoto[]> {
    return this.photos.list(user, visitId);
  }

  /**
   * DIG-132: the patient's photos across visits, oldest visit first, each with its visit date.
   * `site` keeps only clinical photos of that body site (for side-by-side comparison).
   */
  @Get('patients/:id/photos')
  forPatient(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) patientId: string,
    @Query('site') site?: string,
  ): Promise<PatientPhoto[]> {
    return this.photos.forPatient(user, patientId, site || undefined);
  }

  /** Only the visit's own doctor, only while the visit is a draft. */
  @Delete('photos/:id')
  @HttpCode(204)
  @Audit('photo.remove')
  async remove(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    await this.photos.remove(user, id);
  }
}
