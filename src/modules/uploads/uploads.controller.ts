import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UPLOAD_FOLDERS, UploadsService, type UploadFolder } from './uploads.service';

class UploadImageDto {
  @IsIn(UPLOAD_FOLDERS)
  folder: UploadFolder;

  // A resized photo as a base64 data URL (5 MB of image ≈ 7 MB of text).
  @IsString()
  @MaxLength(7_200_000)
  dataUrl: string;
}

@ApiTags('uploads')
@UseGuards(JwtAuthGuard)
@Controller('uploads')
export class UploadsController {
  constructor(private uploads: UploadsService) {}

  @Post('image')
  image(@Req() req: any, @Body() dto: UploadImageDto) {
    return this.uploads.uploadImage(req.user.userId, dto.folder, dto.dataUrl);
  }
}
