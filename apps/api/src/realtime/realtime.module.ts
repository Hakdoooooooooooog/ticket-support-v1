import { Module, Global } from '@nestjs/common';
import { RealtimeService } from './realtime.service.js';
import { RealtimeGateway } from './realtime.gateway.js';
import { PrismaModule } from '../database/prisma.module.js';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [RealtimeService, RealtimeGateway],
  exports: [RealtimeService, RealtimeGateway],
})
export class RealtimeModule {}
