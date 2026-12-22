import { Module } from '@nestjs/common';
import { CoreModule } from './core.module';
import { AssetGenerator, MediaProcessor } from './modules/render/media.processor';
import { RenderProcessor } from './modules/render/render.processor';
import { MaintenanceProcessor } from './modules/render/maintenance.processor';
import { EmailOutboxService } from './modules/notifications/email-outbox.service';

@Module({ imports: [CoreModule], providers: [AssetGenerator, MediaProcessor, RenderProcessor, MaintenanceProcessor, EmailOutboxService], exports: [MediaProcessor, RenderProcessor, MaintenanceProcessor] })
export class WorkerModule {}
