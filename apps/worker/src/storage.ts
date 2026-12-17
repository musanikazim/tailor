import { DiskStorage } from '@tailor/database';
import { Injectable } from '@nestjs/common';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Private file storage, the same S3-compatible bucket the API uses. */
@Injectable()
export class Storage {
  private readonly disk = process.env.PRIVATE_FILE_ROOT
    ? new DiskStorage(process.env.PRIVATE_FILE_ROOT)
    : undefined;
  private readonly client = new S3Client({
    endpoint: required('STORAGE_URL'),
    region: process.env.STORAGE_REGION ?? 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: required('STORAGE_ACCESS_KEY'),
      secretAccessKey: required('STORAGE_SECRET_KEY'),
    },
  });
  private readonly bucket = required('STORAGE_BUCKET');

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.disk) return this.disk.put(key, body);
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}
