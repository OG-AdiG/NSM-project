import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateMessageDto {
  @ApiPropertyOptional({
    example: 'Propozycja projektu — daj znać, czy OK.',
    description: 'Tekst opcjonalny, gdy są załączniki zdjęć',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value : value == null ? '' : String(value)))
  @IsString()
  @MaxLength(4000)
  body?: string;
}
