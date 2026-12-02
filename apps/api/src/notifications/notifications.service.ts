import { Injectable, NotFoundException } from '@nestjs/common';
import {
  Role,
  SeenEntityKind,
  SessionDocumentStatus,
  SessionStatus,
  SubmissionStatus,
} from '@prisma/client';
import { AuthUser } from '../auth/types';
import { PrismaService } from '../prisma/prisma.service';

export type BadgeSummary = {
  submissions: {
    count: number;
    byId: Record<
      string,
      {
        unread: boolean;
        unreadCount: number;
        /** Akcja w zgłoszeniu / powiązana z rezerwacją — kropka w tabeli */
        actionRequired: boolean;
        reasons: string[];
      }
    >;
  };
  reservations: {
    count: number;
    byId: Record<
      string,
      {
        /** Nowa sesja — znika po wejściu w rezerwacje */
        unseen: boolean;
        /** Zaległe dokumenty / brak zakończenia / zadatek — zostaje do domknięcia */
        actionRequired: boolean;
        reasons: string[];
        submissionId?: string | null;
      }
    >;
  };
};

const DOCS_ACTIVE: SessionStatus[] = [
  SessionStatus.AWAITING_DEPOSIT,
  SessionStatus.CONFIRMED,
];

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(user: AuthUser): Promise<BadgeSummary> {
    const [submissions, reservations] = await Promise.all([
      this.submissionBadges(user),
      this.reservationBadges(user),
    ]);
    this.attachActionsToSubmissions(submissions, reservations);
    return { submissions, reservations };
  }

  async markSubmissionSeen(user: AuthUser, submissionId: string) {
    await this.assertCanAccessSubmission(user, submissionId);
    await this.upsertSeen(user.id, SeenEntityKind.SUBMISSION_THREAD, submissionId);
    return { ok: true };
  }

  async markSessionsSeen(user: AuthUser, sessionIds?: string[]) {
    const sessions = await this.accessibleSessions(user);
    const ids = sessionIds?.length
      ? sessions.filter((s) => sessionIds.includes(s.id)).map((s) => s.id)
      : sessions.map((s) => s.id);
    await Promise.all(
      ids.map((id) => this.upsertSeen(user.id, SeenEntityKind.SESSION, id)),
    );
    return { ok: true, count: ids.length };
  }

  private attachActionsToSubmissions(
    submissions: BadgeSummary['submissions'],
    reservations: BadgeSummary['reservations'],
  ) {
    const bump = (submissionId: string, reasons: string[]) => {
      if (!submissionId || reasons.length === 0) return;
      const existing = submissions.byId[submissionId] ?? {
        unread: false,
        unreadCount: 0,
        actionRequired: false,
        reasons: [] as string[],
      };
      submissions.byId[submissionId] = {
        ...existing,
        actionRequired: true,
        reasons: Array.from(new Set([...existing.reasons, ...reasons])),
      };
    };

    for (const [key, row] of Object.entries(reservations.byId)) {
      if (!row.actionRequired) continue;
      if (key.startsWith('book:')) {
        bump(key.slice('book:'.length), row.reasons);
        continue;
      }
      if (row.submissionId) bump(row.submissionId, row.reasons);
    }
  }

  private async upsertSeen(userId: string, kind: SeenEntityKind, entityId: string) {
    await this.prisma.userEntitySeen.upsert({
      where: {
        userId_kind_entityId: { userId, kind, entityId },
      },
      create: { userId, kind, entityId, seenAt: new Date() },
      update: { seenAt: new Date() },
    });
  }

  private async assertCanAccessSubmission(user: AuthUser, submissionId: string) {
    const row = await this.prisma.submission.findFirst({
      where: { id: submissionId, deletedAt: null },
      select: { clientId: true, preferredArtistId: true },
    });
    if (!row) throw new NotFoundException('Nie znaleziono zgłoszenia');
    if (user.role === Role.ADMIN) return;
    if (user.role === Role.CLIENT && row.clientId === user.id) return;
    if (user.role === Role.ARTIST && row.preferredArtistId === user.id) return;
    throw new NotFoundException('Nie znaleziono zgłoszenia');
  }

  private async submissionBadges(user: AuthUser) {
    const where =
      user.role === Role.ADMIN
        ? { deletedAt: null }
        : user.role === Role.ARTIST
          ? { deletedAt: null, preferredArtistId: user.id }
          : { deletedAt: null, clientId: user.id };

    const rows = await this.prisma.submission.findMany({
      where,
      select: {
        id: true,
        status: true,
        messages: {
          select: { authorId: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 30,
        },
      },
    });

    const seen = await this.prisma.userEntitySeen.findMany({
      where: {
        userId: user.id,
        kind: SeenEntityKind.SUBMISSION_THREAD,
        entityId: { in: rows.map((r) => r.id) },
      },
    });
    const seenAt = new Map<string, number>(
      seen.map((s) => [s.entityId, s.seenAt.getTime()]),
    );

    const byId: BadgeSummary['submissions']['byId'] = {};
    let count = 0;
    for (const row of rows) {
      const cursor = seenAt.get(row.id) ?? 0;
      const unreadCount = row.messages.filter(
        (m) => m.authorId !== user.id && m.createdAt.getTime() > cursor,
      ).length;
      const reasons: string[] = [];

      // Klient: wycena czeka na akceptację
      if (
        (user.role === Role.CLIENT || user.role === Role.ADMIN) &&
        row.status === SubmissionStatus.QUOTED
      ) {
        reasons.push('accept_quote');
      }

      const unread = unreadCount > 0;
      const actionRequired = reasons.length > 0;
      if (!unread && !actionRequired) continue;

      byId[row.id] = {
        unread,
        unreadCount,
        actionRequired,
        reasons,
      };
      // Nav Zgłoszenia: nieprzeczytane + akceptacja wyceny
      if (unread || reasons.includes('accept_quote')) count += 1;
    }
    return { count, byId };
  }

  private async accessibleSessions(user: AuthUser) {
    const where =
      user.role === Role.ADMIN
        ? { deletedAt: null, status: { not: SessionStatus.CANCELLED } }
        : user.role === Role.ARTIST
          ? { deletedAt: null, artistId: user.id, status: { not: SessionStatus.CANCELLED } }
          : { deletedAt: null, clientId: user.id, status: { not: SessionStatus.CANCELLED } };

    return this.prisma.tattooSession.findMany({
      where,
      select: {
        id: true,
        createdAt: true,
        startsAt: true,
        endsAt: true,
        status: true,
        artistId: true,
        clientId: true,
        submissionId: true,
        sessionIndex: true,
        documents: { select: { status: true } },
        deposits: {
          where: { status: 'PENDING' },
          select: { id: true, expiresAt: true },
          take: 1,
        },
      },
      orderBy: [{ sessionIndex: 'asc' }, { createdAt: 'asc' }],
    });
  }

  private async reservationBadges(user: AuthUser) {
    const sessions = await this.accessibleSessions(user);
    const seen = await this.prisma.userEntitySeen.findMany({
      where: {
        userId: user.id,
        kind: SeenEntityKind.SESSION,
        entityId: { in: sessions.map((s) => s.id) },
      },
    });
    const seenAt = new Map<string, number>(
      seen.map((s) => [s.entityId, s.seenAt.getTime()]),
    );
    const now = Date.now();

    const byId: BadgeSummary['reservations']['byId'] = {};
    let count = 0;

    // Host dokumentów tylko wśród sesji aktywnych pod dokumenty (nie anulowane / completed)
    const docsEligible = sessions.filter((s) => DOCS_ACTIVE.includes(s.status));
    const docsHostBySubmission = new Map<string, string>();
    for (const s of docsEligible) {
      if (!s.submissionId || docsHostBySubmission.has(s.submissionId)) continue;
      if (s.documents.length > 0) docsHostBySubmission.set(s.submissionId, s.id);
    }
    for (const s of docsEligible) {
      if (!s.submissionId || docsHostBySubmission.has(s.submissionId)) continue;
      docsHostBySubmission.set(s.submissionId, s.id);
    }

    // Klient: zaakceptowana wycena bez aktywnej (nieanulowanej) sesji = trzeba umówić termin
    if (user.role === Role.CLIENT || user.role === Role.ADMIN) {
      const pendingBook = await this.prisma.submission.findMany({
        where: {
          deletedAt: null,
          status: SubmissionStatus.ACCEPTED,
          ...(user.role === Role.CLIENT ? { clientId: user.id } : {}),
          sessions: {
            none: { deletedAt: null, status: { not: SessionStatus.CANCELLED } },
          },
        },
        select: { id: true },
      });
      for (const sub of pendingBook) {
        const key = `book:${sub.id}`;
        byId[key] = {
          unseen: false,
          actionRequired: true,
          reasons: ['book'],
          submissionId: sub.id,
        };
        count += 1;
      }
    }

    for (const s of sessions) {
      const cursor = seenAt.get(s.id);
      const unseen = cursor == null || s.createdAt.getTime() > cursor;
      const reasons: string[] = [];

      const activeForDocs = DOCS_ACTIVE.includes(s.status);
      const isDocsHost =
        activeForDocs &&
        (!s.submissionId || docsHostBySubmission.get(s.submissionId) === s.id);
      const hostDocs = isDocsHost
        ? s.documents
        : s.submissionId
          ? sessions.find((x) => x.id === docsHostBySubmission.get(s.submissionId!))
              ?.documents ?? []
          : [];

      // Dokumenty tylko gdy jest aktywna sesja projektu (nie wiszą po anulowaniu / samym completed)
      if (isDocsHost && activeForDocs) {
        const needsClientDocs =
          hostDocs.length === 0 ||
          hostDocs.some(
            (d) =>
              d.status === SessionDocumentStatus.MISSING ||
              d.status === SessionDocumentStatus.REJECTED,
          );
        const pendingReview = hostDocs.some(
          (d) => d.status === SessionDocumentStatus.UPLOADED,
        );
        const onSiteDocs = hostDocs.some((d) => d.status === SessionDocumentStatus.ON_SITE);

        if (user.role === Role.CLIENT || user.role === Role.ADMIN) {
          if (needsClientDocs) reasons.push('docs');
        }
        if (user.role === Role.ARTIST || user.role === Role.ADMIN) {
          if (pendingReview) reasons.push('docs_review');
          if (onSiteDocs) reasons.push('docs_receive');
        }
      }

      if (user.role === Role.CLIENT || user.role === Role.ADMIN) {
        if (
          s.status === SessionStatus.AWAITING_DEPOSIT &&
          s.deposits.some((d) => d.expiresAt.getTime() > now)
        ) {
          reasons.push('deposit');
        }
      }

      if (user.role === Role.ARTIST || user.role === Role.ADMIN) {
        if (s.status === SessionStatus.CONFIRMED && s.endsAt.getTime() < now) {
          reasons.push('complete');
        }
      }

      const actionRequired = reasons.length > 0;
      if (!unseen && !actionRequired) continue;

      byId[s.id] = {
        unseen,
        actionRequired,
        reasons,
        submissionId: s.submissionId,
      };
      count += 1;
    }

    return { count, byId };
  }
}
