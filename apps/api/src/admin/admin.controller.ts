import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/types';
import { PricingService } from '../pricing/pricing.service';
import { SessionsService } from '../sessions/sessions.service';
import { AdminArtistsService } from './admin-artists.service';
import { CreateArtistDto } from './dto/create-artist.dto';
import { UpdateArtistDto } from './dto/update-artist.dto';
import { UpdatePricingDto } from './dto/update-pricing.dto';

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly artists: AdminArtistsService,
    private readonly pricing: PricingService,
    private readonly sessions: SessionsService,
  ) {}

  @Get('artists')
  @ApiOperation({ summary: 'Lista artystów (wszyscy, FR-26)' })
  listArtists() {
    return this.artists.listAll();
  }

  @Post('artists')
  @ApiOperation({ summary: 'Utwórz konto artysty + profil (FR-26)' })
  createArtist(@Body() dto: CreateArtistDto) {
    return this.artists.create(dto);
  }

  @Patch('artists/:userId')
  @ApiOperation({ summary: 'Edycja profilu / aktywności artysty (FR-26)' })
  updateArtist(@Param('userId') userId: string, @Body() dto: UpdateArtistDto) {
    return this.artists.update(userId, dto);
  }

  @Get('pricing')
  @ApiOperation({ summary: 'Parametry kalkulatora (FR-27)' })
  getPricing() {
    return this.pricing.getPublicSettings();
  }

  @Put('pricing')
  @ApiOperation({ summary: 'Aktualizacja parametrów kalkulatora (FR-27)' })
  updatePricing(@Body() dto: UpdatePricingDto) {
    return this.pricing.updateSettings(dto);
  }

  @Get('calendar')
  @ApiOperation({ summary: 'Kalendarz sesji wszystkich artystów (FR-28)' })
  @ApiQuery({ name: 'from', required: true })
  @ApiQuery({ name: 'to', required: true })
  @ApiQuery({ name: 'artistId', required: false })
  calendar(
    @CurrentUser() user: AuthUser,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('artistId') artistId?: string,
  ) {
    return this.sessions.adminCalendar(user, from, to, artistId);
  }
}
