import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';

export class RescheduleSessionDto {
  @ApiProperty({ example: '2026-12-12T10:00:00.000Z' })
  @IsDateString()
  startsAt!: string;

  @ApiProperty({ example: '2026-12-12T12:00:00.000Z' })
  @IsDateString()
  endsAt!: string;
}
