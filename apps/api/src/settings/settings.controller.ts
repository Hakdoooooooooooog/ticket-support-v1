import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  UsePipes,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { DemoModeGuard } from '../common/guards/demo-mode.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ZodSerializerInterceptor } from '../common/interceptors/zod-serializer.interceptor.js';
import { Serialize } from '../common/decorators/zod-serializer.decorator.js';
import { SettingsService } from './settings.service.js';
import { getAdminActorEmail } from '../common/utils/actor.util.js';
import {
  UpdateOperationalSettingsDto,
  updateOperationalSettingsSchema,
  OperationalSettingsResponseDto,
  TestEmailDto,
  testEmailSchema,
  TestEmailResponseDto,
  TestDiscordDto,
  testDiscordSchema,
  TestDiscordResponseDto,
  PreviewEmailDto,
  previewEmailSchema,
  PreviewEmailResponseDto,
  EmailDeliveryLogDetailResponseDto,
  DiscordSandboxResponseDto,
  SystemTelemetryResponseDto,
  systemTelemetryResponseSchema,
  SimulateDemoEventDto,
  simulateDemoEventSchema,
  SimulateDemoEventResponseDto,
  simulateDemoEventResponseSchema,
} from './dto/settings.dto.js';

interface AuthenticatedRequest {
  user?: {
    id: string;
    email: string;
    fullName?: string;
    role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  };
  ip?: string;
}

@ApiTags('Settings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@UseInterceptors(ZodSerializerInterceptor)
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('operational')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Get operational system settings (Admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Operational settings retrieved',
    type: OperationalSettingsResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  getOperationalSettings() {
    return this.settingsService.getPublicSettings();
  }

  @Patch('operational')
  @Roles('ADMIN')
  @UsePipes(new ZodValidationPipe(updateOperationalSettingsSchema))
  @ApiOperation({ summary: 'Update operational system settings (Admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Operational settings updated',
    type: OperationalSettingsResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid settings or Turnstile key mismatch' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  async updateOperationalSettings(
    @Body() dto: UpdateOperationalSettingsDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const updated = await this.settingsService.updateSettings(dto, {
      id: req.user?.id,
      email: req.user?.email || getAdminActorEmail(),
      role: req.user?.role || 'ADMIN',
      ip: req.ip,
    });
    return this.settingsService.redactPublicSettings(updated);
  }

  @Post('operational/test-email')
  @Roles('ADMIN')
  @UsePipes(new ZodValidationPipe(testEmailSchema))
  @ApiOperation({ summary: 'Send a test email (or record sandbox preview in demo mode) (Admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Test email dispatched',
    type: TestEmailResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  sendTestEmail(
    @Body() dto: TestEmailDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.settingsService.sendTestEmail(dto, {
      email: req.user?.email || dto.actorEmail || getAdminActorEmail(),
    });
  }

  @Get('operational/discord-sandbox')
  @Roles('ADMIN')
  @UseGuards(DemoModeGuard)
  @ApiOperation({ summary: 'Get virtual Discord webhook feed entries for demo sandbox inspection (Admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Virtual webhook feed retrieved',
    type: DiscordSandboxResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found when DEMO_MODE=false (production)' })
  getDiscordSandboxFeed() {
    return this.settingsService.getDiscordSandboxFeed();
  }

  @Post('operational/test-discord')
  @Roles('ADMIN')
  @UsePipes(new ZodValidationPipe(testDiscordSchema))
  @ApiOperation({ summary: 'Send a test message to verify Discord webhook configuration (Admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Test Discord webhook dispatched',
    type: TestDiscordResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid or unreachable Discord webhook' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  sendTestDiscord(
    @Body() dto: TestDiscordDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.settingsService.sendTestDiscord(dto, {
      email: req.user?.email || getAdminActorEmail(),
    });
  }

  @Post('operational/preview-email')
  @Roles('ADMIN')
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UsePipes(new ZodValidationPipe(previewEmailSchema))
  @ApiOperation({ summary: 'Preview a rendered email template with sample variables (Admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Rendered email preview generated',
    type: PreviewEmailResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  previewEmail(
    @Body() dto: PreviewEmailDto,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!dto.actorEmail && req.user?.email) {
      dto.actorEmail = req.user.email;
    }
    return this.settingsService.previewEmail(dto);
  }

  @Get('operational/email-logs')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Get outbound email delivery logs and summary counts (Admin only)' })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Email logs retrieved' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  getEmailLogs(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    return this.settingsService.listEmailLogs({
      status,
      search,
      limit: limit ? Number(limit) : 20,
      offset: offset ? Number(offset) : 0,
    });
  }

  @Get('operational/email-logs/:id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Get full rendered email delivery log payload for preview (Admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Email delivery log retrieved',
    type: EmailDeliveryLogDetailResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Not found' })
  getEmailLogDetail(@Param('id') id: string) {
    return this.settingsService.getEmailLogDetail(id);
  }

  @Post('operational/email-logs/retry-all')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Retry all failed retryable emails in the outbox (Admin only)' })
  @ApiResponse({ status: 200, description: 'Replay initiated' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  retryAllFailedEmails() {
    return this.settingsService.retryAllFailedEmails();
  }

  @Post('operational/email-logs/:id/retry')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Retry a single failed outbound email (Admin only)' })
  @ApiResponse({ status: 200, description: 'Email re-queued' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  retrySingleEmail(@Param('id') id: string) {
    return this.settingsService.retrySingleEmail(id);
  }

  @Get('operational/telemetry')
  @Roles('ADMIN', 'AGENT')
  @Serialize(systemTelemetryResponseSchema)
  @ApiOperation({
    summary: 'Get live BullMQ, Socket.IO, SLA window, and database telemetry (Staff)',
  })
  @ApiResponse({
    status: 200,
    description: 'System telemetry snapshot returned',
    type: SystemTelemetryResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  getSystemTelemetry() {
    return this.settingsService.getSystemTelemetry();
  }

  @Post('operational/simulate')
  @Roles('ADMIN', 'AGENT')
  @UseGuards(DemoModeGuard)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @UsePipes(new ZodValidationPipe(simulateDemoEventSchema))
  @Serialize(simulateDemoEventResponseSchema)
  @ApiOperation({
    summary: 'Trigger a live demo event simulation or baseline reset (Staff)',
  })
  @ApiResponse({
    status: 200,
    description: 'Demo event simulated',
    type: SimulateDemoEventResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden when DEMO_MODE=false (non-production)' })
  @ApiResponse({ status: 404, description: 'Not found when DEMO_MODE=false (production)' })
  simulateDemoEvent(
    @Body() dto: SimulateDemoEventDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.settingsService.simulateDemoEvent(dto, {
      id: req.user?.id,
      email: req.user?.email || getAdminActorEmail(),
      fullName: req.user?.fullName,
      role: req.user?.role || 'ADMIN',
      ip: req.ip,
    });
  }
}
