import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { EstimatePriceDto } from './dto/estimate-price.dto';
import { PricingService } from './pricing.service';

@ApiTags('pricing')
@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Publiczne parametry kalkulatora (FR-27)' })
  settings() {
    return this.pricing.getPublicSettings();
  }

  @Post('estimate')
  @ApiOperation({ summary: 'Kalkulator widełek cenowych (FR-09, publiczny)' })
  estimate(@Body() dto: EstimatePriceDto) {
    return this.pricing.estimate(dto);
  }
}
