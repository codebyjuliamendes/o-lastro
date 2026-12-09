import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NOTIFICATIONS_PORT } from './notifications.port';
import { NotificationsService } from './notifications.service';

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, { provide: NOTIFICATIONS_PORT, useExisting: NotificationsService }],
  exports: [NOTIFICATIONS_PORT],
})
export class NotificationsModule {}
