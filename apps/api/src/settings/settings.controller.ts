import {
  Controller,
  Get,
  Patch,
  Body,
  Req,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { SettingsService } from './settings.service.js';
import {
  UpdateOperationalSettingsDto,
  updateOperationalSettingsSchema,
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
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('operational')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Get operational system settings (Admin only)' })
  @ApiResponse({ status: 200, description: 'Operational settings retrieved' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  getOperationalSettings() {
    return this.settingsService.getSettings();
  }

  @Patch('operational')
  @Roles('ADMIN')
  @UsePipes(new ZodValidationPipe(updateOperationalSettingsSchema))
  @ApiOperation({ summary: 'Update operational system settings (Admin only)' })
  @ApiResponse({ status: 200, description: 'Operational settings updated' })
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
}
