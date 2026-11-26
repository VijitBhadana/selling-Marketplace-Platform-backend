import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

class RegisterDeviceDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  token: string;

  @IsIn(['android', 'ios'])
  platform: 'android' | 'ios';
}

class RemoveDeviceDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  token: string;
}

/** Mobile app: the phone's push token, saved after login and removed on logout. */
@ApiTags('devices')
@UseGuards(JwtAuthGuard)
@Controller('devices')
export class DevicesController {
  constructor(private prisma: PrismaService) {}

  @Post()
  async register(@Req() req: any, @Body() dto: RegisterDeviceDto) {
    // The same phone may sign in to another account — the token then belongs to that one.
    await this.prisma.deviceToken.upsert({
      where: { token: dto.token },
      create: { token: dto.token, platform: dto.platform, userId: req.user.userId },
      update: { platform: dto.platform, userId: req.user.userId, lastSeenAt: new Date() },
    });
    return { ok: true };
  }

  @Post('remove')
  async remove(@Req() req: any, @Body() dto: RemoveDeviceDto) {
    await this.prisma.deviceToken.deleteMany({ where: { token: dto.token, userId: req.user.userId } });
    return { ok: true };
  }
}
