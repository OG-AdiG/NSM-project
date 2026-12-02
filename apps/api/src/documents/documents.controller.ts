import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  MaxFileSizeValidator,
  Param,
  ParseEnumPipe,
  ParseFilePipe,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Role, SessionDocumentType } from '@prisma/client';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthUser } from '../auth/types';
import { SESSION_DOCUMENT_FILE } from '../storage/document-limits';
import { DocumentsService } from './documents.service';

@ApiTags('documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get('documents/templates/:type')
  @Roles(Role.CLIENT, Role.ARTIST, Role.ADMIN)
  @ApiOperation({ summary: 'Pobierz wzór PDF dokumentu (FR-22/23)' })
  @ApiParam({ name: 'type', enum: SessionDocumentType })
  async template(
    @Param('type', new ParseEnumPipe(SessionDocumentType)) type: SessionDocumentType,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { file, fileName } = this.documents.getTemplateFile(type);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return file;
  }

  @Get('sessions/:sessionId/documents')
  @Roles(Role.CLIENT, Role.ARTIST, Role.ADMIN)
  @ApiOperation({ summary: 'Lista dokumentów sesji (FR-22/23)' })
  list(
    @CurrentUser() user: AuthUser,
    @Param('sessionId') sessionId: string,
  ) {
    return this.documents.listForSession(user, sessionId);
  }

  @Post('sessions/:sessionId/documents/:type/upload')
  @Roles(Role.CLIENT, Role.ADMIN)
  @ApiOperation({ summary: 'Upload podpisanego dokumentu (PDF/JPG/PNG)' })
  @ApiParam({ name: 'type', enum: SessionDocumentType })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: SESSION_DOCUMENT_FILE.maxBytes, files: 1 },
    }),
  )
  upload(
    @CurrentUser() user: AuthUser,
    @Param('sessionId') sessionId: string,
    @Param('type', new ParseEnumPipe(SessionDocumentType)) type: SessionDocumentType,
    @UploadedFile(
      new ParseFilePipe({
        validators: [new MaxFileSizeValidator({ maxSize: SESSION_DOCUMENT_FILE.maxBytes })],
        fileIsRequired: true,
        exceptionFactory: () =>
          new BadRequestException('Nieprawidłowy plik (sprawdź typ i rozmiar)'),
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.documents.upload(user, sessionId, type, file);
  }

  @Post('sessions/:sessionId/documents/:type/on-site')
  @Roles(Role.CLIENT, Role.ADMIN)
  @ApiOperation({ summary: 'Klient przyniesie podpisane dokumenty na miejscu' })
  @ApiParam({ name: 'type', enum: SessionDocumentType })
  markOnSite(
    @CurrentUser() user: AuthUser,
    @Param('sessionId') sessionId: string,
    @Param('type', new ParseEnumPipe(SessionDocumentType)) type: SessionDocumentType,
  ) {
    return this.documents.markOnSite(user, sessionId, type);
  }

  @Post('sessions/:sessionId/documents/:type/receive')
  @Roles(Role.ARTIST, Role.ADMIN)
  @ApiOperation({ summary: 'Oznaczenie odbioru dokumentów na miejscu' })
  @ApiParam({ name: 'type', enum: SessionDocumentType })
  markReceived(
    @CurrentUser() user: AuthUser,
    @Param('sessionId') sessionId: string,
    @Param('type', new ParseEnumPipe(SessionDocumentType)) type: SessionDocumentType,
  ) {
    return this.documents.markReceived(user, sessionId, type);
  }

  @Post('sessions/:sessionId/documents/:type/approve')
  @Roles(Role.ARTIST, Role.ADMIN)
  @ApiOperation({ summary: 'Akceptacja dokumentu wgranego online' })
  @ApiParam({ name: 'type', enum: SessionDocumentType })
  approve(
    @CurrentUser() user: AuthUser,
    @Param('sessionId') sessionId: string,
    @Param('type', new ParseEnumPipe(SessionDocumentType)) type: SessionDocumentType,
  ) {
    return this.documents.approve(user, sessionId, type);
  }

  @Post('sessions/:sessionId/documents/:type/reject')
  @Roles(Role.ARTIST, Role.ADMIN)
  @ApiOperation({ summary: 'Odrzucenie dokumentu wgranego online' })
  @ApiParam({ name: 'type', enum: SessionDocumentType })
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      properties: { reason: { type: 'string' } },
    },
  })
  reject(
    @CurrentUser() user: AuthUser,
    @Param('sessionId') sessionId: string,
    @Param('type', new ParseEnumPipe(SessionDocumentType)) type: SessionDocumentType,
    @Body() body?: { reason?: string },
  ) {
    return this.documents.reject(user, sessionId, type, body?.reason);
  }

  @Delete('sessions/:sessionId/documents/:type')
  @Roles(Role.CLIENT, Role.ADMIN)
  @ApiOperation({ summary: 'Wyczyść upload / status dokumentu (wraca do „brak”)' })
  @ApiParam({ name: 'type', enum: SessionDocumentType })
  clear(
    @CurrentUser() user: AuthUser,
    @Param('sessionId') sessionId: string,
    @Param('type', new ParseEnumPipe(SessionDocumentType)) type: SessionDocumentType,
  ) {
    return this.documents.clearUpload(user, sessionId, type);
  }
}
