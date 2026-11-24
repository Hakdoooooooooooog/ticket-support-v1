import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  PutBucketCorsCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { resolveCorsOrigins } from '../common/utils/env.util.js';
import {
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
  reportDependencyRecovery,
} from '../common/utils/error.util.js';
import { STORAGE_DEFAULTS } from '../constants/system.constants.js';

@Injectable()
export class StorageService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorageService.name);
  private s3Client: S3Client | null = null;
  private bucketName: string;
  private isConfigured = false;
  private inFlightInitPromise: Promise<void> | null = null;

  constructor(private readonly config: ConfigService) {
    const bucket = (
      this.config.get<string>('S3_BUCKET_NAME') ||
      process.env.S3_BUCKET_NAME ||
      ''
    ).trim();
    this.bucketName = bucket;
  }

  async onModuleInit() {
    await this.initS3Client();
  }

  onModuleDestroy() {
    if (this.s3Client) {
      this.s3Client.destroy();
      this.s3Client = null;
    }
    this.isConfigured = false;
  }

  private async initS3Client(): Promise<void> {
    if (this.inFlightInitPromise) {
      return this.inFlightInitPromise;
    }
    this.inFlightInitPromise = this.doInitS3Client();
    try {
      await this.inFlightInitPromise;
    } finally {
      this.inFlightInitPromise = null;
    }
  }

  private getResolvedConfig() {
    const endpoint = (
      this.config.get<string>('S3_ENDPOINT') ||
      process.env.S3_ENDPOINT ||
      ''
    ).trim();
    const region = (
      this.config.get<string>('S3_REGION') ||
      process.env.S3_REGION ||
      ''
    ).trim();
    const accessKeyId = (
      this.config.get<string>('S3_ACCESS_KEY') ||
      this.config.get<string>('S3_ACCESS_KEY_ID') ||
      process.env.S3_ACCESS_KEY ||
      process.env.S3_ACCESS_KEY_ID ||
      ''
    ).trim();
    const secretAccessKey = (
      this.config.get<string>('S3_SECRET_KEY') ||
      this.config.get<string>('S3_SECRET_ACCESS_KEY') ||
      process.env.S3_SECRET_KEY ||
      process.env.S3_SECRET_ACCESS_KEY ||
      ''
    ).trim();
    const bucketName = (
      this.config.get<string>('S3_BUCKET_NAME') ||
      process.env.S3_BUCKET_NAME ||
      this.bucketName ||
      ''
    ).trim();
    return { endpoint, region, accessKeyId, secretAccessKey, bucketName };
  }

  isEnabled(): boolean {
    const { endpoint, region, accessKeyId, secretAccessKey, bucketName } =
      this.getResolvedConfig();
    return Boolean(endpoint && region && accessKeyId && secretAccessKey && bucketName);
  }

  private async ensureClientReady(): Promise<S3Client> {
    if (!this.isEnabled()) {
      throw new ServiceUnavailableException('Attachment uploads are currently disabled.');
    }
    if (!this.isConfigured || !this.s3Client) {
      await this.initS3Client();
    }
    if (!this.isConfigured || !this.s3Client) {
      throw new ServiceUnavailableException('Attachment storage is currently unavailable.');
    }
    return this.s3Client;
  }

  private async doInitS3Client(): Promise<void> {
    const { endpoint, region, accessKeyId, secretAccessKey, bucketName } =
      this.getResolvedConfig();

    if (!endpoint || !region || !accessKeyId || !secretAccessKey || !bucketName) {
      this.s3Client?.destroy();
      this.s3Client = null;
      this.isConfigured = false;
      this.logger.warn(
        'S3 variables are not supplied — attachment uploads are disabled.',
      );
      return;
    }

    this.bucketName = bucketName;
    const forcePathStyle =
      (this.config.get<string>('S3_FORCE_PATH_STYLE') || process.env.S3_FORCE_PATH_STYLE) !== 'false';

    const candidateClient = new S3Client({
      region,
      endpoint: endpoint || undefined,
      forcePathStyle,
      maxAttempts: 2,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });

    try {
      this.s3Client = candidateClient;
      await this.ensureBucket();
      await this.configureCors();
      this.isConfigured = true;
      reportDependencyRecovery('storage', this.logger, 'Object storage connection restored.');
      this.logger.log(
        `S3 Storage configured successfully: bucket="${this.bucketName}" region="${region}" endpoint="${endpoint}"`,
      );
    } catch (err) {
      if (isTransientConnectionError(err)) {
        reportDependencyOutage(
          'storage',
          this.logger,
          'Object storage unavailable during initialization; will retry on demand.',
        );
      } else {
        this.logger.warn(
          `S3 storage initialization error (${formatNetworkError(err)}); will retry on demand.`,
        );
      }
      candidateClient.destroy();
      this.s3Client = null;
      this.isConfigured = false;
    }
  }

  private async ensureBucket(): Promise<void> {
    if (!this.s3Client) return;
    try {
      await this.s3Client.send(
        new HeadBucketCommand({ Bucket: this.bucketName }),
        { abortSignal: AbortSignal.timeout(STORAGE_DEFAULTS.REQUEST_TIMEOUT_MS) },
      );
    } catch (err: any) {
      if (err?.name === 'NotFound' || err?.$metadata?.httpStatusCode === 404) {
        this.logger.log(`Bucket "${this.bucketName}" not found. Creating it...`);
        await this.s3Client.send(
          new CreateBucketCommand({ Bucket: this.bucketName }),
          { abortSignal: AbortSignal.timeout(STORAGE_DEFAULTS.REQUEST_TIMEOUT_MS) },
        );
        this.logger.log(`Bucket "${this.bucketName}" created.`);
      } else {
        throw err;
      }
    }
  }

  private async configureCors(): Promise<void> {
    if (!this.s3Client) return;
    const allowedOrigins = resolveCorsOrigins();
    try {
      await this.s3Client.send(
        new PutBucketCorsCommand({
          Bucket: this.bucketName,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedHeaders: ['*'],
                AllowedMethods: ['GET', 'PUT', 'HEAD'],
                AllowedOrigins: allowedOrigins,
                ExposeHeaders: ['ETag'],
                MaxAgeSeconds: STORAGE_DEFAULTS.CORS_MAX_AGE_SECONDS,
              },
            ],
          },
        }),
        { abortSignal: AbortSignal.timeout(STORAGE_DEFAULTS.REQUEST_TIMEOUT_MS) },
      );
      this.logger.log(`CORS configured for bucket "${this.bucketName}".`);
    } catch (err) {
      this.logger.warn(
        `Could not set CORS on bucket "${this.bucketName}": ${formatNetworkError(err)}`,
      );
    }
  }

  getBucketName(): string {
    return this.bucketName;
  }

  isReady(): boolean {
    return this.isConfigured && this.s3Client !== null;
  }

  async generatePresignedUploadUrl(
    fileName: string,
    mimeType = 'application/octet-stream',
    prefix = STORAGE_DEFAULTS.KEY_PREFIX,
    expiresIn = STORAGE_DEFAULTS.PRESIGN_EXPIRES_SECONDS,
  ): Promise<{ uploadUrl: string; storageKey: string; bucket: string; expiresIn: number }> {
    const client = await this.ensureClientReady();

    const sanitizedName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageKey = `${prefix}/${Date.now()}-${randomUUID()}-${sanitizedName}`;

    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: storageKey,
      ContentType: mimeType,
    });

    const uploadUrl = await getSignedUrl(client, command, { expiresIn });

    return {
      uploadUrl,
      storageKey,
      bucket: this.bucketName,
      expiresIn,
    };
  }

  async generatePresignedDownloadUrl(
    storageKey: string,
    expiresIn = STORAGE_DEFAULTS.PRESIGN_EXPIRES_SECONDS,
  ): Promise<{ downloadUrl: string; expiresIn: number }> {
    const client = await this.ensureClientReady();

    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: storageKey,
    });

    const downloadUrl = await getSignedUrl(client, command, { expiresIn });

    return {
      downloadUrl,
      expiresIn,
    };
  }

  async uploadBuffer(
    storageKey: string,
    buffer: Buffer,
    mimeType = 'application/octet-stream',
  ): Promise<{ storageKey: string; bucket: string }> {
    const client = await this.ensureClientReady();

    await client.send(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: storageKey,
        Body: buffer,
        ContentType: mimeType,
      }),
      { abortSignal: AbortSignal.timeout(STORAGE_DEFAULTS.REQUEST_TIMEOUT_MS) },
    );

    return {
      storageKey,
      bucket: this.bucketName,
    };
  }

  async getObjectStream(
    storageKey: string,
  ): Promise<{ stream: Readable; contentType: string; contentLength?: number }> {
    const client = await this.ensureClientReady();

    const response = await client.send(
      new GetObjectCommand({
        Bucket: this.bucketName,
        Key: storageKey,
      }),
      { abortSignal: AbortSignal.timeout(STORAGE_DEFAULTS.REQUEST_TIMEOUT_MS) },
    );

    return {
      stream: response.Body as Readable,
      contentType: response.ContentType || 'application/octet-stream',
      contentLength: response.ContentLength,
    };
  }
}
