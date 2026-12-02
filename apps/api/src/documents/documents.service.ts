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
import { postSubmissionSystemEvents } from '../common/submission-system-events';
import { PrismaService } from '../prisma/prisma.service';
import {
  SESSION_DOCUMENT_FILE,
  SESSION_DOCUMENT_TEMPLATE_VERSIONS,
  SESSION_DOCUMENT_TYPE_LABELS,
} from '../storage/document-limits';
import { StorageService } from '../storage/storage.service';

const DOC_DONE: SessionDocumentStatus[] = [
  SessionDocumentStatus.APPROVED,
  SessionDocumentStatus.RECEIVED_ON_SITE,
];

const ALL_TYPES: SessionDocumentType[] = [
  SessionDocumentType.CONSENT,
  SessionDocumentType.HEALTH_QUESTIONNAIRE,
];

const DOCS_ACTIVE: SessionStatus[] = [
  SessionStatus.AWAITING_DEPOSIT,
  SessionStatus.CONFIRMED,
];

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Dokumenty są raz na projekt (submission). Host = najwcześniejsza sesja projektu
   * (albo ta, która już ma sloty dokumentów).
   */
  async resolveDocumentHostSessionId(sessionId: string): Promise<{
    hostSessionId: string;
    submissionId: string | null;
    artistId: string;
    clientId: string;
  }> {
    const session = await this.prisma.tattooSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('Nie znaleziono sesji');

    if (!session.submissionId) {
      return {
        hostSessionId: session.id,
        submissionId: null,
        artistId: session.artistId,
        clientId: session.clientId,
      };
    }

    const withDocs = await this.prisma.tattooSession.findFirst({
      where: {
        submissionId: session.submissionId,
        deletedAt: null,
        status: { not: SessionStatus.CANCELLED },
        documents: { some: {} },
      },
      orderBy: [{ sessionIndex: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, artistId: true, clientId: true },
    });
    if (withDocs) {
      return {
        hostSessionId: withDocs.id,
        submissionId: session.submissionId,
        artistId: withDocs.artistId,
        clientId: withDocs.clientId,
      };
    }

    const first = await this.prisma.tattooSession.findFirst({
      where: {
        submissionId: session.submissionId,
        deletedAt: null,
        status: { not: SessionStatus.CANCELLED },
      },
      orderBy: [{ sessionIndex: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, artistId: true, clientId: true },
    });

    return {
      hostSessionId: first?.id ?? session.id,
      submissionId: session.submissionId,
      artistId: first?.artistId ?? session.artistId,
      clientId: first?.clientId ?? session.clientId,
    };
  }

  async listForSession(user: AuthUser, sessionId: string) {
    const session = await this.requireSessionAccess(user, sessionId);
    const host = await this.resolveDocumentHostSessionId(session.id);
    await this.ensureSlots(host.hostSessionId);
    const docs = await this.prisma.sessionDocument.findMany({
      where: { sessionId: host.hostSessionId },
      orderBy: { type: 'asc' },
    });
    return Promise.all(docs.map((d) => this.toDto(user, host.artistId, host.clientId, d)));
  }

  async summaryForSession(user: AuthUser, sessionId: string, artistId: string, clientId: string) {
    const host = await this.resolveDocumentHostSessionId(sessionId);
    await this.ensureSlots(host.hostSessionId);
    const docs = await this.prisma.sessionDocument.findMany({
      where: { sessionId: host.hostSessionId },
      orderBy: { type: 'asc' },
    });
    const mapped = await Promise.all(
      docs.map((d) => this.toDto(user, host.artistId || artistId, host.clientId || clientId, d, true)),
    );
    const incomplete = mapped.filter((d) => !DOC_DONE.includes(d.status as SessionDocumentStatus));
    return {
      documents: mapped,
      documentsMissingCount: incomplete.length,
      documentsComplete: incomplete.length === 0 && mapped.length > 0,
      documentsOwnerSessionId: host.hostSessionId,
      documentsScope: host.submissionId ? ('project' as const) : ('session' as const),
      showDocumentsPanel: sessionId === host.hostSessionId,
    };
  }

  async markOnSite(user: AuthUser, sessionId: string, type: SessionDocumentType) {
    const session = await this.requireSessionAccess(user, sessionId);
    this.assertClientCanEdit(user, session.clientId);
    await this.assertDocsEditable(session);

    const host = await this.resolveDocumentHostSessionId(session.id);
    await this.ensureSlots(host.hostSessionId);
    const doc = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId: host.hostSessionId, type } },
    });
    if (!doc) throw new NotFoundException('Nie znaleziono dokumentu');
    if (
      doc.status === SessionDocumentStatus.APPROVED ||
      doc.status === SessionDocumentStatus.RECEIVED_ON_SITE
    ) {
      throw new BadRequestException('Dokument jest już zaakceptowany');
    }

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

    const label = SESSION_DOCUMENT_TYPE_LABELS[type] ?? type;
    await postSubmissionSystemEvents(this.prisma, host.submissionId, user.id, [
      `Klient oznaczył dokument do podpisania w studiu: ${label}.`,
    ]);

    return this.toDto(user, host.artistId, host.clientId, updated);
  }

  async markReceived(user: AuthUser, sessionId: string, type: SessionDocumentType) {
    const session = await this.requireSessionAccess(user, sessionId);
    this.assertStaffCanReceive(user, session.artistId);

    const host = await this.resolveDocumentHostSessionId(session.id);
    await this.ensureSlots(host.hostSessionId);
    const doc = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId: host.hostSessionId, type } },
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

    const label = SESSION_DOCUMENT_TYPE_LABELS[type] ?? type;
    await postSubmissionSystemEvents(this.prisma, host.submissionId, user.id, [
      `Artysta potwierdził odbiór dokumentu w studiu: ${label}.`,
    ]);

    return this.toDto(user, host.artistId, host.clientId, updated);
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
    await this.assertDocsEditable(session);

    const allowed = SESSION_DOCUMENT_FILE.allowedMimeTypes as readonly string[];
    if (!allowed.includes(file.mimetype)) {
      throw new BadRequestException('Dozwolone pliki: PDF, JPEG, PNG');
    }
    if (file.size > SESSION_DOCUMENT_FILE.maxBytes) {
      throw new BadRequestException(
        `Plik jest za duży (max ${Math.round(SESSION_DOCUMENT_FILE.maxBytes / (1024 * 1024))} MB)`,
      );
    }

    const host = await this.resolveDocumentHostSessionId(session.id);
    await this.ensureSlots(host.hostSessionId);
    const existing = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId: host.hostSessionId, type } },
    });
    if (!existing) throw new NotFoundException('Nie znaleziono dokumentu');
    if (
      existing.status === SessionDocumentStatus.APPROVED ||
      existing.status === SessionDocumentStatus.RECEIVED_ON_SITE
    ) {
      throw new BadRequestException(
        'Dokument jest już zaakceptowany — zresetuj go, jeśli chcesz wgrać nowy plik',
      );
    }

    const objectKey = this.storage.buildSessionDocumentKey(
      host.hostSessionId,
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

    const label = SESSION_DOCUMENT_TYPE_LABELS[type] ?? type;
    await postSubmissionSystemEvents(this.prisma, host.submissionId, user.id, [
      `Klient przesłał dokument online: ${label}.`,
      'Artysta powinien zaakceptować albo odrzucić plik w Rezerwacjach.',
    ]);

    return this.toDto(user, host.artistId, host.clientId, updated);
  }

  /** Artysta akceptuje dokument wgrany online */
  async approve(user: AuthUser, sessionId: string, type: SessionDocumentType) {
    const session = await this.requireSessionAccess(user, sessionId);
    this.assertStaffCanReceive(user, session.artistId);

    const host = await this.resolveDocumentHostSessionId(session.id);
    await this.ensureSlots(host.hostSessionId);
    const doc = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId: host.hostSessionId, type } },
    });
    if (!doc) throw new NotFoundException('Nie znaleziono dokumentu');
    if (doc.status !== SessionDocumentStatus.UPLOADED) {
      throw new BadRequestException('Można zaakceptować tylko dokument oczekujący na weryfikację');
    }

    const updated = await this.prisma.sessionDocument.update({
      where: { id: doc.id },
      data: {
        status: SessionDocumentStatus.APPROVED,
        receivedAt: new Date(),
        receivedById: user.id,
      },
    });

    const label = SESSION_DOCUMENT_TYPE_LABELS[type] ?? type;
    await postSubmissionSystemEvents(this.prisma, host.submissionId, user.id, [
      `Artysta zaakceptował dokument: ${label}.`,
    ]);

    return this.toDto(user, host.artistId, host.clientId, updated);
  }

  /** Artysta odrzuca dokument online — klient musi wgrać ponownie */
  async reject(user: AuthUser, sessionId: string, type: SessionDocumentType, reason?: string) {
    const session = await this.requireSessionAccess(user, sessionId);
    this.assertStaffCanReceive(user, session.artistId);

    const host = await this.resolveDocumentHostSessionId(session.id);
    await this.ensureSlots(host.hostSessionId);
    const doc = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId: host.hostSessionId, type } },
    });
    if (!doc) throw new NotFoundException('Nie znaleziono dokumentu');
    if (doc.status !== SessionDocumentStatus.UPLOADED) {
      throw new BadRequestException('Można odrzucić tylko dokument oczekujący na weryfikację');
    }

    const updated = await this.prisma.sessionDocument.update({
      where: { id: doc.id },
      data: {
        status: SessionDocumentStatus.REJECTED,
        receivedAt: new Date(),
        receivedById: user.id,
      },
    });

    const label = SESSION_DOCUMENT_TYPE_LABELS[type] ?? type;
    const note = reason?.trim();
    const events = [`Artysta odrzucił dokument: ${label}.`];
    if (note) events.push(`Powód: ${note}`);
    events.push('Wgraj poprawiony plik w Rezerwacjach.');
    await postSubmissionSystemEvents(this.prisma, host.submissionId, user.id, events);

    return this.toDto(user, host.artistId, host.clientId, updated);
  }

  async clearUpload(user: AuthUser, sessionId: string, type: SessionDocumentType) {
    const session = await this.requireSessionAccess(user, sessionId);
    this.assertClientCanEdit(user, session.clientId);
    await this.assertDocsEditable(session);

    const host = await this.resolveDocumentHostSessionId(session.id);
    const doc = await this.prisma.sessionDocument.findUnique({
      where: { sessionId_type: { sessionId: host.hostSessionId, type } },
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
    return this.toDto(user, host.artistId, host.clientId, updated);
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

  private async assertDocsEditable(session: {
    id: string;
    submissionId: string | null;
    status: SessionStatus;
  }) {
    if (!session.submissionId) {
      if (
        session.status === SessionStatus.CANCELLED ||
        session.status === SessionStatus.COMPLETED ||
        session.status === SessionStatus.NO_SHOW
      ) {
        throw new BadRequestException('Dla tej sesji nie można już zmieniać dokumentów');
      }
      return;
    }
    const active = await this.prisma.tattooSession.count({
      where: {
        submissionId: session.submissionId,
        deletedAt: null,
        status: { in: DOCS_ACTIVE },
      },
    });
    if (active === 0) {
      throw new BadRequestException('Dokumenty projektu są już zamknięte');
    }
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

  private canViewFile(
    user: AuthUser,
    type: SessionDocumentType,
    artistId: string,
    clientId: string,
  ) {
    if (user.role === Role.ADMIN) return true;
    if (user.role === Role.ARTIST && user.id === artistId) return true;
    if (user.role === Role.CLIENT && user.id === clientId) {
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
    const fileStatuses: SessionDocumentStatus[] = [
      SessionDocumentStatus.UPLOADED,
      SessionDocumentStatus.APPROVED,
      SessionDocumentStatus.REJECTED,
    ];
    if (
      withUrl &&
      doc.objectKey &&
      fileStatuses.includes(doc.status) &&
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
