import { BadRequestException, Injectable, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';

// Photos go to Supabase Storage instead of into the database as base64 text.
// "media" is the public bucket (profile photos now; shop / product photos later), so the
// returned URL can be shown anywhere. KYC papers will use the private "kyc-docs" bucket.

const MEDIA_BUCKET = 'media';
const MAX_BYTES = 5 * 1024 * 1024;
const DATA_URL = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/;

export const UPLOAD_FOLDERS = ['avatars'] as const;
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

@Injectable()
export class UploadsService {
  async uploadImage(userId: string, folder: UploadFolder, dataUrl: string) {
    const match = DATA_URL.exec(dataUrl);
    if (!match) throw new BadRequestException('Please choose a JPG, PNG or WebP photo.');
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length === 0) throw new BadRequestException('This photo is empty — please choose another one.');
    if (bytes.length > MAX_BYTES) throw new PayloadTooLargeException('This photo is larger than 5 MB.');

    const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !key) throw new ServiceUnavailableException('Photo uploads are not set up on the server yet.');

    const ext = match[1] === 'jpg' ? 'jpeg' : match[1];
    const path = `${folder}/${userId}/${randomUUID()}.${ext === 'jpeg' ? 'jpg' : ext}`;
    let res: Response;
    try {
      res = await fetch(`${supabaseUrl}/storage/v1/object/${MEDIA_BUCKET}/${path}`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': `image/${ext}`,
          'Cache-Control': 'max-age=31536000',
          'x-upsert': 'false',
        },
        body: bytes,
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ServiceUnavailableException('Could not upload the photo. Please try again.');
    }
    if (!res.ok) throw new ServiceUnavailableException('Could not upload the photo. Please try again.');
    return { url: `${supabaseUrl}/storage/v1/object/public/${MEDIA_BUCKET}/${path}` };
  }
}
