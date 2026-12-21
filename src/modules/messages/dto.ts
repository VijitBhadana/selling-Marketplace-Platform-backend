import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class StartConversationDto {
  @IsUUID()
  listingId: string;
}

// Jobs & Freelancing Cloude: a candidate chats with the recruiter about one job.
// The recruiter can also open the chat themselves by naming the applicant.
export class StartJobConversationDto {
  @IsUUID()
  jobId: string;

  @IsOptional()
  @IsUUID()
  candidateId?: string;
}

export class SendMessageDto {
  // Trimmed first, so a message of only spaces / new lines is rejected as empty.
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Message cannot be empty' })
  @MaxLength(2000)
  content: string;
}
