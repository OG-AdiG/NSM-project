import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { IsArray, IsOptional, IsString } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthUser } from '../auth/types';
import { NotificationsService } from './notifications.service';

class MarkSessionsSeenDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  sessionIds?: string[];
}

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.CLIENT, Role.ARTIST, Role.ADMIN)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('badge')
  @ApiOperation({ summary: 'Podsumowanie czerwonych kropek (nav + listy)' })
  badge(@CurrentUser() user: AuthUser) {
    return this.notifications.summary(user);
  }

  @Post('submissions/:id/seen')
  @ApiOperation({ summary: 'Oznacz wątek zgłoszenia jako przeczytany' })
  markSubmission(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.notifications.markSubmissionSeen(user, id);
  }

  @Post('sessions/seen')
  @ApiOperation({
    summary: 'Oznacz sesje jako zobaczone (czyści „nowe”, nie czyści zaległych akcji)',
  })
  markSessions(@CurrentUser() user: AuthUser, @Body() dto: MarkSessionsSeenDto) {
    return this.notifications.markSessionsSeen(user, dto.sessionIds);
  }
}
