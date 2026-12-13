import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { v4 as uuidv4 } from 'uuid';

export interface SignedUrlResult {
  key: string;
  url: string;
  expiresInSeconds: number;
  adapterStatus: 'CONFIGURED' | 'AWAITING_CREDENTIALS';
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client | null;
  private readonly bucket: string;
  private readonly ttlSeconds: number;

  constructor(private readonly config: ConfigService) {
    const accessKeyId = this.config.get<string>('S3_ACCESS_KEY_ID');
    const secretAccessKey = this.config.get<string>('S3_SECRET_ACCESS_KEY');
    this.bucket = this.config.get<string>('S3_BUCKET', 'eduops-documents-private');
    this.ttlSeconds = Number(this.config.get<string>('S3_PRESIGNED_URL_TTL_SECONDS', '300'));

    if (accessKeyId && secretAccessKey) {
      const endpoint = this.config.get<string>('S3_ENDPOINT');
      this.client = new S3Client({
        region: this.config.get<string>('S3_REGION', 'ap-south-1'),
        ...(endpoint ? { endpoint } : {}),
        forcePathStyle: this.config.get<string>('S3_FORCE_PATH_STYLE') === 'true',
        credentials: { accessKeyId, secretAccessKey },
      });
    } else {
      this.client = null;
      this.logger.warn('S3 credentials missing; StorageService running in AWAITING_CREDENTIALS mode');
    }
  }

  getHealthStatus(): 'CONFIGURED' | 'AWAITING_CREDENTIALS' {
    return this.client ? 'CONFIGURED' : 'AWAITING_CREDENTIALS';
  }

  buildTenantKey(institutionId: string, folder: string, filename: string): string {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    return `institutions/${institutionId}/${folder}/${uuidv4()}-${safeName}`;
  }

  async getUploadSignedUrl(
    institutionId: string,
    folder: string,
    filename: string,
    mimeType: string,
  ): Promise<SignedUrlResult> {
    const key = this.buildTenantKey(institutionId, folder, filename);
    if (!this.client) {
      return {
        key,
        url: `https://storage-placeholder.local/${this.bucket}/${key}`,
        expiresInSeconds: this.ttlSeconds,
        adapterStatus: 'AWAITING_CREDENTIALS',
      };
    }

    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: mimeType,
    });
    const url = await getSignedUrl(this.client, cmd, { expiresIn: this.ttlSeconds });
    return { key, url, expiresInSeconds: this.ttlSeconds, adapterStatus: 'CONFIGURED' };
  }

  async getDownloadSignedUrl(s3Key: string, institutionId: string): Promise<SignedUrlResult> {
    if (!s3Key.startsWith(`institutions/${institutionId}/`)) {
      throw new Error('Cross-tenant S3 object access denied');
    }
    if (!this.client) {
      return {
        key: s3Key,
        url: `https://storage-placeholder.local/${this.bucket}/${s3Key}`,
        expiresInSeconds: this.ttlSeconds,
        adapterStatus: 'AWAITING_CREDENTIALS',
      };
    }

    const cmd = new GetObjectCommand({ Bucket: this.bucket, Key: s3Key });
    const url = await getSignedUrl(this.client, cmd, { expiresIn: this.ttlSeconds });
    return { key: s3Key, url, expiresInSeconds: this.ttlSeconds, adapterStatus: 'CONFIGURED' };
  }
}

@Global()
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
