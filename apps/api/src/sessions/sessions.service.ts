import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Role, SessionStatus, SubmissionStatus } from '@prisma/client';
import { AuthUser } from '../auth/types';
import { DocumentsService } from '../documents/documents.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSessionDto } from './dto/create-session.dto';
import { RescheduleSessionDto } from './dto/reschedule-session.dto';
import {
  DEFAULT_SESSION_CHANGE_MIN_HOURS,
  isWithinSessionChangeWindow,
} from './session-change-policy';

const sessionInclude = {
  artist: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      artistProfile: { select: { displayName: true } },
    },
  },
  client: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
  submission: {
    select: {
      id: true,
      status: true,
      sessionCount: true,
      style: true,
      bodyPart: true,
      finalPricePln: true,
    },
  },
  deposits: {
    orderBy: { createdAt: 'desc' as const },
    take: 3,
  },
} as const;

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly documents: DocumentsService,
    private readonly config: ConfigService,
  ) {}

  private changeMinHours(): number {
    const raw = Number(this.config.get<string>('SESSION_CHANGE_MIN_HOURS'));
    if (Number.isFinite(raw) && raw >= 0) return raw;
    return DEFAULT_SESSION_CHANGE_MIN_HOURS;
  }

  /**
   * FR-17: klient w oknie (lub AWAITING_DEPOSIT); ARTIST sesji / ADMIN zawsze.
   * Poza oknem klient dostaje twardy blok.
   */
  private canClientChangeOrCancel(
    status: SessionStatus,
    startsAt: Date,
    minHours: number,
  ): boolean {
    if (status === SessionStatus.AWAITING_DEPOSIT) return true;
    if (status !== SessionStatus.CONFIRMED) return false;
    return isWithinSessionChangeWindow(startsAt, minHours);
  }

  private policyFlags(
    user: AuthUser,
    row: { status: SessionStatus; startsAt: Date; clientId: string; artistId: string },
  ) {
    const minHours = this.changeMinHours();
    const active =
      row.status === SessionStatus.AWAITING_DEPOSIT ||
      row.status === SessionStatus.CONFIRMED;
    const staffBypass =
      user.role === Role.ADMIN ||
      (user.role === Role.ARTIST && user.id === row.artistId);
    const clientOk =
      user.role === Role.CLIENT &&
      user.id === row.clientId &&
      this.canClientChangeOrCancel(row.status, row.startsAt, minHours);
    const allowed = active && (staffBypass || clientOk);
    const deadlineMs = row.startsAt.getTime() - minHours * 60 * 60 * 1000;

    return {
      changeWindowHours: minHours,
      changeDeadlineAt: new Date(deadlineMs).toISOString(),
      canCancel: allowed,
      canReschedule: allowed,
    };
  }

  private enrichSession<
    T extends {
      deposits?: Array<{
        status: string;
        amountPln: number;
        expiresAt: Date;
        paidAt: Date | null;
      }>;
      status: SessionStatus;
      clientId: string;
      artistId: string;
      startsAt: Date;
    },
  >(user: AuthUser, row: T) {
    const pending = row.deposits?.find((d) => d.status === 'PENDING');
    const paid = row.deposits?.find((d) => d.status === 'PAID');
    const deposit = pending ?? paid ?? row.deposits?.[0] ?? null;
    const canPayDeposit =
      row.status === SessionStatus.AWAITING_DEPOSIT &&
      (!pending || pending.expiresAt.getTime() > Date.now()) &&
      (user.role === Role.CLIENT ? user.id === row.clientId : user.role === Role.ADMIN);

    return {
      ...row,
      canPayDeposit,
      depositAmountPln: deposit?.amountPln ?? null,
      depositExpiresAt: pending?.expiresAt?.toISOString() ?? null,
      depositStatus: deposit?.status ?? null,
      depositPaidAt: paid?.paidAt?.toISOString() ?? null,
      ...this.policyFlags(user, row),
    };
  }

  private async enrichWithDocuments<
    T extends {
      id: string;
      artistId: string;
      clientId: string;
      startsAt: Date;
      deposits?: Array<{ status: string; amountPln: number; expiresAt: Date; paidAt: Date | null }>;
      status: SessionStatus;
    },
  >(user: AuthUser, row: T) {
    const base = this.enrichSession(user, row);
    const docs = await this.documents.summaryForSession(
      user,
      row.id,
      row.artistId,
      row.clientId,
    );
    return { ...base, ...docs };
  }

  private assertCanChangeOrCancel(
    user: AuthUser,
    row: { status: SessionStatus; startsAt: Date; clientId: string; artistId: string },
    actionLabel: string,
  ) {
    this.assertCanView(user, row.clientId, row.artistId);
    const flags = this.policyFlags(user, row);
    if (flags.canCancel) return;

    if (
      row.status === SessionStatus.CANCELLED ||
      row.status === SessionStatus.COMPLETED ||
      row.status === SessionStatus.NO_SHOW
    ) {
      throw new BadRequestException(`Tej sesji nie można ${actionLabel}`);
    }

    if (user.role === Role.CLIENT) {
      throw new ForbiddenException(
        `Klient może ${actionLabel} sesję najpóźniej ${flags.changeWindowHours} h przed startem (do ${new Date(flags.changeDeadlineAt).toLocaleString('pl-PL')}). Skontaktuj się ze studiem.`,
      );
    }
    throw new ForbiddenException(`Brak uprawnień, aby ${actionLabel} tę sesję`);
  }

  async create(user: AuthUser, dto: CreateSessionDto) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (!(endsAt > startsAt)) {
      throw new BadRequestException('Koniec sesji musi być po początku');
    }
    if (startsAt.getTime() < Date.now() + 30 * 60 * 1000) {
      throw new BadRequestException('Termin musi być co najmniej 30 minut w przyszłości');
    }

    const artist = await this.prisma.user.findFirst({
      where: { id: dto.artistId, role: Role.ARTIST, artistProfile: { active: true } },
    });
    if (!artist) {
      throw new BadRequestException('Wybrany artysta jest niedostępny');
    }

    let clientId = user.id;
    let sessionIndex = 1;
    let submissionId: string | null = dto.submissionId ?? null;
    let finalPricePln: number | null = null;

    if (user.role === Role.CLIENT) {
      if (!dto.submissionId) {
        throw new BadRequestException('Klient rezerwuje termin w ramach zaakceptowanego zgłoszenia');
      }
      const submission = await this.prisma.submission.findFirst({
        where: { id: dto.submissionId, deletedAt: null },
      });
      if (!submission || submission.clientId !== user.id) {
        throw new ForbiddenException('Brak dostępu do zgłoszenia');
      }
      if (submission.status !== SubmissionStatus.ACCEPTED) {
        throw new BadRequestException('Rezerwacja możliwa dopiero po akceptacji wyceny');
      }
      if (submission.preferredArtistId && submission.preferredArtistId !== dto.artistId) {
        throw new BadRequestException('Termin musi być u przypisanego artysty');
      }
      sessionIndex = await this.nextSessionIndex(submission.id, submission.sessionCount);
      finalPricePln = submission.finalPricePln;
    } else if (user.role === Role.ARTIST) {
      if (user.id !== dto.artistId) {
        throw new ForbiddenException('Możesz tworzyć sesje tylko w swoim grafiku');
      }
      if (!dto.submissionId) {
        throw new BadRequestException('Podaj zgłoszenie klienta');
      }
      const submission = await this.prisma.submission.findFirst({
        where: { id: dto.submissionId, deletedAt: null },
      });
      if (!submission) throw new NotFoundException('Nie znaleziono zgłoszenia');
      if (submission.preferredArtistId && submission.preferredArtistId !== user.id) {
        throw new ForbiddenException('Zgłoszenie nie jest do Ciebie przypisane');
      }
      clientId = submission.clientId;
      sessionIndex = await this.nextSessionIndex(submission.id, submission.sessionCount);
      finalPricePln = submission.finalPricePln;
    } else if (user.role === Role.ADMIN) {
      if (!dto.submissionId) {
        throw new BadRequestException('Podaj zgłoszenie');
      }
      const submission = await this.prisma.submission.findFirst({
        where: { id: dto.submissionId, deletedAt: null },
      });
      if (!submission) throw new NotFoundException('Nie znaleziono zgłoszenia');
      clientId = submission.clientId;
      sessionIndex = await this.nextSessionIndex(submission.id, submission.sessionCount);
      finalPricePln = submission.finalPricePln;
    } else {
      throw new ForbiddenException('Brak uprawnień');
    }

    try {
      const created = await this.prisma.tattooSession.create({
        data: {
          artistId: dto.artistId,
          clientId,
          submissionId,
          startsAt,
          endsAt,
          type: dto.type,
          status: SessionStatus.AWAITING_DEPOSIT,
          sessionIndex,
          notes: dto.notes?.trim() || null,
        },
        include: sessionInclude,
      });

      await this.payments.createPendingForSession(created.id, finalPricePln);

      const full = await this.prisma.tattooSession.findUniqueOrThrow({
        where: { id: created.id },
        include: sessionInclude,
      });
      return this.enrichWithDocuments(user, full);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Termin koliduje z inną rezerwacją');
      }
      const msg = String(err);
      if (msg.includes('TattooSession_no_overlap') || msg.includes('23P01')) {
        throw new ConflictException('Termin jest już zajęty (kolizja w grafiku artysty)');
      }
      throw err;
    }
  }

  async list(user: AuthUser, submissionId?: string) {
    const where: Prisma.TattooSessionWhereInput = {};
    if (submissionId) where.submissionId = submissionId;

    if (user.role === Role.CLIENT) {
      where.clientId = user.id;
    } else if (user.role === Role.ARTIST) {
      where.artistId = user.id;
    }

    const rows = await this.prisma.tattooSession.findMany({
      where,
      orderBy: { startsAt: 'asc' },
      include: sessionInclude,
    });
    return Promise.all(rows.map((r) => this.enrichWithDocuments(user, r)));
  }

  /** FR-28 — kalendarz wszystkich artystów (tylko ADMIN) */
  async adminCalendar(user: AuthUser, fromIso: string, toIso: string, artistId?: string) {
    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException('Kalendarz studio tylko dla administratora');
    }
    const from = new Date(fromIso);
    const to = new Date(toIso);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || !(to > from)) {
      throw new BadRequestException('Nieprawidłowy zakres dat');
    }
    const maxMs = 62 * 24 * 60 * 60 * 1000;
    if (to.getTime() - from.getTime() > maxMs) {
      throw new BadRequestException('Maksymalny zakres kalendarza to 62 dni');
    }

    const where: Prisma.TattooSessionWhereInput = {
      startsAt: { lt: to },
      endsAt: { gt: from },
      status: { not: SessionStatus.CANCELLED },
    };
    if (artistId) where.artistId = artistId;

    const rows = await this.prisma.tattooSession.findMany({
      where,
      orderBy: { startsAt: 'asc' },
      include: sessionInclude,
    });

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      artistId: artistId ?? null,
      sessions: await Promise.all(rows.map((r) => this.enrichWithDocuments(user, r))),
    };
  }

  async getOne(user: AuthUser, id: string) {
    const row = await this.prisma.tattooSession.findUnique({
      where: { id },
      include: sessionInclude,
    });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    this.assertCanView(user, row.clientId, row.artistId);
    return this.enrichWithDocuments(user, row);
  }

  async cancel(user: AuthUser, id: string) {
    const row = await this.prisma.tattooSession.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    this.assertCanChangeOrCancel(user, row, 'anulować');

    await this.payments.markExpiredOnCancel(id);

    const updated = await this.prisma.tattooSession.update({
      where: { id },
      data: { status: SessionStatus.CANCELLED },
      include: sessionInclude,
    });
    return this.enrichWithDocuments(user, updated);
  }

  /** FR-17 — zmiana terminu tego samego rekordu (EXCLUDE + sloty) */
  async reschedule(user: AuthUser, id: string, dto: RescheduleSessionDto) {
    const row = await this.prisma.tattooSession.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    this.assertCanChangeOrCancel(user, row, 'przełożyć');

    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (!(endsAt > startsAt)) {
      throw new BadRequestException('Koniec sesji musi być po początku');
    }
    if (startsAt.getTime() < Date.now() + 30 * 60 * 1000) {
      throw new BadRequestException('Nowy termin musi być co najmniej 30 minut w przyszłości');
    }
    if (
      startsAt.getTime() === row.startsAt.getTime() &&
      endsAt.getTime() === row.endsAt.getTime()
    ) {
      throw new BadRequestException('Podaj inny termin niż obecny');
    }

    try {
      const updated = await this.prisma.tattooSession.update({
        where: { id },
        data: { startsAt, endsAt },
        include: sessionInclude,
      });
      return this.enrichWithDocuments(user, updated);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Termin koliduje z inną rezerwacją');
      }
      const msg = String(err);
      if (msg.includes('TattooSession_no_overlap') || msg.includes('23P01')) {
        throw new ConflictException('Termin jest już zajęty (kolizja w grafiku artysty)');
      }
      throw err;
    }
  }

  /** Awaryjne potwierdzenie bez Stripe — tylko ADMIN (FR-19) */
  async confirm(user: AuthUser, id: string) {
    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException(
        'Sesję potwierdza wpłata zadatku. Awaryjne potwierdzenie tylko dla administratora.',
      );
    }
    const row = await this.prisma.tattooSession.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    if (row.status !== SessionStatus.AWAITING_DEPOSIT) {
      throw new BadRequestException('Sesja nie oczekuje na potwierdzenie');
    }
    const updated = await this.prisma.tattooSession.update({
      where: { id },
      data: { status: SessionStatus.CONFIRMED },
      include: sessionInclude,
    });
    return this.enrichWithDocuments(user, updated);
  }

  async complete(user: AuthUser, id: string) {
    if (user.role !== Role.ARTIST && user.role !== Role.ADMIN) {
      throw new ForbiddenException('Brak uprawnień');
    }
    const row = await this.prisma.tattooSession.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    if (user.role === Role.ARTIST && row.artistId !== user.id) {
      throw new ForbiddenException('Brak dostępu');
    }
    if (row.status !== SessionStatus.CONFIRMED) {
      throw new BadRequestException('Można zakończyć tylko potwierdzoną sesję');
    }
    const updated = await this.prisma.tattooSession.update({
      where: { id },
      data: { status: SessionStatus.COMPLETED },
      include: sessionInclude,
    });
    return this.enrichWithDocuments(user, updated);
  }

  async projectProgress(user: AuthUser, submissionId: string) {
    const submission = await this.prisma.submission.findFirst({
      where: { id: submissionId, deletedAt: null },
      include: {
        sessions: {
          orderBy: { sessionIndex: 'asc' },
          include: sessionInclude,
        },
      },
    });
    if (!submission) throw new NotFoundException('Nie znaleziono zgłoszenia');

    if (user.role === Role.CLIENT && submission.clientId !== user.id) {
      throw new ForbiddenException('Brak dostępu');
    }
    if (
      user.role === Role.ARTIST &&
      submission.preferredArtistId &&
      submission.preferredArtistId !== user.id
    ) {
      throw new ForbiddenException('Brak dostępu');
    }

    const planned = submission.sessionCount ?? 1;
    const active = submission.sessions.filter((s) => s.status !== SessionStatus.CANCELLED);
    const completed = active.filter((s) => s.status === SessionStatus.COMPLETED).length;

    return {
      submissionId,
      plannedSessions: planned,
      bookedSessions: active.length,
      completedSessions: completed,
      remainingSessions: Math.max(0, planned - active.length),
      canBookMore: active.length < planned && submission.status === SubmissionStatus.ACCEPTED,
      sessions: await Promise.all(
        submission.sessions.map((s) => this.enrichWithDocuments(user, s)),
      ),
    };
  }

  private async nextSessionIndex(submissionId: string, sessionCount: number | null) {
    const planned = sessionCount && sessionCount > 0 ? sessionCount : 1;
    const existing = await this.prisma.tattooSession.count({
      where: {
        submissionId,
        status: { not: SessionStatus.CANCELLED },
      },
    });
    if (existing >= planned) {
      throw new BadRequestException(
        `Wszystkie zaplanowane sesje (${planned}) są już zarezerwowane`,
      );
    }
    return existing + 1;
  }

  private assertCanView(user: AuthUser, clientId: string, artistId: string) {
    if (user.role === Role.ADMIN) return;
    if (user.role === Role.CLIENT && user.id === clientId) return;
    if (user.role === Role.ARTIST && user.id === artistId) return;
    throw new ForbiddenException('Brak dostępu do sesji');
  }
}
