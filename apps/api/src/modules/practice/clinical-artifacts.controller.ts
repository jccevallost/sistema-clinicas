import { clinicalPatient } from './application/clinical-patient';
import { SmileService } from './application/smile-service';
import { SmileInput } from './application/smile-images';
import { StoragePort, fileMetadata } from '../files/local-storage';
import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { FacialAssessment, FileMetadata, MAX_CLINICAL_FILE, localDay } from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { ApiZodBody } from '../../common/http/zod';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { RequirePermission } from '../identity/decorators';
import { mediaTypeOf } from './smile-image';

const metadata = fileMetadata;
const SmileConsent = z.object({ granted: z.boolean() });
@ApiTags('archivo clínico')
@ApiBearerAuth()
@Controller('patients/:patientId/artifacts')
export class ClinicalArtifactsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly smileService: SmileService,
    private readonly storage: StoragePort,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('patient:read_clinical')
  list(@Param('patientId', ParseUUIDPipe) patientId: string) {
    return this.prisma.tenant(async (tx) => {
      await clinicalPatient(tx, patientId, 'patient:read_clinical');
      const items = await tx.clinicalArtifact.findMany({
        where: { patientId },
        select: metadata,
        orderBy: { createdAt: 'desc' },
      });
      await this.audit.record(tx, {
        action: 'READ',
        entity: 'clinical_artifacts',
        patientId,
        diff: { count: items.length },
      });
      return { items, ...(await this.smileService.state(tx, patientId)) };
    });
  }

  @Post('assessments')
  @RequirePermission('clinical:write')
  assessment(@Param('patientId', ParseUUIDPipe) patientId: string, @Body() body: unknown) {
    const assessment = FacialAssessment.parse(body);
    const ctx = currentTenant();
    return this.prisma.tenant(async (tx) => {
      await clinicalPatient(tx, patientId, 'clinical:write');
      const row = await tx.clinicalArtifact.create({
        data: {
          clinicId: ctx.clinicId,
          patientId,
          kind: 'FACIAL',
          title: assessment.title,
          details: assessment,
          createdBy: ctx.userId,
        },
        select: metadata,
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'clinical_assessment',
        entityId: row.id,
        patientId,
      });
      return row;
    });
  }

  @Post('files')
  @ApiConsumes('multipart/form-data')
  @RequirePermission('clinical:write')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { files: 1, fileSize: MAX_CLINICAL_FILE, fields: 6, fieldSize: 4096, parts: 7 },
    }),
  )
  async upload(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() body: unknown,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    const data = FileMetadata.parse(body);
    const mediaType = file && mediaTypeOf(file.buffer);
    if (
      !file ||
      !mediaType ||
      file.mimetype !== mediaType ||
      (mediaType === 'application/pdf') !== (data.kind === 'SIGNED_PDF')
    )
      throw new AppError(
        400,
        'FILE_TYPE',
        'El archivo debe ser una fotografía JPEG/PNG o un documento PDF según la categoría.',
      );
    if (data.kind === 'SIGNED_PDF' && data.signedOn > localDay())
      throw new AppError(400, 'SIGN_DATE', 'La fecha de firma debe ser actual o anterior.');
    const ctx = currentTenant();
    const prepared = await this.storage.prepare(file.buffer, mediaType);
    const sha256 = prepared.sha256;
    return this.prisma.tenant(async (tx) => {
      await clinicalPatient(tx, patientId, 'clinical:write');
      const row = await this.storage.write(
        tx,
        {
          clinicId: ctx.clinicId,
          patientId,
          kind: data.kind,
          title: data.title,
          details: data,
          createdBy: ctx.userId,
        },
        prepared,
      );
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'clinical_file',
        entityId: row.id,
        patientId,
        diff: { sha256, kind: data.kind },
      });
      return row;
    });
  }

  @Get(':id/content')
  @RequirePermission('patient:read_clinical')
  @Header('Cache-Control', 'private, no-store')
  content(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.prisma.tenant(async (tx) => {
      await clinicalPatient(tx, patientId, 'patient:read_clinical');
      const row = await this.storage.read(tx, patientId, id);
      await this.audit.record(tx, {
        action: 'DOWNLOAD',
        entity: 'clinical_file',
        entityId: id,
        patientId,
      });
      const ext =
        row.mediaType === 'application/pdf' ? 'pdf' : row.mediaType === 'image/png' ? 'png' : 'jpg';
      return new StreamableFile(row.bytes, {
        type: row.mediaType,
        disposition: `attachment; filename="${id}.${ext}"`,
      });
    });
  }

  @Patch(':id/review')
  @RequirePermission('clinical:write')
  review(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { note, version } = z
      .object({ note: z.string().trim().min(2).max(1500), version: z.number().int().positive() })
      .parse(body);
    return this.prisma.tenant(async (tx) => {
      await clinicalPatient(tx, patientId, 'clinical:write');
      const row = await tx.clinicalArtifact.findFirst({
        where: { id, patientId, kind: { in: ['PHOTO', 'SIMULATION'] } },
        select: metadata,
      });
      if (!row) throw new AppError(404, 'FILE_NOT_FOUND', 'Imagen no encontrada.');
      const details = {
        ...(row.details as Record<string, string>),
        note,
        reviewedAt: new Date().toISOString(),
        reviewedBy: currentTenant().userId,
      };
      const updated = await tx.clinicalArtifact.updateMany({
        where: { id, patientId, version },
        data: { details, version: { increment: 1 } },
      });
      if (!updated.count)
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'La revisión ha cambiado. Abra la imagen de nuevo.',
        );
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'clinical_file.review',
        entityId: id,
        patientId,
        diff: { version: version + 1, previous: row.details, current: details },
      });
      return { id, version: version + 1 };
    });
  }

  @Post('smile-consent')
  @ApiZodBody(SmileConsent)
  @RequirePermission('clinical:write')
  consent(@Param('patientId', ParseUUIDPipe) patientId: string, @Body() body: unknown) {
    const { granted } = SmileConsent.parse(body);
    return this.smileService.consent(patientId, granted);
  }

  @Post(':id/smile')
  @ApiZodBody(SmileInput)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @RequirePermission('clinical:write')
  smile(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.smileService.generate(patientId, id, SmileInput.parse(body));
  }
}
