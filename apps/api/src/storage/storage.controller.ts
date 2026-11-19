import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  UseGuards,
  BadRequestException,
  ServiceUnavailableException,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { StorageService } from './storage.service.js';
import { PresignUploadDto, PresignUploadResponseDto, UploadFallbackDto } from './dto/presign-upload.dto.js';
import {
  sealAttachmentBuffer,
  unsealAttachmentBuffer,
  tryDecryptLegacyJsonAttachment,
} from '../tickets/attachment-crypto.util.js';
import { randomUUID } from 'node:crypto';

@ApiTags('Storage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('tickets/attachments')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Post('presign-upload')
  @ApiOperation({ summary: 'Generate a presigned S3/MinIO direct upload URL for encrypted attachments' })
  async presignUpload(@Body() dto: PresignUploadDto): Promise<PresignUploadResponseDto> {
    if (!this.storageService.isEnabled()) {
      throw new ServiceUnavailableException(
        'Attachment uploads are currently disabled.',
      );
    }
    return this.storageService.generatePresignedUploadUrl(dto.fileName, dto.mimeType);
  }

  @Post('upload')
  @ApiOperation({ summary: 'Fallback streaming API upload when direct browser-to-S3 upload is blocked' })
  async uploadFallback(
    @Body() payload: UploadFallbackDto,
  ) {
    if (!this.storageService.isEnabled()) {
      throw new ServiceUnavailableException(
        'Attachment uploads are currently disabled.',
      );
    }
    if (!payload?.data || !payload?.fileName) {
      throw new BadRequestException('Missing fileName or data payload');
    }

    const mimeType = payload.mimeType || 'application/octet-stream';
    const buffer = Buffer.from(payload.data, 'base64');
    const sanitizedName = payload.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageKey = `attachments/${Date.now()}-${randomUUID()}-${sanitizedName}`;

    await this.storageService.uploadBuffer(storageKey, buffer, mimeType);

    return {
      storageKey,
      bucket: this.storageService.getBucketName(),
      fileSize: buffer.byteLength,
    };
  }

  @Post('upload-sealed')
  @ApiOperation({ summary: 'Upload and server-seal attachment bytes using per-object HKDF AES-256-GCM encryption' })
  async uploadSealed(@Body() payload: UploadFallbackDto) {
    if (!this.storageService.isEnabled()) {
      throw new ServiceUnavailableException(
        'Attachment uploads are currently disabled.',
      );
    }
    if (!payload?.data || !payload?.fileName) {
      throw new BadRequestException('Missing fileName or data payload');
    }

    const mimeType = payload.mimeType || 'application/octet-stream';
    const rawBuffer = Buffer.from(payload.data, 'base64');
    const sanitizedName = payload.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageKey = `attachments/${Date.now()}-${randomUUID()}-${sanitizedName}`;
    const sealedBuffer = sealAttachmentBuffer(rawBuffer, storageKey);

    await this.storageService.uploadBuffer(storageKey, sealedBuffer, 'application/octet-stream');

    return {
      storageKey,
      bucket: this.storageService.getBucketName(),
      fileSize: rawBuffer.byteLength,
      mimeType,
      encryption: 'HKDF_AES_256_GCM_V2',
    };
  }

  @Get('unseal')
  @ApiOperation({ summary: 'Decrypt and stream a server-sealed attachment over TLS' })
  async unsealAttachment(@Query('key') key: string, @Res() res: Response) {
    if (!key || !key.startsWith('attachments/') || key.includes('..')) {
      throw new BadRequestException('Valid storage key is required');
    }

    try {
      const { stream } = await this.storageService.getObjectStream(key);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks);
      let unsealed = unsealAttachmentBuffer(raw, key);
      if (unsealed === raw) {
        const legacyDecrypted = tryDecryptLegacyJsonAttachment(raw);
        if (legacyDecrypted) {
          unsealed = legacyDecrypted;
        }
      }
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', unsealed.byteLength.toString());
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(unsealed);
    } catch {
      throw new BadRequestException('Failed to retrieve or unseal file from storage');
    }
  }

  @Get('presign-download')
  @ApiOperation({ summary: 'Generate a presigned S3/MinIO direct download URL for a storage key' })
  async presignDownload(@Query('key') key: string) {
    if (!key) {
      throw new BadRequestException('Storage key is required');
    }
    return this.storageService.generatePresignedDownloadUrl(key);
  }

  @Get('stream')
  @ApiOperation({ summary: 'Stream an encrypted attachment from S3 through the API proxy' })
  async streamAttachment(@Query('key') key: string, @Res() res: Response) {
    if (!key) {
      throw new BadRequestException('Storage key is required');
    }

    try {
      const { stream, contentType, contentLength } = await this.storageService.getObjectStream(key);
      res.setHeader('Content-Type', contentType);
      if (contentLength) {
        res.setHeader('Content-Length', contentLength.toString());
      }
      res.setHeader('Cache-Control', 'private, max-age=3600');

      const cleanupStream = () => {
        if (!stream.destroyed) {
          stream.destroy();
        }
      };

      res.on('close', cleanupStream);
      stream.on('error', () => {
        cleanupStream();
        if (!res.headersSent) {
          res.status(502).json({ message: 'Failed to stream file from storage' });
        } else if (!res.writableEnded) {
          res.end();
        }
      });

      stream.pipe(res);
    } catch {
      throw new BadRequestException('Failed to retrieve file from storage');
    }
  }
}
