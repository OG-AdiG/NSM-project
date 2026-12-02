import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MailModule } from '../mail/mail.module';
import { PricingModule } from '../pricing/pricing.module';
import { SessionsModule } from '../sessions/sessions.module';
import { AdminArtistsService } from './admin-artists.service';
import { AdminController } from './admin.controller';

@Module({
  imports: [AuthModule, MailModule, PricingModule, SessionsModule],
  controllers: [AdminController],
  providers: [AdminArtistsService],
})
export class AdminModule {}
