import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SendMessageDto, StartConversationDto, StartJobConversationDto } from './dto';
import { MessagesService } from './messages.service';

// Every route needs a signed-in user, and every conversation route checks in the service
// that the caller is that conversation's buyer or seller — nobody can read someone else's chat.
@ApiTags('messages')
@UseGuards(JwtAuthGuard)
@Controller('messages')
export class MessagesController {
  constructor(private messagesService: MessagesService) {}

  @Get('conversations')
  listConversations(@Req() req: any) {
    return this.messagesService.listMyConversations(req.user.userId);
  }

  @Get('unread-count')
  unreadCount(@Req() req: any) {
    return this.messagesService.getUnreadCount(req.user.userId);
  }

  @Post('conversations')
  startConversation(@Req() req: any, @Body() dto: StartConversationDto) {
    return this.messagesService.startConversation(req.user.userId, dto.listingId);
  }

  @Post('job-conversations')
  startJobConversation(@Req() req: any, @Body() dto: StartJobConversationDto) {
    return this.messagesService.startJobConversation(req.user.userId, dto.jobId, dto.candidateId);
  }

  @Get('conversations/:id')
  listMessages(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.messagesService.listMessages(id, req.user.userId);
  }

  // Stops one client flooding a chat: 40 messages a minute is far above real typing speed.
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @Post('conversations/:id')
  sendMessage(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SendMessageDto) {
    return this.messagesService.sendMessage(id, req.user.userId, dto.content);
  }
}
