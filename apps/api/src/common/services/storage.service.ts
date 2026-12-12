import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { loadApiEnv } from "../../config/env.js";

@Injectable()
export class StorageService {
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor() {
    const env = loadApiEnv();
    this.bucket = env.S3_BUCKET;
    this.s3 = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }

  buildTenantS3Key(organizationId: string, originalName: string): string {
    const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    return `tenants/${organizationId}/${crypto.randomUUID()}-${safeName}`;
  }

  async createPresignedPutUrl(
    s3Key: string,
    mimeType: string,
    sizeBytes: number,
    expiresInSeconds = 300
  ): Promise<string> {
    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: s3Key,
      ContentType: mimeType,
      ContentLength: sizeBytes,
    });
    return getSignedUrl(this.s3, cmd, { expiresIn: expiresInSeconds });
  }

  async createPresignedGetUrl(
    s3Key: string,
    expiresInSeconds = 300
  ): Promise<string> {
    const cmd = new GetObjectCommand({
      Bucket: this.bucket,
      Key: s3Key,
    });
    return getSignedUrl(this.s3, cmd, { expiresIn: expiresInSeconds });
  }
}
