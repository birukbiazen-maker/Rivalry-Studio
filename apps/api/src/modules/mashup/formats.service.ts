import { Injectable } from '@nestjs/common';
import { type FormatRecipe, formatRecipeSchema, isFormatKey, MAX_OWN_FORMATS, type OwnFormatDto, ownFormatId, ownFormatIn, type PlanFormat, readyFormat, type SaveFormatInput, type VideoLanguage } from '@sceneai/shared';
import { conflict, notFound } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import type { MashupFormat } from '../../generated/prisma/client';
import { ModerationService } from '../moderation/moderation.service';

const dto = (f: MashupFormat): OwnFormatDto => ({ id: f.id, name: f.name, recipe: formatRecipeSchema.parse(f.recipe) });

/** The comedy formats a creator saved for themselves. The ready-made ones are in the shared rules. */
@Injectable()
export class FormatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly moderation: ModerationService,
  ) {}

  async list(userId: string): Promise<OwnFormatDto[]> {
    return (await this.prisma.mashupFormat.findMany({ where: { ownerId: userId }, orderBy: { createdAt: 'asc' } })).map(dto);
  }

  private check(name: string, r: FormatRecipe) {
    return this.moderation.assertAllowed([name, r.first, r.second, r.opening, r.ending].filter(Boolean).join('\n'), { surface: 'post' });
  }

  async create(userId: string, { name, recipe }: SaveFormatInput): Promise<OwnFormatDto> {
    await this.check(name, recipe);
    return this.prisma.$transaction(async (tx) => {
      // Two saved at the same moment are counted one after the other.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      if ((await tx.mashupFormat.count({ where: { ownerId: userId } })) >= MAX_OWN_FORMATS) throw conflict(`You can keep up to ${MAX_OWN_FORMATS} formats of your own. Delete one first.`, 'too_many_formats');
      return dto(await tx.mashupFormat.create({ data: { ownerId: userId, name, recipe } }));
    });
  }

  private async owned(userId: string, id: string) {
    const f = await this.prisma.mashupFormat.findFirst({ where: { id, ownerId: userId } });
    if (!f) throw notFound('That format');
    return f;
  }

  async update(userId: string, id: string, { name, recipe }: SaveFormatInput): Promise<OwnFormatDto> {
    await this.owned(userId, id);
    await this.check(name, recipe);
    return dto(await this.prisma.mashupFormat.update({ where: { id }, data: { name, recipe } }));
  }

  async remove(userId: string, id: string) {
    await this.owned(userId, id);
    await this.prisma.mashupFormat.delete({ where: { id } });
    return { ok: true };
  }

  /** The format a mashup's choices name, for the planner. Null: none, or one that was deleted since. */
  async chosen(ownerId: string, key: string | null, language: VideoLanguage): Promise<PlanFormat | null> {
    if (isFormatKey(key)) return readyFormat(key, language);
    const id = ownFormatId(key);
    const own = id ? await this.prisma.mashupFormat.findFirst({ where: { id, ownerId } }) : null;
    return own ? ownFormatIn(formatRecipeSchema.parse(own.recipe), language) : null;
  }

  async assertExists(ownerId: string, key: string | null) {
    if (key !== null && !(await this.chosen(ownerId, key, 'en'))) throw notFound('That format');
  }

  /** The account is deleted. */
  forget(tx: Tx, ownerId: string) {
    return tx.mashupFormat.deleteMany({ where: { ownerId } });
  }
}
