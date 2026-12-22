import { Body, Controller, Post, UseGuards, Get, Req, HttpCode } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ExtractJwt } from 'passport-jwt';
import { ClientIp } from '../../common/client-ip';
import { AUTH_RATE_LIMIT } from '../../common/rate-limits';
import { AuthService } from './auth.service';
import {
  ForgotPasswordDto,
  GoogleLoginDto,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
  ResendOtpDto,
  ResetPasswordDto,
  VerifyOtpDto,
} from './dto';
import { JwtAuthGuard } from './jwt-auth.guard';

const bearerToken = ExtractJwt.fromAuthHeaderAsBearerToken();

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Throttle(AUTH_RATE_LIMIT)
  @Post('register')
  register(@Body() dto: RegisterDto, @ClientIp() ip: string) {
    return this.authService.register(dto, ip);
  }

  @Throttle(AUTH_RATE_LIMIT)
  @Post('verify-otp')
  verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyOtp(dto);
  }

  @Throttle(AUTH_RATE_LIMIT)
  @Post('resend-otp')
  resendOtp(@Body() dto: ResendOtpDto, @ClientIp() ip: string) {
    return this.authService.resendOtp(dto, ip);
  }

  @Throttle(AUTH_RATE_LIMIT)
  @Post('login')
  login(@Body() dto: LoginDto, @ClientIp() ip: string) {
    return this.authService.login(dto, ip);
  }

  // Mobile app: "Continue with Google".
  @Post('google')
  google(@Body() dto: GoogleLoginDto) {
    return this.authService.googleLogin(dto);
  }

  // Mobile app: keeps the user signed in after the access token runs out.
  @Post('refresh')
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto);
  }

  // Ends this device's session on the server: the access token (and the mobile app's
  // refresh token, if sent) stops working right away instead of when it expires.
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('logout')
  logout(@Req() req: any, @Body() dto: LogoutDto) {
    return this.authService.logout(req.user.userId, bearerToken(req)!, dto.refreshToken);
  }

  @Throttle(AUTH_RATE_LIMIT)
  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto, @ClientIp() ip: string) {
    return this.authService.forgotPassword(dto, ip);
  }

  @Throttle(AUTH_RATE_LIMIT)
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req: any) {
    return req.user;
  }
}
