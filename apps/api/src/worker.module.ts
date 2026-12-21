import { Module } from '@nestjs/common';
import { CoreModule } from './core.module';
import { AssetGenerator, MediaProcessor } from './modules/render/media.processor';
import { RenderProcessor } from './modules/render/render.processor';
import { MaintenanceProcessor } from './modules/render/maintenance.processor';

@Module({ imports: [CoreModule], providers: [AssetGenerator, MediaProcessor, RenderProcessor, MaintenanceProcessor], exports: [MediaProcessor, RenderProcessor, MaintenanceProcessor] })
export class WorkerModule {}
