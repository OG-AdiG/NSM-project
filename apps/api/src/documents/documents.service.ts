import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  StreamableFile,
} from '@nestjs/common';
import {
  Role,
  SessionDocumentStatus,
  SessionDocumentType,
  SessionStatus,
} from '@prisma/client';
import { createReadStream, existsSync } from 'fs';
import { join } from 'path';
import { AuthUser } from '../auth/types';
import { PrismaService } from '../prisma/prisma.service';
import {
  SESSION_DOCUMENT_FILE,
  SESSION_DOCUMENT_TEMPLATE_VERSIONS,
} from '../storage/document-limits';
import { StorageService } from '../storage/storage.service';

const ALL_TYPES: SessionDocumentType[] = [
  SessionDocumentType.CONSENT,
  SessionDocumentType.HEALTH_QUESTIONNAIRE,
];

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async listForSession(user: AuthUser, sessionId: string) {
    const session = await this.requireSessionAccess(user, sessionId);
    await this.ensureSlots(sessionId);
    const docs = await this.prisma.sessionDocument.findMany({
      where: { sessionId },
      orderBy: { type: 'asc' },
    });
    return Promise.all(docs.map((d) => this.toDto(user, session.artistId, session.clientId, d)));
  }

  async summaryForSession(user: AuthUser, sessionId: string, artistId: string, clientId: string) {
    await this.ensureSlots(sessionId);
    const docs = await this.prisma.sessionDocument.findMany({
      where: { sessionId },
      orderBy: { type: 'asc' },
    });
    const mapped = await Promise.all(
      docs.map((d) => this.toDto(user, artistId, clientId, d, true)),
    );
    const missing = mapped.filter((d) => d.status === SessionDocumentStatus.MISSING).length;
    return {
      documents: mapped,
      documentsMissingCount: missing,
      documentsComplete: missing === 0,
    };
  }

  async markOnSite(user: AuthUser, sessionId: string, type: SessionDocumentType) {
    const session = await this.requireSessionAccess(user, sessionId);
    this.assertClientCanEdit(user, session.clientId);
    this.assertSessionEditable(session.status);

    await this.ensureSlots(sessionId);
    const doc = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId, type } },
    });
    if (!doc) throw new NotFoundException('Nie znaleziono dokumentu');

    if (doc.objectKey) {
      try {
        await this.storage.deleteObject(doc.objectKey);
      } catch {
        // ignore
      }
    }

    const updated = await this.prisma.sessionDocument.update({
      where: { id: doc.id },
      data: {
        status: SessionDocumentStatus.ON_SITE,
        templateVersion: SESSION_DOCUMENT_TEMPLATE_VERSIONS[type],
        objectKey: null,
        fileName: null,
        mimeType: null,
        sizeBytes: null,
        uploadedAt: null,
        uploadedById: user.id,
        receivedAt: null,
        receivedById: null,
      },
    });
    return this.toDto(user, session.artistId, session.clientId, updated);
  }

  async markReceived(user: AuthUser, sessionId: string, type: SessionDocumentType) {
    const session = await this.requireSessionAccess(user, sessionId);
    this.assertStaffCanReceive(user, session.artistId);

    await this.ensureSlots(sessionId);
    const doc = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId, type } },
    });
    if (!doc) throw new NotFoundException('Nie znaleziono dokumentu');
    if (
      doc.status !== SessionDocumentStatus.ON_SITE &&
      doc.status !== SessionDocumentStatus.RECEIVED_ON_SITE
    ) {
      throw new BadRequestException(
        'Można oznaczyć odebranie tylko dla dokumentów „na miejscu”',
      );
    }

    const updated = await this.prisma.sessionDocument.update({
      where: { id: doc.id },
      data: {
        status: SessionDocumentStatus.RECEIVED_ON_SITE,
        receivedAt: new Date(),
        receivedById: user.id,
      },
    });
    return this.toDto(user, session.artistId, session.clientId, updated);
  }

  async upload(
    user: AuthUser,
    sessionId: string,
    type: SessionDocumentType,
    file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new BadRequestException('Nie przesłano pliku');

    const session = await this.requireSessionAccess(user, sessionId);
    this.assertClientCanEdit(user, session.clientId);
    this.assertSessionEditable(session.status);

    const allowed = SESSION_DOCUMENT_FILE.allowedMimeTypes as readonly string[];
    if (!allowed.includes(file.mimetype)) {
      throw new BadRequestException('Dozwolone pliki: PDF, JPEG, PNG');
    }
    if (file.size > SESSION_DOCUMENT_FILE.maxBytes) {
      throw new BadRequestException(
        `Plik jest za duży (max ${Math.round(SESSION_DOCUMENT_FILE.maxBytes / (1024 * 1024))} MB)`,
      );
    }

    await this.ensureSlots(sessionId);
    const existing = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId, type } },
    });
    if (!existing) throw new NotFoundException('Nie znaleziono dokumentu');

    const objectKey = this.storage.buildSessionDocumentKey(
      sessionId,
      type,
      file.originalname || `${type.toLowerCase()}.pdf`,
    );
    try {
      await this.storage.uploadObject(objectKey, file.buffer, file.mimetype);
    } catch {
      throw new ServiceUnavailableException(
        'Nie udało się zapisać pliku w magazynie (MinIO). Sprawdź, czy usługa działa.',
      );
    }

    if (existing.objectKey && existing.objectKey !== objectKey) {
      try {
        await this.storage.deleteObject(existing.objectKey);
      } catch {
        // ignore
      }
    }

    const updated = await this.prisma.sessionDocument.update({
      where: { id: existing.id },
      data: {
        status: SessionDocumentStatus.UPLOADED,
        templateVersion: SESSION_DOCUMENT_TEMPLATE_VERSIONS[type],
        objectKey,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        uploadedAt: new Date(),
        uploadedById: user.id,
        receivedAt: null,
        receivedById: null,
      },
    });
    return this.toDto(user, session.artistId, session.clientId, updated);
  }

  async clearUpload(user: AuthUser, sessionId: string, type: SessionDocumentType) {
    const session = await this.requireSessionAccess(user, sessionId);
    this.assertClientCanEdit(user, session.clientId);
    this.assertSessionEditable(session.status);

    const doc = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId, type } },
    });
    if (!doc) throw new NotFoundException('Nie znaleziono dokumentu');

    if (doc.objectKey) {
      try {
        await this.storage.deleteObject(doc.objectKey);
      } catch {
        // ignore
      }
    }

    const updated = await this.prisma.sessionDocument.update({
      where: { id: doc.id },
      data: {
        status: SessionDocumentStatus.MISSING,
        objectKey: null,
        fileName: null,
        mimeType: null,
        sizeBytes: null,
        uploadedAt: null,
        uploadedById: null,
        receivedAt: null,
        receivedById: null,
      },
    });
    return this.toDto(user, session.artistId, session.clientId, updated);
  }

  getTemplateFile(type: SessionDocumentType): { file: StreamableFile; fileName: string } {
    const version = SESSION_DOCUMENT_TEMPLATE_VERSIONS[type];
    const fileName = `${version}.pdf`;
    const candidates = [
      join(process.cwd(), 'assets', 'document-templates', fileName),
      join(process.cwd(), 'apps', 'api', 'assets', 'document-templates', fileName),
      join(__dirname, '..', 'assets', 'document-templates', fileName),
      join(__dirname, '..', '..', 'assets', 'document-templates', fileName),
    ];
    const path = candidates.find((p) => existsSync(p));
    if (!path) {
      throw new NotFoundException('Nie znaleziono wzoru dokumentu');
    }
    return {
      file: new StreamableFile(createReadStream(path), {
        type: 'application/pdf',
        disposition: `attachment; filename="${fileName}"`,
      }),
      fileName,
    };
  }

  private async ensureSlots(sessionId: string) {
    await this.prisma.sessionDocument.createMany({
      data: ALL_TYPES.map((type) => ({
        sessionId,
        type,
        status: SessionDocumentStatus.MISSING,
        templateVersion: SESSION_DOCUMENT_TEMPLATE_VERSIONS[type],
      })),
      skipDuplicates: true,
    });
  }

  private async requireSessionAccess(user: AuthUser, sessionId: string) {
    const session = await this.prisma.tattooSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('Nie znaleziono sesji');
    this.assertCanView(user, session.clientId, session.artistId);
    return session;
  }

  private assertCanView(user: AuthUser, clientId: string, artistId: string) {
    if (user.role === Role.ADMIN) return;
    if (user.role === Role.CLIENT && user.id === clientId) return;
    if (user.role === Role.ARTIST && user.id === artistId) return;
    throw new ForbiddenException('Brak dostępu do dokumentów sesji');
  }

  private assertClientCanEdit(user: AuthUser, clientId: string) {
    if (user.role === Role.ADMIN) return;
    if (user.role === Role.CLIENT && user.id === clientId) return;
    throw new ForbiddenException('Tylko klient (lub admin) może przesłać dokumenty');
  }

  private assertStaffCanReceive(user: AuthUser, artistId: string) {
    if (user.role === Role.ADMIN) return;
    if (user.role === Role.ARTIST && user.id === artistId) return;
    throw new ForbiddenException('Tylko artysta sesji lub admin może oznaczyć odbiór');
  }

  private assertSessionEditable(status: SessionStatus) {
    if (
      status === SessionStatus.CANCELLED ||
      status === SessionStatus.COMPLETED ||
      status === SessionStatus.NO_SHOW
    ) {
      throw new BadRequestException('Dla tej sesji nie można już zmieniać dokumentów');
    }
  }

  /** Ankieta zdrowotna: podgląd pliku tylko artysta sesji + admin (+ klient własnego uploadu) */
  private canViewFile(
    user: AuthUser,
    type: SessionDocumentType,
    artistId: string,
    clientId: string,
  ) {
    if (user.role === Role.ADMIN) return true;
    if (user.role === Role.ARTIST && user.id === artistId) return true;
    if (user.role === Role.CLIENT && user.id === clientId) {
      // Klient widzi swój upload; ankieta też (własne dane)
      return true;
    }
    if (type === SessionDocumentType.HEALTH_QUESTIONNAIRE) {
      return false;
    }
    return false;
  }

  private async toDto(
    user: AuthUser,
    artistId: string,
    clientId: string,
    doc: {
      id: string;
      sessionId: string;
      type: SessionDocumentType;
      status: SessionDocumentStatus;
      templateVersion: string | null;
      objectKey: string | null;
      fileName: string | null;
      mimeType: string | null;
      sizeBytes: number | null;
      uploadedAt: Date | null;
      uploadedById: string | null;
      receivedAt: Date | null;
      receivedById: string | null;
      createdAt: Date;
      updatedAt: Date;
    },
    withUrl = true,
  ) {
    let url: string | null = null;
    if (
      withUrl &&
      doc.objectKey &&
      doc.status === SessionDocumentStatus.UPLOADED &&
      this.canViewFile(user, doc.type, artistId, clientId)
    ) {
      url = await this.storage.getSignedGetUrl(doc.objectKey);
    }

    return {
      id: doc.id,
      sessionId: doc.sessionId,
      type: doc.type,
      status: doc.status,
      templateVersion: doc.templateVersion,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      uploadedAt: doc.uploadedAt?.toISOString() ?? null,
      receivedAt: doc.receivedAt?.toISOString() ?? null,
      url,
      templateUrl: `/documents/templates/${doc.type}`,
    };
  }
}
