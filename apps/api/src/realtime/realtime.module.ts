import { Module, Global } from '@nestjs/common';
import { RealtimeService } from './realtime.service.js';
import { RealtimeGateway } from './realtime.gateway.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../database/prisma.module.js';

@Global()
@Module({
  imports: [AuthModule, PrismaModule],
  providers: [RealtimeService, RealtimeGateway],
  exports: [RealtimeService, RealtimeGateway],
})
export class RealtimeModule {}
