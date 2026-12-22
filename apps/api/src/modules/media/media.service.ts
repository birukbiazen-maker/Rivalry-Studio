import { Injectable } from '@nestjs/common';
import type { MediaRef } from '@rivalry/shared';
import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import type { AssetKind, AssetSource, MediaAsset } from '../../generated/prisma/client';
import { createStorage, type StorageDriver } from './storage';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'video/mp4': 'mp4' };
export const URL_TTL_SEC = 6 * 3600;

export interface PutInput {
  ownerId: string | null;
  kind: AssetKind;
  source: AssetSource;
  body: Buffer;
  mime: string;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  provider?: string | null;
  prompt?: string | null;
  isPublic?: boolean;
}

@Injectable()
export class MediaService {
  readonly storage: StorageDriver = createStorage();

  constructor(private readonly prisma: PrismaService) {}

  async put(input: PutInput, tx?: Tx): Promise<MediaAsset> {
    const ext = EXT[input.mime];
    if (!ext) throw badRequest(`Unsupported media type ${input.mime}`);
    const id = randomUUID();
    const key = `${input.kind.toLowerCase()}/${new Date().toISOString().slice(0, 7)}/${input.ownerId ?? 'system'}/${id}.${ext}`;
    await this.storage.put(key, input.body, input.mime);
    return (tx ?? this.prisma).mediaAsset.create({
      data: {
        ownerId: input.ownerId,
        kind: input.kind,
        source: input.source,
        storageKey: key,
        mime: input.mime,
        bytes: input.body.length,
        width: input.width ?? null,
        height: input.height ?? null,
        durationMs: input.durationMs ?? null,
        checksum: createHash('sha256').update(input.body).digest('hex'),
        provider: input.provider ?? null,
        prompt: input.prompt?.slice(0, 1000) ?? null,
        isPublic: input.isPublic ?? false,
      },
    });
  }

  async ref(asset: MediaAsset | null | undefined): Promise<MediaRef | null> {
    if (!asset || asset.deletedAt) return null;
    return {
      id: asset.id,
      kind: asset.kind,
      url: await this.storage.signedUrl(asset.storageKey, asset.id, URL_TTL_SEC),
      width: asset.width,
      height: asset.height,
      durationMs: asset.durationMs,
      mime: asset.mime,
    };
  }

  read(asset: MediaAsset) {
    return this.storage.get(asset.storageKey);
  }

  async downloadTo(asset: MediaAsset, file: string) {
    await writeFile(file, await this.read(asset));
  }

  /** Loads an asset the user may use as an input (theirs, or public/system). */
  async usable(assetId: string, userId: string): Promise<MediaAsset> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: assetId } });
    if (!asset || asset.deletedAt) throw notFound('Media');
    if (asset.ownerId && asset.ownerId !== userId && !asset.isPublic) throw forbidden();
    return asset;
  }

  async dataUri(asset: MediaAsset): Promise<string> {
    return `data:${asset.mime};base64,${(await this.read(asset)).toString('base64')}`;
  }

  async softDelete(assetId: string) {
    const asset = await this.prisma.mediaAsset.update({ where: { id: assetId }, data: { deletedAt: new Date() } });
    await this.storage.delete(asset.storageKey).catch(() => undefined);
  }

  /**
   * Validates an uploaded image by decoding it (not trusting the declared
   * type), strips metadata (EXIF/GPS) and re-encodes it.
   */
  async ingestImageUpload(ownerId: string, buffer: Buffer, opts: { maxEdge: number; square?: boolean }) {
    let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
    try {
      meta = await sharp(buffer, { limitInputPixels: 40_000_000 }).metadata();
    } catch {
      throw badRequest('That file is not a valid image.');
    }
    if (!meta.format || !['jpeg', 'png', 'webp', 'gif', 'heif', 'avif'].includes(meta.format)) {
      throw badRequest('Upload a JPG, PNG or WebP image.');
    }
    let pipeline = sharp(buffer, { limitInputPixels: 40_000_000 }).rotate();
    pipeline = opts.square
      ? pipeline.resize(opts.maxEdge, opts.maxEdge, { fit: 'cover' })
      : pipeline.resize(opts.maxEdge, opts.maxEdge, { fit: 'inside', withoutEnlargement: true });
    const { data, info } = await pipeline.webp({ quality: 86 }).toBuffer({ resolveWithObject: true });
    return this.put({ ownerId, kind: 'IMAGE', source: 'UPLOAD', body: data, mime: 'image/webp', width: info.width, height: info.height });
  }
}
