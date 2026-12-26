import { Injectable } from '@nestjs/common';
import type { MediaRef, VoiceSpeech } from '@sceneai/shared';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { ownerNow } from '../../common/owner';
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
  /** A voice-over's sound over time, for the characters' mouths. */
  speech?: VoiceSpeech;
}

/** A picture whose start is fine and whose rest isn't (cut off, or broken on purpose) fails only when it is decoded. */
const unreadable = () => {
  throw badRequest('That file is not a valid image.');
};

@Injectable()
export class MediaService {
  readonly storage: StorageDriver = createStorage();

  constructor(private readonly prisma: PrismaService) {}

  async put(input: PutInput, tx?: Tx): Promise<MediaAsset> {
    return this.store(input, (key) => this.storage.put(key, input.body, input.mime), input.body.length, createHash('sha256').update(input.body).digest('hex'), tx);
  }

  /** Stores a file from this machine's disk without reading it into memory (whole videos). */
  async putFile(input: Omit<PutInput, 'body'> & { file: string }): Promise<MediaAsset> {
    const hash = createHash('sha256');
    await pipeline(createReadStream(input.file), hash);
    return this.store(input, (key) => this.storage.putFile(key, input.file, input.mime), (await stat(input.file)).size, hash.digest('hex'));
  }

  /** The same file once more, as its owner's own: deleting one leaves the other. */
  async copy(asset: MediaAsset): Promise<MediaAsset> {
    const { kind, source, mime, width, height, durationMs, provider, prompt } = asset;
    return this.store({ ownerId: asset.ownerId, kind, source, mime, width, height, durationMs, provider, prompt }, (key) => this.storage.copy(asset.storageKey, key), asset.bytes, asset.checksum);
  }

  private async store(input: Omit<PutInput, 'body'>, write: (key: string) => Promise<void>, bytes: number, checksum: string | null, tx?: Tx): Promise<MediaAsset> {
    const ext = EXT[input.mime];
    if (!ext) throw badRequest(`Unsupported media type ${input.mime}`);
    const ownerId = input.ownerId ? (await ownerNow(tx ?? this.prisma, input.ownerId)).id : null;
    const id = randomUUID();
    const key = `${input.kind.toLowerCase()}/${new Date().toISOString().slice(0, 7)}/${ownerId ?? 'system'}/${id}.${ext}`;
    await write(key);
    return (tx ?? this.prisma).mediaAsset.create({
      data: {
        ownerId,
        kind: input.kind,
        source: input.source,
        storageKey: key,
        mime: input.mime,
        bytes,
        width: input.width ?? null,
        height: input.height ?? null,
        durationMs: input.durationMs ?? null,
        checksum,
        provider: input.provider ?? null,
        prompt: input.prompt?.slice(0, 1000) ?? null,
        isPublic: input.isPublic ?? false,
        ...(input.speech ? { speech: input.speech } : {}),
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
    await this.storage.getToFile(asset.storageKey, file);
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
    const { data, info } = await pipeline.webp({ quality: 86 }).toBuffer({ resolveWithObject: true }).catch(unreadable);
    return this.put({ ownerId, kind: 'IMAGE', source: 'UPLOAD', body: data, mime: 'image/webp', width: info.width, height: info.height });
  }

  /**
   * A fan's banner, for drawing inside animated scenes: decoded (not trusting the declared
   * type), stripped of metadata, at most 1024 px, and re-encoded as JPEG, or PNG when it has
   * transparency (the frame rasteriser, resvg, cannot draw WebP).
   */
  async ingestBannerUpload(ownerId: string, buffer: Buffer) {
    let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
    try {
      meta = await sharp(buffer, { limitInputPixels: 40_000_000 }).metadata();
    } catch {
      throw badRequest('That file is not a valid image.');
    }
    if (!meta.format || !['jpeg', 'png', 'webp', 'gif', 'heif', 'avif'].includes(meta.format)) throw badRequest('Upload a JPG, PNG or WebP image.');
    const pipeline = sharp(buffer, { limitInputPixels: 40_000_000 }).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true });
    const png = !!meta.hasAlpha;
    const { data, info } = await (png ? pipeline.png({ compressionLevel: 9 }) : pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: 84 })).toBuffer({ resolveWithObject: true }).catch(unreadable);
    return this.put({ ownerId, kind: 'IMAGE', source: 'UPLOAD', body: data, mime: png ? 'image/png' : 'image/jpeg', width: info.width, height: info.height, provider: 'banner' });
  }

  /** A banner for the frame rasteriser: embedded, with its shape; null if there is none (or it can't be drawn). */
  async bannerForFrames(assetId: string | null | undefined): Promise<{ href: string; aspect: number | null } | null> {
    if (!assetId) return null;
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: assetId } });
    if (!asset || asset.deletedAt || !['image/png', 'image/jpeg'].includes(asset.mime)) return null;
    return { href: await this.dataUri(asset), aspect: asset.width && asset.height ? asset.width / asset.height : null };
  }
}
