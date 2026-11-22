import {
  Controller,
  Post,
  Get,
  Delete,
  Param,
  Query,
  Body,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UsePipes,
  UseGuards,
  UseInterceptors,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import {
  LoginDto,
  DemoLoginDto,
  RegisterDto,
  registerSchema,
  loginSchema,
  demoLoginSchema,
  CreateInviteDto,
  createInviteSchema,
  AdminCreateUserDto,
  adminCreateUserSchema,
  VerifyEmailDto,
  verifyEmailSchema,
  ResendVerificationDto,
  resendVerificationSchema,
  ForgotPasswordDto,
  forgotPasswordSchema,
  ResetPasswordDto,
  resetPasswordSchema,
  SecurityConfigResponseDto,
  AuthResponseDto,
  UserResponseDto,
  UserDataExportResponseDto,
  VerifyInviteResponseDto,
  RequestEmailChangeDto,
  requestEmailChangeSchema,
  VerifyEmailChangeDto,
  verifyEmailChangeSchema,
  VerifyPasswordChangeDto,
  verifyPasswordChangeSchema,
  SecurityActionResponseDto,
  DeleteAccountDto,
  deleteAccountSchema,
} from './dto/index.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { getAdminActorEmail } from '../common/utils/actor.util.js';
import { resolveCorsOrigins } from '../common/utils/env.util.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { DemoModeGuard } from '../common/guards/demo-mode.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ZodSerializerInterceptor } from '../common/interceptors/zod-serializer.interceptor.js';

const SECURITY_CONFIG_CACHE_CONTROL =
  'public, max-age=60, s-maxage=300, stale-while-revalidate=86400';

export const SESSION_HINT_COOKIE_NAME = 'ts_session';

interface AuthenticatedRequest {
  user?: {
    id: string;
    email: string;
    role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  };
}

@ApiTags('Authentication')
@Controller('auth')
@UseInterceptors(ZodSerializerInterceptor)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('security-config')
  @ApiOperation({ summary: 'Get public security configuration for bot protection' })
  @ApiResponse({
    status: 200,
    description: 'Security configuration returned',
    type: SecurityConfigResponseDto,
  })
  async getSecurityConfig(@Res({ passthrough: true }) res?: Response) {
    const config = await this.authService.getSecurityConfig();
    // Public config is edge-cacheable so CDN serves it instantly while the API cold-starts;
    // development payloads that include local seed accounts must never be cached.
    res?.setHeader(
      'Cache-Control',
      config.devAccounts ? 'no-store' : SECURITY_CONFIG_CACHE_CONTROL,
    );
    return config;
  }

  @Post('register')
  @Throttle({ auth_register: { limit: 15, ttl: 60000 } })
  @UsePipes(new ZodValidationPipe(registerSchema))
  @ApiOperation({ summary: 'Register a new customer account or staff member with an invite code' })
  @ApiResponse({ status: 201, description: 'User successfully registered', type: AuthResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid or expired invite code or bot check failed' })
  @ApiResponse({ status: 403, description: 'Public registration restricted to customers' })
  @ApiResponse({ status: 409, description: 'Email already exists' })
  async register(
    @Body() registerDto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.authService.register(registerDto, req?.ip);
    if (result.refreshToken) {
      this.setRefreshTokenCookie(res, result.refreshToken);
    }
    return {
      message: result.message,
      user: result.user,
      accessToken: result.accessToken,
      requiresVerification: result.requiresVerification,
      retryAfterSeconds: result.retryAfterSeconds,
    };
  }

  @Post('login')
  @Throttle({ auth_login: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(loginSchema))
  @ApiOperation({ summary: 'Authenticate user via Passport JWT and return token' })
  @ApiResponse({ status: 200, description: 'Successfully authenticated', type: AuthResponseDto })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  async login(
    @Body() loginDto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.authService.login(loginDto, req?.ip);
    if (result.refreshToken) {
      this.setRefreshTokenCookie(res, result.refreshToken);
    }
    return {
      message: result.message,
      user: result.user,
      accessToken: result.accessToken,
      requiresVerification: result.requiresVerification,
      retryAfterSeconds: result.retryAfterSeconds,
    };
  }

  @Post('demo-login')
  @UseGuards(DemoModeGuard)
  @Throttle({ auth_login: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(demoLoginSchema))
  @ApiOperation({ summary: 'Sign in as an authorized demo persona (Demo Mode)' })
  @ApiResponse({ status: 200, description: 'Switched demo persona', type: AuthResponseDto })
  @ApiResponse({ status: 403, description: 'Forbidden when DEMO_MODE=false (non-production)' })
  @ApiResponse({ status: 404, description: 'Not found when DEMO_MODE=false (production)' })
  async demoLogin(
    @Body() dto: DemoLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.authService.demoLogin(dto.email, req?.ip);
    if (result.refreshToken) {
      this.setRefreshTokenCookie(res, result.refreshToken);
    }
    return {
      message: result.message,
      user: result.user,
      accessToken: result.accessToken,
      requiresVerification: false,
    };
  }

  @Post('verify-email')
  @Throttle({ auth_login: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(verifyEmailSchema))
  @ApiOperation({ summary: 'Verify email address with 6-digit OTP code' })
  @ApiResponse({ status: 200, description: 'Email verified and session issued', type: AuthResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid or expired verification code' })
  async verifyEmail(
    @Body() dto: VerifyEmailDto,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.authService.verifyEmail(dto);
    if (result.refreshToken) {
      this.setRefreshTokenCookie(res, result.refreshToken);
    }
    return {
      message: result.message,
      user: result.user,
      accessToken: result.accessToken,
      requiresVerification: false,
    };
  }

  @Post('resend-verification')
  @Throttle({ auth_login: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(resendVerificationSchema))
  @ApiOperation({ summary: 'Request a new 6-digit email verification code' })
  @ApiResponse({ status: 200, description: 'Verification code resent' })
  @ApiResponse({ status: 400, description: 'Cooldown period active or email already verified' })
  resendVerification(@Body() dto: ResendVerificationDto) {
    return this.authService.resendVerification(dto);
  }

  @Post('forgot-password')
  @Throttle({ auth_login: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(forgotPasswordSchema))
  @ApiOperation({ summary: 'Request a 6-digit password reset code via email' })
  @ApiResponse({ status: 200, description: 'Password reset code dispatched if account exists' })
  forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    return this.authService.forgotPassword(dto, req?.ip);
  }

  @Post('reset-password')
  @Throttle({ auth_login: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(resetPasswordSchema))
  @ApiOperation({ summary: 'Reset account password using 6-digit OTP code' })
  @ApiResponse({ status: 200, description: 'Password reset successfully' })
  @ApiResponse({ status: 400, description: 'Invalid or expired reset code' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Post('refresh')
  @Throttle({ auth_refresh: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token and issue a fresh 15-minute access token' })
  @ApiResponse({ status: 200, description: 'Token refreshed successfully' })
  @ApiResponse({ status: 401, description: 'Invalid, expired, or reused refresh token' })
  async refresh(
    @Req() req: any,
    @Body('refreshToken') bodyRefreshToken?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.validateCsrfOrigin(req);
    const rawToken = this.extractRefreshToken(req, bodyRefreshToken);
    try {
      const result = await this.authService.refreshSession(rawToken || '');
      this.setRefreshTokenCookie(res, result.refreshToken);
      return {
        user: result.user,
        accessToken: result.accessToken,
      };
    } catch (err) {
      this.clearRefreshTokenCookie(res);
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke active refresh token and clear authentication cookie' })
  @ApiResponse({ status: 200, description: 'Successfully logged out' })
  async logout(
    @Req() req: any,
    @Body('refreshToken') bodyRefreshToken?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    this.validateCsrfOrigin(req);
    const rawToken = this.extractRefreshToken(req, bodyRefreshToken);
    this.clearRefreshTokenCookie(res);
    return this.authService.logout(rawToken || '');
  }

  /**
   * Verifies Origin/Referer header against allowed CORS origins when present
   * to mitigate cross-site request forgery on cookie-authenticated endpoints.
   */
  private validateCsrfOrigin(req: Request): void {
    const origin = (req?.headers?.origin as string | undefined)?.trim();
    const referer = (req?.headers?.referer as string | undefined)?.trim();

    if (!origin && !referer) {
      return;
    }

    const allowed = resolveCorsOrigins();
    let requestOrigin: string | undefined;

    if (origin) {
      requestOrigin = origin.replace(/\/+$/, '');
    } else if (referer) {
      try {
        requestOrigin = new URL(referer).origin.replace(/\/+$/, '');
      } catch {
        // invalid referer URL
      }
    }

    if (!requestOrigin || !allowed.includes(requestOrigin)) {
      throw new ForbiddenException(
        'Cross-site request forgery validation failed: untrusted origin',
      );
    }
  }

  /**
   * Resolves deployment-aware cookie flags for local Docker, same-domain, and split-domain (Netlify + Render) deployments.
   */
  private getRefreshCookieOptions() {
    const rawSameSite = (process.env.COOKIE_SAME_SITE || 'lax').toLowerCase();
    const sameSite: 'lax' | 'strict' | 'none' =
      rawSameSite === 'strict' || rawSameSite === 'none' ? rawSameSite : 'lax';
    const secure = process.env.COOKIE_SECURE
      ? process.env.COOKIE_SECURE === 'true'
      : process.env.NODE_ENV === 'production' || sameSite === 'none';

    return {
      httpOnly: true,
      secure,
      sameSite,
      path: '/',
      ...(sameSite === 'none' ? { partitioned: true } : {}),
    };
  }

  /**
   * Non-HttpOnly session hint cookie flags mirrored from refresh cookie flags
   * so client auth bootstrap can skip anonymous /auth/refresh calls on cold loads.
   */
  private getSessionHintCookieOptions() {
    const { httpOnly: _omit, ...base } = this.getRefreshCookieOptions();
    return {
      ...base,
      httpOnly: false,
    };
  }

  /**
   * Sets the HTTP-only rotating refresh token cookie and non-HttpOnly session hint on the outgoing response.
   */
  private setRefreshTokenCookie(res?: Response, refreshToken?: string): void {
    if (!res || !refreshToken) return;
    const maxAge = 7 * 24 * 60 * 60 * 1000;
    res.cookie('rt', refreshToken, {
      ...this.getRefreshCookieOptions(),
      maxAge,
    });
    res.cookie(SESSION_HINT_COOKIE_NAME, '1', {
      ...this.getSessionHintCookieOptions(),
      maxAge,
    });
  }

  /**
   * Clears the HTTP-only refresh token cookie and session hint cookie upon logout or invalid refresh.
   */
  private clearRefreshTokenCookie(res?: Response): void {
    if (!res) return;
    res.clearCookie('rt', this.getRefreshCookieOptions());
    res.clearCookie(SESSION_HINT_COOKIE_NAME, this.getSessionHintCookieOptions());
  }

  /**
   * Safely extracts the refresh token from either HTTP-only cookies or body fallback.
   */
  private extractRefreshToken(req: any, bodyRefreshToken?: string): string | undefined {
    return req?.cookies?.rt || bodyRefreshToken;
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current authenticated user profile via Passport JWT' })
  @ApiResponse({ status: 200, description: 'Current authenticated user profile', type: UserResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  getProfile(@Req() req: AuthenticatedRequest) {
    return req.user;
  }

  @Get('me/export')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ auth_profile: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Export current authenticated user personal data (GDPR Art. 15/20)' })
  @ApiResponse({
    status: 200,
    description: 'Structured JSON archive of the authenticated user personal data',
    type: UserDataExportResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  exportMyData(@Req() req: AuthenticatedRequest & { ip?: string }) {
    return this.authService.exportMyData(req.user!.id, req?.ip);
  }

  @Delete('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ auth_profile: { limit: 5, ttl: 60000 } })
  @UsePipes(new ZodValidationPipe(deleteAccountSchema))
  @ApiOperation({ summary: 'Anonymize and erase current user personal data (GDPR Art. 17)' })
  @ApiResponse({
    status: 200,
    description: 'Account anonymized and active sessions revoked',
    type: SecurityActionResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Current password incorrect or unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden for demonstration accounts' })
  async deleteMyAccount(
    @Body() dto: DeleteAccountDto,
    @Req() req: AuthenticatedRequest & { ip?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.anonymizeMyAccount(req.user!.id, dto, req?.ip);
    this.clearRefreshTokenCookie(res);
    return result;
  }

  @Get('agents')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'AGENT')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List all IT Support Agents and Administrators' })
  @ApiResponse({ status: 200, description: 'List of IT personnel', type: [UserResponseDto] })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  getAgents() {
    return this.authService.findAgents();
  }

  @Get('agents/paginated')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'AGENT')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List paginated IT Support Agents and Administrators' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Paginated IT personnel list' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  getAgentsPaginated(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.authService.findAgentsPaginated({ page, limit });
  }

  @Get('invites/verify/:code')
  @Throttle({ auth_invite: { limit: 15, ttl: 60000 } })
  @ApiOperation({ summary: 'Verify validity of a staff invitation code' })
  @ApiResponse({ status: 200, description: 'Invitation verification response', type: VerifyInviteResponseDto })
  verifyInvite(@Param('code') code: string) {
    return this.authService.verifyInviteCode(code);
  }

  @Post('admin/invites')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @UsePipes(new ZodValidationPipe(createInviteSchema))
  @ApiOperation({ summary: 'Generate and send a new staff invitation (Admin only)' })
  @ApiResponse({ status: 201, description: 'Invitation created and emailed successfully' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  createInvite(
    @Body() dto: CreateInviteDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.createInvite(dto, {
      id: req.user?.id || 'admin-1',
      role: req.user?.role || 'ADMIN',
      email: req.user?.email || getAdminActorEmail(),
    });
  }

  @Post('admin/invites/:id/resend')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Resend an active staff invitation email (Admin only)' })
  @ApiResponse({ status: 200, description: 'Invitation email resent successfully' })
  @ApiResponse({ status: 400, description: 'Invitation already redeemed or expired' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Invitation not found' })
  resendInvite(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.resendInvite(id, {
      id: req.user?.id || 'admin-1',
      role: req.user?.role || 'ADMIN',
      email: req.user?.email || getAdminActorEmail(),
    });
  }

  @Get('admin/invites')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List all staff invitations (Admin only)' })
  @ApiResponse({ status: 200, description: 'List of invitations' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  listInvites(@Req() req: AuthenticatedRequest) {
    return this.authService.listInvites(req.user);
  }

  @Get('admin/invites/paginated')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List paginated staff invitations (Admin only)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Paginated invitations list' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  listInvitesPaginated(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.authService.listInvitesPaginated(req.user, { page, limit });
  }

  @Delete('admin/invites/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke an invitation by ID (Admin only)' })
  @ApiResponse({ status: 200, description: 'Invitation revoked' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Invitation not found' })
  revokeInvite(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.revokeInvite(id, {
      id: req.user?.id || 'admin-1',
      role: req.user?.role || 'ADMIN',
      email: req.user?.email || getAdminActorEmail(),
    });
  }

  @Post('admin/users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @UsePipes(new ZodValidationPipe(adminCreateUserSchema))
  @ApiOperation({ summary: 'Directly provision a new staff account (Admin only)' })
  @ApiResponse({ status: 201, description: 'Staff account created successfully', type: UserResponseDto })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 409, description: 'Email already exists' })
  adminCreateUser(
    @Body() dto: AdminCreateUserDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.adminCreateUser(dto, {
      id: req.user?.id || 'admin-1',
      role: req.user?.role || 'ADMIN',
      email: req.user?.email || getAdminActorEmail(),
    });
  }

  @Post('email/change-request')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ auth_profile: { limit: 10, ttl: 60000 } })
  @UsePipes(new ZodValidationPipe(requestEmailChangeSchema))
  @ApiOperation({ summary: 'Request profile email change with 6-digit OTP verification' })
  @ApiResponse({
    status: 200,
    description: 'Verification code sent to the new email address',
    type: SecurityActionResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid input or cooldown active' })
  @ApiResponse({ status: 401, description: 'Current password invalid' })
  @ApiResponse({ status: 403, description: 'Forbidden for demonstration accounts' })
  @ApiResponse({ status: 409, description: 'Email address already registered' })
  requestEmailChange(
    @Body() dto: RequestEmailChangeDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.requestEmailChange(req.user!.id, dto);
  }

  @Post('email/change-verify')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ auth_profile: { limit: 15, ttl: 60000 } })
  @UsePipes(new ZodValidationPipe(verifyEmailChangeSchema))
  @ApiOperation({ summary: 'Verify OTP code and update account email address' })
  @ApiResponse({
    status: 200,
    description: 'Email address updated successfully',
    type: AuthResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid or expired verification code' })
  @ApiResponse({ status: 403, description: 'Forbidden for demonstration accounts' })
  async verifyEmailChange(
    @Body() dto: VerifyEmailChangeDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.authService.verifyEmailChange(req.user!.id, dto);
    if (result.refreshToken) {
      this.setRefreshTokenCookie(res, result.refreshToken);
    }
    return {
      message: result.message,
      user: result.user,
      accessToken: result.accessToken,
      requiresVerification: result.requiresVerification,
    };
  }

  @Delete('email/change-request')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ auth_profile: { limit: 15, ttl: 60000 } })
  @ApiOperation({ summary: 'Cancel pending profile email change' })
  @ApiResponse({
    status: 200,
    description: 'Pending email change cancelled',
    type: SecurityActionResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden for demonstration accounts' })
  cancelEmailChange(@Req() req: AuthenticatedRequest) {
    return this.authService.cancelEmailChange(req.user!.id);
  }

  @Post('password/change-request')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ auth_profile: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Request profile password change with 6-digit OTP verification' })
  @ApiResponse({
    status: 200,
    description: 'Verification code sent to current email address',
    type: SecurityActionResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Cooldown active' })
  @ApiResponse({ status: 403, description: 'Forbidden for demonstration accounts' })
  requestPasswordChange(@Req() req: AuthenticatedRequest) {
    return this.authService.requestPasswordChange(req.user!.id);
  }

  @Post('password/change-verify')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ auth_profile: { limit: 15, ttl: 60000 } })
  @UsePipes(new ZodValidationPipe(verifyPasswordChangeSchema))
  @ApiOperation({ summary: 'Verify OTP code and update account password' })
  @ApiResponse({
    status: 200,
    description: 'Password changed successfully',
    type: AuthResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid or expired verification code' })
  @ApiResponse({ status: 403, description: 'Forbidden for demonstration accounts' })
  async verifyPasswordChange(
    @Body() dto: VerifyPasswordChangeDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.authService.verifyPasswordChange(req.user!.id, dto);
    if (result.refreshToken) {
      this.setRefreshTokenCookie(res, result.refreshToken);
    }
    return {
      message: result.message,
      user: result.user,
      accessToken: result.accessToken,
      requiresVerification: result.requiresVerification,
    };
  }
}
