import { createHash } from 'node:crypto';
import { createConnection } from 'node:net';
import { Global, Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { MAX_CLINICAL_FILE } from '@dental/shared';
import type { Prisma } from '../../generated/prisma/client';
import type { Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { mediaTypeOf } from '../practice/smile-image';

export type PreparedFile = {
  bytes: Buffer;
  mediaType: string;
  sha256: string;
  scanStatus: 'CLEAN' | 'UNSCANNED';
};
type FileRecord = {
  clinicId: string;
  patientId: string;
  kind: 'PHOTO' | 'SIGNED_PDF' | 'SIMULATION';
  title: string;
  details: Prisma.InputJsonValue;
  createdBy: string;
};
export const fileMetadata = {
  id: true,
  kind: true,
  title: true,
  details: true,
  version: true,
  sha256: true,
  createdAt: true,
  byteLength: true,
  mediaType: true,
  scanStatus: true,
} as const;
export abstract class StoragePort {
  abstract prepare(bytes: Buffer, mime: string): Promise<PreparedFile>;
  abstract write(tx: Tx, record: FileRecord, file: PreparedFile): Promise<{ id: string }>;
  abstract read(
    tx: Tx,
    patientId: string,
    id: string,
  ): Promise<{ bytes: Buffer; mediaType: string }>;
}
async function scan(host: string, port: number, bytes: Buffer) {
  const answer = await new Promise<string>((resolve, reject) => {
    const socket = createConnection({ host, port });
    let received = '';
    const timeout = setTimeout(() => socket.destroy(new Error('timeout')), 6000);
    socket.once('connect', () => {
      socket.write(Buffer.from('zINSTREAM\0'));
      for (let offset = 0; offset < bytes.length; offset += 65536) {
        const chunk = bytes.subarray(offset, offset + 65536),
          header = Buffer.alloc(4);
        header.writeUInt32BE(chunk.length);
        socket.write(header);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
    socket.on('data', (chunk) => {
      received += chunk.toString('utf8');
      if (received.length > 2048) {
        socket.destroy(new Error('protocol'));
        return;
      }
      if (received.includes('\0')) {
        resolve(received.split('\0')[0]!);
        socket.destroy();
      }
    });
    socket.once('close', () => {
      clearTimeout(timeout);
      reject(new Error('closed'));
    });
    socket.once('error', reject);
  }).catch(() => {
    throw new AppError(
      503,
      'SCAN_UNAVAILABLE',
      'El análisis del archivo no está disponible. Inténtelo después.',
    );
  });
  if (answer.endsWith(' FOUND'))
    throw new AppError(400, 'FILE_REJECTED', 'El antivirus rechazó el archivo.');
  if (answer !== 'stream: OK')
    throw new AppError(503, 'SCAN_UNAVAILABLE', 'No fue posible verificar el archivo.');
}
function invalid() {
  return new AppError(400, 'FILE_TYPE', 'Seleccione un PDF, JPEG o PNG válido de hasta 8 MB.');
}
@Injectable()
export class LocalStorageAdapter extends StoragePort {
  constructor(private readonly config: ConfigService) {
    super();
  }
  async prepare(input: Buffer, mime: string): Promise<PreparedFile> {
    if (input.length > MAX_CLINICAL_FILE || !mime || mime !== mediaTypeOf(input)) throw invalid();
    const host = this.config.get<string>('CLAMAV_HOST');
    if (host) await scan(host, this.config.getOrThrow<number>('CLAMAV_PORT'), input);
    let bytes = input;
    if (mime.startsWith('image/')) {
      try {
        const image = sharp(input, { limitInputPixels: 32_000_000, failOn: 'error' }).rotate();
        bytes = await (mime === 'image/png' ? image.png() : image.jpeg({ quality: 92 })).toBuffer();
      } catch {
        throw invalid();
      }
    }
    if (bytes.length > MAX_CLINICAL_FILE) throw invalid();
    return {
      bytes,
      mediaType: mime,
      scanStatus: host ? 'CLEAN' : 'UNSCANNED',
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }
  async write(tx: Tx, record: FileRecord, file: PreparedFile) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'files:' + record.patientId},0))`;
    const usage = await tx.clinicalArtifact.aggregate({
      where: { patientId: record.patientId },
      _sum: { byteLength: true },
    });
    if (
      (usage._sum.byteLength ?? 0) + file.bytes.length >
      this.config.getOrThrow<number>('PATIENT_FILE_QUOTA_BYTES')
    )
      throw new AppError(413, 'PATIENT_QUOTA', 'Se alcanzó la cuota de archivos del paciente.');
    return tx.clinicalArtifact.create({
      data: {
        ...record,
        content: new Uint8Array(file.bytes),
        byteLength: file.bytes.length,
        mediaType: file.mediaType,
        sha256: file.sha256,
        scanStatus: file.scanStatus,
      },
      select: fileMetadata,
    });
  }
  async read(tx: Tx, patientId: string, id: string) {
    const row = await tx.clinicalArtifact.findFirst({
      where: { id, patientId },
      select: { content: true, mediaType: true },
    });
    if (!row?.content || !row.mediaType)
      throw new AppError(404, 'FILE_NOT_FOUND', 'Archivo no encontrado.');
    return { bytes: Buffer.from(row.content), mediaType: row.mediaType };
  }
}
@Global()
@Module({
  providers: [{ provide: StoragePort, useClass: LocalStorageAdapter }],
  exports: [StoragePort],
})
export class LocalStorageModule {}
