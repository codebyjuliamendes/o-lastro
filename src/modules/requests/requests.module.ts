import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module';
import { RequestsController } from './requests.controller';
import { RequestsService } from './requests.service';

@Module({ imports: [MessagingModule], controllers: [RequestsController], providers: [RequestsService] })
export class RequestsModule {}
