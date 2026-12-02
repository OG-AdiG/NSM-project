import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthUser } from '../auth/types';
import { CreateSessionDto } from './dto/create-session.dto';
import { RescheduleSessionDto } from './dto/reschedule-session.dto';
import { SessionsService } from './sessions.service';

@ApiTags('sessions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Post()
  @Roles(Role.CLIENT, Role.ARTIST, Role.ADMIN)
  @ApiOperation({ summary: 'Rezerwacja terminu (FR-15), wielosesyjność (FR-16)' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSessionDto) {
    return this.sessions.create(user, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Lista sesji (najnowsze pierwsze, paginacja)' })
  @ApiQuery({ name: 'submissionId', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  @ApiQuery({ name: 'archived', required: false, description: 'Archiwum soft-delete (tylko ADMIN)' })
  list(
    @CurrentUser() user: AuthUser,
    @Query('submissionId') submissionId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('archived') archived?: string,
  ) {
    return this.sessions.list(user, {
      submissionId,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      archived: archived === '1' || archived === 'true',
    });
  }

  @Get('calendar')
  @Roles(Role.ARTIST, Role.ADMIN)
  @ApiOperation({ summary: 'Kalendarz tygodniowy (artysta: własne; admin: studio)' })
  @ApiQuery({ name: 'from', required: true })
  @ApiQuery({ name: 'to', required: true })
  @ApiQuery({ name: 'artistId', required: false, description: 'Tylko ADMIN' })
  calendar(
    @CurrentUser() user: AuthUser,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('artistId') artistId?: string,
  ) {
    return this.sessions.studioCalendar(user, from, to, artistId);
  }

  @Get('project/:submissionId')
  @ApiOperation({ summary: 'Postęp sesji w projekcie (FR-16)' })
  project(@CurrentUser() user: AuthUser, @Param('submissionId') submissionId: string) {
    return this.sessions.projectProgress(user, submissionId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Szczegóły sesji' })
  getOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.sessions.getOne(user, id);
  }

  @Patch(':id/cancel')
  @ApiOperation({
    summary: 'Anulowanie sesji (FR-17)',
    description:
      'Klient: w oknie SESSION_CHANGE_MIN_HOURS. Artysta: aktywne własne. Admin: także zakończone.',
  })
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.sessions.cancel(user, id);
  }

  @Patch(':id/reschedule')
  @Roles(Role.CLIENT, Role.ARTIST, Role.ADMIN)
  @ApiOperation({
    summary: 'Zmiana terminu sesji (FR-17)',
    description:
      'Aktualizuje startsAt/endsAt. Admin może też przełożyć sesję zakończoną/anulowaną (przywraca CONFIRMED).',
  })
  reschedule(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RescheduleSessionDto,
  ) {
    return this.sessions.reschedule(user, id, dto);
  }

  @Patch(':id/confirm')
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Awaryjne potwierdzenie bez Stripe (tylko ADMIN)',
    description: 'Normalnie sesję potwierdza webhook Stripe po zadatku (FR-19).',
  })
  confirm(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.sessions.confirm(user, id);
  }

  @Patch(':id/complete')
  @Roles(Role.ARTIST, Role.ADMIN)
  @ApiOperation({ summary: 'Oznaczenie sesji jako zakończonej' })
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.sessions.complete(user, id);
  }

  @Patch(':id/reopen')
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Przywróć sesję zakończoną/anulowaną do CONFIRMED (tylko ADMIN)',
  })
  reopen(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.sessions.reopen(user, id);
  }

  @Post(':id/restore')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Przywróć sesję z archiwum soft-delete (tylko ADMIN)' })
  restoreFromArchive(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.sessions.restoreFromArchive(user, id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Usunięcie sesji: aktywna → archiwum; z archiwum → na zawsze',
  })
  @ApiQuery({
    name: 'mode',
    required: false,
    enum: ['archive', 'hard'],
    description: 'archive = soft-delete; hard = trwałe (tylko z archiwum)',
  })
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('mode') mode?: string,
  ) {
    const resolved = mode === 'archive' || mode === 'hard' ? mode : undefined;
    return this.sessions.remove(user, id, resolved);
  }
}
