import { createHash } from 'node:crypto';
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
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { effectiveGrant, type Permission } from '@dental/domain';
import { FacialAssessment, FileMetadata, MAX_CLINICAL_FILE, localDay } from '@dental/shared';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, type Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { currentTenant } from '../../common/tenancy/tenant-context';
import { RequirePermission } from '../identity/decorators';
import { generateSmile, mediaTypeOf } from './smile-image';

const metadata = {
  id: true,
  kind: true,
  title: true,
  details: true,
  version: true,
  sha256: true,
  createdAt: true,
  byteLength: true,
  mediaType: true,
} as const;

@ApiTags('archivo clínico')
@ApiBearerAuth()
@Controller('patients/:patientId/artifacts')
export class ClinicalArtifactsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  private async patient(tx: Tx, patientId: string, permission: Permission) {
    const ctx = currentTenant();
    const restricted = [permission, 'patient:read_demographics'].some(
      (key) =>
        effectiveGrant(ctx.role, key as Permission, ctx.permissionsOverride)?.scope === 'ASSIGNED',
    );
    const assigned =
      !restricted ||
      (await tx.practiceRecord.findFirst({
        where: {
          patientId,
          memberId: ctx.membershipId,
          kind: { in: ['REFERRAL', 'APPOINTMENT'] },
          deletedAt: null,
        },
        select: { id: true },
      }));
    if (
      !assigned ||
      !(await tx.patient.findFirst({
        where: { id: patientId, deletedAt: null },
        select: { id: true },
      }))
    )
      throw new AppError(404, 'PATIENT_NOT_FOUND', 'Paciente sin acceso en esta clínica.');
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('patient:read_clinical')
  list(@Param('patientId', ParseUUIDPipe) patientId: string) {
    return this.prisma.tenant(async (tx) => {
      await this.patient(tx, patientId, 'patient:read_clinical');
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
      return { items, smileEnabled: !!this.config.get('GEMINI_IMAGE_API_KEY') };
    });
  }

  @Post('assessments')
  @RequirePermission('clinical:write')
  assessment(@Param('patientId', ParseUUIDPipe) patientId: string, @Body() body: unknown) {
    const assessment = FacialAssessment.parse(body);
    const ctx = currentTenant();
    return this.prisma.tenant(async (tx) => {
      await this.patient(tx, patientId, 'clinical:write');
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
  upload(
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
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    return this.prisma.tenant(async (tx) => {
      await this.patient(tx, patientId, 'clinical:write');
      const row = await tx.clinicalArtifact.create({
        data: {
          clinicId: ctx.clinicId,
          patientId,
          kind: data.kind,
          title: data.title,
          details: data,
          content: new Uint8Array(file.buffer),
          byteLength: file.buffer.length,
          mediaType,
          sha256,
          createdBy: ctx.userId,
        },
        select: metadata,
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'clinical_file',
        entityId: row.id,
        patientId,
        diff: { sha256, kind: row.kind },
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
      await this.patient(tx, patientId, 'patient:read_clinical');
      const row = await tx.clinicalArtifact.findFirst({
        where: { id, patientId },
        select: { content: true, mediaType: true },
      });
      if (!row?.content || !row.mediaType)
        throw new AppError(404, 'FILE_NOT_FOUND', 'Archivo no encontrado.');
      await this.audit.record(tx, {
        action: 'DOWNLOAD',
        entity: 'clinical_file',
        entityId: id,
        patientId,
      });
      const ext =
        row.mediaType === 'application/pdf' ? 'pdf' : row.mediaType === 'image/png' ? 'png' : 'jpg';
      return new StreamableFile(Buffer.from(row.content), {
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
      await this.patient(tx, patientId, 'clinical:write');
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

  @Post(':id/smile')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @RequirePermission('clinical:write')
  async smile(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { consentId, appearance } = z
      .object({
        consentId: z.uuid(),
        authorized: z.literal(true),
        appearance: z.enum(['TONE', 'ALIGNMENT']),
      })
      .parse(body);
    const key = this.config.get<string>('GEMINI_IMAGE_API_KEY');
    if (!key)
      throw new AppError(503, 'SMILE_DISABLED', 'El proveedor de imágenes no está configurado.');
    const model = this.config.get<string>('GEMINI_IMAGE_MODEL') || 'gemini-3.1-flash-image';
    const ctx = currentTenant();
    const source = await this.prisma.tenant(async (tx) => {
      await this.patient(tx, patientId, 'clinical:write');
      const photo = await tx.clinicalArtifact.findFirst({
        where: { id, patientId, kind: 'PHOTO' },
        select: { content: true, mediaType: true, details: true },
      });
      if (
        !photo?.content ||
        !photo.mediaType ||
        (photo.details as { stage: string }).stage === 'XRAY'
      )
        throw new AppError(400, 'PHOTO_REQUIRED', 'Seleccione una fotografía de sonrisa.');
      const evidence = await tx.clinicalArtifact.findFirst({
        where: { id: consentId, patientId, kind: 'SIGNED_PDF' },
        select: { id: true },
      });
      if (!evidence)
        throw new AppError(
          400,
          'CONSENT_REQUIRED',
          'Seleccione la autorización firmada del paciente.',
        );
      await this.audit.record(tx, {
        action: 'SHARE',
        entity: 'smile.request',
        entityId: id,
        patientId,
        diff: { provider: 'Google Gemini', model, consentId, appearance },
      });
      return { bytes: Buffer.from(photo.content), mediaType: photo.mediaType };
    });
    const image = await generateSmile(key, model, source, appearance);
    return this.prisma.tenant(async (tx) => {
      await this.patient(tx, patientId, 'clinical:write');
      const row = await tx.clinicalArtifact.create({
        data: {
          clinicId: ctx.clinicId,
          patientId,
          kind: 'SIMULATION',
          title: 'Simulación ilustrativa de sonrisa',
          details: { sourceId: id, consentId, model, appearance },
          content: new Uint8Array(image.bytes),
          byteLength: image.bytes.length,
          sha256: createHash('sha256').update(image.bytes).digest('hex'),
          mediaType: image.mediaType,
          createdBy: ctx.userId,
        },
        select: metadata,
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity: 'smile.simulation',
        entityId: row.id,
        patientId,
        diff: { sourceId: id, model },
      });
      return row;
    });
  }
}
