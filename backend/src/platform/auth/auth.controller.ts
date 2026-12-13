import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../rbac/rbac.decorators';
import {
  LoginDto,
  RefreshTokenDto,
  RegisterDeviceDto,
  RegisterUserDto,
  RequestOtpDto,
  SwitchContextDto,
  VerifyMfaDto,
  VerifyOtpDto,
} from './auth.dto';
import { AuthService } from './auth.service';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  @ApiOperation({ summary: 'Login with email/phone and password' })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Public()
  @Post('mfa/verify')
  @ApiOperation({ summary: 'Verify TOTP MFA challenge' })
  verifyMfa(@Body() dto: VerifyMfaDto) {
    return this.authService.verifyMfa(dto);
  }

  @Public()
  @Post('otp/request')
  @ApiOperation({ summary: 'Request one-time password for login or verification' })
  requestOtp(@Body() dto: RequestOtpDto) {
    return this.authService.requestOtp(dto);
  }

  @Public()
  @Post('otp/verify')
  @ApiOperation({ summary: 'Verify OTP and establish session' })
  verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyOtp(dto);
  }

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Self-register parent or student where institution permits' })
  register(@Body() dto: RegisterUserDto) {
    return this.authService.registerSelfService(dto);
  }

  @Public()
  @Post('refresh')
  @ApiOperation({ summary: 'Rotate refresh token and issue new access token' })
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto.refreshToken);
  }

  @Public()
  @Post('logout')
  @ApiOperation({ summary: 'Revoke refresh token family' })
  logout(@Body() dto: RefreshTokenDto) {
    return this.authService.logout(dto.refreshToken);
  }

  @ApiBearerAuth()
  @Post('switch-context')
  @ApiOperation({ summary: 'Switch active institution/role membership context' })
  switchContext(@Req() req: { user: { userId: string } }, @Body() dto: SwitchContextDto) {
    return this.authService.switchContext(req.user.userId, dto);
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user profile, memberships & active institution' })
  getMe(@Req() req: { user: { userId: string; institutionId?: string | null } }) {
    return this.authService.getMe(req.user.userId, req.user.institutionId);
  }

  @ApiBearerAuth()
  @Post('devices')
  @ApiOperation({ summary: 'Register Expo push notification token for device' })
  registerDevice(@Req() req: { user: { userId: string } }, @Body() dto: RegisterDeviceDto) {
    return this.authService.registerDevice(req.user.userId, dto);
  }
}
