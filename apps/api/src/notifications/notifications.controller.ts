import {
  Controller,
  Get,
  Patch,
  Body,
  Param,
  Req,
  UseGuards,
  UsePipes,
  UnauthorizedException,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ZodSerializerInterceptor } from '../common/interceptors/zod-serializer.interceptor.js';
import { Serialize } from '../common/decorators/zod-serializer.decorator.js';
import {
  NotificationListResponseDto,
  NotificationResponseDto,
  notificationListResponseSchema,
  notificationResponseSchema,
} from './dto/notification-response.dto.js';
import {
  UpdateNotificationPreferencesDto,
  updateNotificationPreferencesSchema,
  NotificationPreferencesResponseDto,
  notificationPreferencesResponseSchema,
} from './dto/notification-preferences.dto.js';

interface AuthenticatedRequest {
  user?: {
    id: string;
    email: string;
    role: string;
  } | null;
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(JwtAuthGuard)
@UseInterceptors(ZodSerializerInterceptor)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @Serialize(notificationListResponseSchema)
  @ApiOperation({ summary: 'Get current user notifications and unread count' })
  @ApiResponse({ status: 200, description: 'User notifications retrieved' })
  async getMyNotifications(
    @Req() req: AuthenticatedRequest,
  ): Promise<NotificationListResponseDto> {
    if (!req.user?.id) {
      return {
        notifications: [],
        unreadCount: 0,
      };
    }
    return this.notificationsService.getForUser(req.user.id);
  }

  @Patch(':id/read')
  @Serialize(notificationResponseSchema)
  @ApiOperation({ summary: 'Mark a single notification as read' })
  @ApiResponse({ status: 200, description: 'Notification marked as read' })
  async markRead(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<NotificationResponseDto> {
    if (!req.user?.id) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.notificationsService.markAsRead(id, req.user.id);
  }

  @Patch('mark-all-read')
  @ApiOperation({ summary: 'Mark all notifications for current user as read' })
  @ApiResponse({ status: 200, description: 'All notifications marked as read' })
  async markAllRead(
    @Req() req: AuthenticatedRequest,
  ): Promise<{ success: boolean; count: number }> {
    if (!req.user?.id) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.notificationsService.markAllAsRead(req.user.id);
  }

  @Get('preferences')
  @Serialize(notificationPreferencesResponseSchema)
  @ApiOperation({ summary: 'Get current user email notification preferences' })
  @ApiResponse({ status: 200, description: 'Preferences retrieved', type: NotificationPreferencesResponseDto })
  async getPreferences(@Req() req: AuthenticatedRequest): Promise<NotificationPreferencesResponseDto> {
    if (!req.user?.id) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.notificationsService.getUserPreferences(req.user.id);
  }

  @Patch('preferences')
  @UsePipes(new ZodValidationPipe(updateNotificationPreferencesSchema))
  @Serialize(notificationPreferencesResponseSchema)
  @ApiOperation({ summary: 'Update current user email notification preferences' })
  @ApiResponse({ status: 200, description: 'Preferences updated', type: NotificationPreferencesResponseDto })
  async updatePreferences(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesResponseDto> {
    if (!req.user?.id) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.notificationsService.updateUserPreferences(req.user.id, dto);
  }
}
