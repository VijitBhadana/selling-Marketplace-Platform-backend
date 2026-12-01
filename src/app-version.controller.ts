import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.dukancloude.app';
const SEMVER = /^\d+\.\d+\.\d+$/;

/** An env value if it's a plain x.y.z version, otherwise the fallback. */
function versionFromEnv(name: string, fallback: string) {
  const value = process.env[name]?.trim();
  return value && SEMVER.test(value) ? value : fallback;
}

@ApiTags('Health')
@Controller('app-version')
export class AppVersionController {
  @Get()
  @ApiOperation({
    summary: 'Mobile app versions (force / soft update)',
    description:
      'Read from env — APP_MIN_VERSION (older apps must update before they can be used), ' +
      'APP_LATEST_VERSION (older apps are told an update is available) and APP_UPDATE_MESSAGE. ' +
      'No database. With nothing set every app version is accepted. Only the mobile app calls this.',
  })
  get() {
    const minVersion = versionFromEnv('APP_MIN_VERSION', '1.0.0');
    const latestVersion = versionFromEnv('APP_LATEST_VERSION', minVersion);
    return {
      minVersion,
      latestVersion,
      message: process.env.APP_UPDATE_MESSAGE?.trim() || null,
      androidUrl: process.env.APP_ANDROID_URL?.trim() || PLAY_STORE_URL,
      iosUrl: process.env.APP_IOS_URL?.trim() || null,
    };
  }
}
