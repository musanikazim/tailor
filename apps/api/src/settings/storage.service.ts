import { DiskStorage } from '@tailor/database';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import { APP_CONFIG, type AppConfig } from '../config.js';

/**
 * Private file storage on any S3-compatible service (TSD "Files"). The bucket
 * is never public: files are read through the API with short-lived links.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly disk = process.env.PRIVATE_FILE_ROOT
    ? new DiskStorage(process.env.PRIVATE_FILE_ROOT)
    : undefined;
  private readonly logger = new Logger('Storage');
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.bucket = config.storage.bucket;
    this.client = new S3Client({
      endpoint: config.storage.url,
      region: config.storage.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.storage.accessKey,
        secretAccessKey: config.storage.secretKey,
      },
    });
  }

  /** Creates the bucket on first start. Does not stop the API if storage is down. */
  async onModuleInit(): Promise<void> {
    if (this.disk) return;
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.logger.log(`Created bucket ${this.bucket}`);
      } catch (error) {
        this.logger.warn(`File storage is not reachable: ${(error as Error).message}`);
      }
    }
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.disk) return this.disk.put(key, body);
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  /** True when a file is stored under this key. */
  async exists(key: string): Promise<boolean> {
    if (this.disk) return this.disk.exists(key);
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch {
      return false;
    }
  }

  /** Reads a whole file. For small files such as receipts and logos. */
  async read(key: string): Promise<Buffer> {
    if (this.disk) return this.disk.read(key);
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await result.Body!.transformToByteArray());
  }

  async get(key: string): Promise<Readable> {
    if (this.disk) return this.disk.get(key);
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return result.Body as Readable;
  }
}
