import { Global, Module } from '@nestjs/common';
import { StartupTaskRegistry } from './startup-task-registry.service.js';

@Global()
@Module({
  providers: [StartupTaskRegistry],
  exports: [StartupTaskRegistry],
})
export class StartupTasksModule {}
