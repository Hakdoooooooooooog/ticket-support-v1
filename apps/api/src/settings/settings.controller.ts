import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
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
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ZodSerializerInterceptor } from '../common/interceptors/zod-serializer.interceptor.js';
import { SettingsService } from './settings.service.js';
import {
  UpdateOperationalSettingsDto,
  updateOperationalSettingsSchema,
  OperationalSettingsResponseDto,
  TestEmailDto,
  testEmailSchema,
  PreviewEmailDto,
  previewEmailSchema,
  PreviewEmailResponseDto,
} from './dto/settings.dto.js';

interface AuthenticatedRequest {
  user?: {
    id: string;
    email: string;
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
    return this.settingsService.getSettings();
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
  updateOperationalSettings(
    @Body() dto: UpdateOperationalSettingsDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.settingsService.updateSettings(dto, {
      id: req.user?.id,
      email: req.user?.email || 'admin@ticketsupport.local',
      role: req.user?.role || 'ADMIN',
      ip: req.ip,
    });
  }

  @Post('operational/test-email')
  @Roles('ADMIN')
  @UsePipes(new ZodValidationPipe(testEmailSchema))
  @ApiOperation({ summary: 'Send a test email to verify SMTP configuration (Admin only)' })
  @ApiResponse({ status: 200, description: 'Test email dispatched' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  sendTestEmail(
    @Body() dto: TestEmailDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.settingsService.sendTestEmail(dto, {
      email: req.user?.email || 'admin@ticketsupport.local',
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
  previewEmail(@Body() dto: PreviewEmailDto) {
    return this.settingsService.previewEmail(dto);
  }
}
