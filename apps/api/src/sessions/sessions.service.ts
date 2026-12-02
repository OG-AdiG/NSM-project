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
import {
  formatSessionWhen,
  postSubmissionSystemEvents,
} from '../common/submission-system-events';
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
    row: {
      status: SessionStatus;
      startsAt: Date;
      clientId: string;
      artistId: string;
      deletedAt?: Date | null;
    },
  ) {
    const minHours = this.changeMinHours();
    const archived = Boolean(row.deletedAt);
    const active =
      row.status === SessionStatus.AWAITING_DEPOSIT ||
      row.status === SessionStatus.CONFIRMED;
    const terminal =
      row.status === SessionStatus.COMPLETED ||
      row.status === SessionStatus.CANCELLED ||
      row.status === SessionStatus.NO_SHOW;
    const deadlineMs = row.startsAt.getTime() - minHours * 60 * 60 * 1000;
    const baseMeta = {
      changeWindowHours: minHours,
      changeDeadlineAt: new Date(deadlineMs).toISOString(),
      isArchived: archived,
    };

    // Admin: pełna kontrola; usuwanie = archiwum → potem twarde
    if (user.role === Role.ADMIN) {
      if (archived) {
        return {
          ...baseMeta,
          canCancel: false,
          canReschedule: false,
          canReopen: false,
          canArchive: false,
          canDelete: true,
          canRestore: true,
          canComplete: false,
          canConfirmManual: false,
        };
      }
      return {
        ...baseMeta,
        canCancel: row.status !== SessionStatus.CANCELLED,
        canReschedule: true,
        canReopen: terminal,
        canArchive: true,
        canDelete: false,
        canRestore: false,
        canComplete: row.status === SessionStatus.CONFIRMED,
        canConfirmManual: row.status === SessionStatus.AWAITING_DEPOSIT,
      };
    }

    const staffBypass = user.role === Role.ARTIST && user.id === row.artistId;
    const clientOk =
      user.role === Role.CLIENT &&
      user.id === row.clientId &&
      this.canClientChangeOrCancel(row.status, row.startsAt, minHours);
    const allowed = !archived && active && (staffBypass || clientOk);

    return {
      ...baseMeta,
      canCancel: allowed,
      canReschedule: allowed,
      canReopen: false,
      canArchive: false,
      canDelete: false,
      canRestore: false,
      canComplete: !archived && staffBypass && row.status === SessionStatus.CONFIRMED,
      canConfirmManual: false,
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
      deletedAt?: Date | null;
    },
  >(user: AuthUser, row: T) {
    const pending = row.deposits?.find((d) => d.status === 'PENDING');
    const paid = row.deposits?.find((d) => d.status === 'PAID');
    const deposit = pending ?? paid ?? row.deposits?.[0] ?? null;
    const archived = Boolean(row.deletedAt);
    const canPayDeposit =
      !archived &&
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
      submissionId?: string | null;
      deposits?: Array<{ status: string; amountPln: number; expiresAt: Date; paidAt: Date | null }>;
      status: SessionStatus;
    },
  >(user: AuthUser, row: T) {
    let base = this.enrichSession(user, row);

    // Jednorazowy zadatek projektu — jeśli już PAID (nawet na anulowanej sesji), potwierdź i nie kaź płacić
    if (row.submissionId && row.status === SessionStatus.AWAITING_DEPOSIT) {
      if (await this.payments.hasPaidDepositForSubmission(row.submissionId)) {
        await this.payments.reconcilePaidProjectDeposit(row.submissionId);
        const paid = await this.prisma.depositPayment.findFirst({
          where: {
            status: 'PAID',
            session: { submissionId: row.submissionId },
          },
          orderBy: { paidAt: 'desc' },
        });
        base = {
          ...base,
          status: SessionStatus.CONFIRMED,
          canPayDeposit: false,
          depositAmountPln: paid?.amountPln ?? base.depositAmountPln,
          depositStatus: paid?.status ?? 'PAID',
          depositPaidAt: paid?.paidAt?.toISOString() ?? base.depositPaidAt,
          depositExpiresAt: null,
        };
      } else if (!base.canPayDeposit) {
        const projectPending = await this.payments.findActivePendingForSubmission(
          row.submissionId,
        );
        if (projectPending) {
          const canPay =
            user.role === Role.ADMIN ||
            (user.role === Role.CLIENT && user.id === row.clientId);
          base = {
            ...base,
            canPayDeposit: canPay,
            depositAmountPln: projectPending.amountPln,
            depositExpiresAt: projectPending.expiresAt.toISOString(),
            depositStatus: projectPending.status,
          };
        }
      }
    } else if (
      row.status === SessionStatus.CONFIRMED &&
      !base.depositPaidAt &&
      row.submissionId
    ) {
      const paid = await this.prisma.depositPayment.findFirst({
        where: {
          status: 'PAID',
          session: { submissionId: row.submissionId },
        },
        orderBy: { paidAt: 'desc' },
      });
      if (paid?.paidAt) {
        base = {
          ...base,
          depositAmountPln: paid.amountPln,
          depositStatus: paid.status,
          depositPaidAt: paid.paidAt.toISOString(),
        };
      }
    }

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
    actionLabel: 'anulować' | 'przełożyć',
  ) {
    this.assertCanView(user, row.clientId, row.artistId);
    const flags = this.policyFlags(user, row);
    if (actionLabel === 'przełożyć' ? flags.canReschedule : flags.canCancel) return;

    if (
      user.role !== Role.ADMIN &&
      (row.status === SessionStatus.CANCELLED ||
        row.status === SessionStatus.COMPLETED ||
        row.status === SessionStatus.NO_SHOW)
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

      const deposit = await this.payments.applyDepositPolicyForNewSession({
        sessionId: created.id,
        submissionId,
        finalPricePln,
      });

      const when = formatSessionWhen(startsAt, endsAt);
      const bookEvents = [
        sessionIndex > 1 || (submissionId && (await this.hasSiblingSessions(submissionId, created.id)))
          ? `Zarezerwowano sesję ${sessionIndex}: ${when}.`
          : `Zarezerwowano termin: ${when}.`,
      ];
      // Kafelek o zadatku tylko gdy trzeba go dopiero opłacić (nie przy każdej kolejnej sesji)
      if (deposit.createdDeposit && deposit.status === SessionStatus.AWAITING_DEPOSIT) {
        bookEvents.push(
          'Opłać jednorazowy zadatek projektu w Rezerwacjach — potwierdza wszystkie sesje tego zgłoszenia.',
        );
      }
      await postSubmissionSystemEvents(this.prisma, submissionId, user.id, bookEvents);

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

  async list(
    user: AuthUser,
    opts: {
      submissionId?: string;
      page?: number;
      pageSize?: number;
      /** planned = aktywne; done = zakończone / anulowane */
      tab?: 'planned' | 'done';
      /** Tylko ADMIN — sesje soft-delete */
      archived?: boolean;
    } = {},
  ) {
    const where: Prisma.TattooSessionWhereInput = {};
    if (opts.submissionId) where.submissionId = opts.submissionId;

    if (user.role === Role.CLIENT) {
      where.clientId = user.id;
    } else if (user.role === Role.ARTIST) {
      where.artistId = user.id;
    }

    if (opts.archived) {
      if (user.role !== Role.ADMIN) {
        throw new ForbiddenException('Archiwum sesji tylko dla administratora');
      }
      where.deletedAt = { not: null };
    } else {
      where.deletedAt = null;
    }

    if (opts.tab === 'planned') {
      where.status = {
        in: [SessionStatus.AWAITING_DEPOSIT, SessionStatus.CONFIRMED],
      };
    } else if (opts.tab === 'done') {
      where.status = {
        in: [SessionStatus.COMPLETED, SessionStatus.CANCELLED, SessionStatus.NO_SHOW],
      };
    }

    const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 10));
    const page = Math.max(1, opts.page ?? 1);
    const skip = (page - 1) * pageSize;

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.tattooSession.count({ where }),
      this.prisma.tattooSession.findMany({
        where,
        orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: pageSize,
        include: sessionInclude,
      }),
    ]);

    const items = await Promise.all(rows.map((r) => this.enrichWithDocuments(user, r)));
    return {
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      tab: opts.tab ?? null,
      archived: Boolean(opts.archived),
    };
  }

  /**
   * Kalendarz tygodniowy:
   * - ADMIN: wszyscy lub filtr artysty (FR-28)
   * - ARTIST: tylko własne sesje
   */
  async studioCalendar(user: AuthUser, fromIso: string, toIso: string, artistId?: string) {
    if (user.role !== Role.ADMIN && user.role !== Role.ARTIST) {
      throw new ForbiddenException('Brak dostępu do kalendarza');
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
      deletedAt: null,
      startsAt: { lt: to },
      endsAt: { gt: from },
      status: { not: SessionStatus.CANCELLED },
    };

    if (user.role === Role.ARTIST) {
      where.artistId = user.id;
    } else if (artistId) {
      where.artistId = artistId;
    }

    const rows = await this.prisma.tattooSession.findMany({
      where,
      orderBy: { startsAt: 'asc' },
      include: sessionInclude,
    });

    const resolvedArtistId =
      user.role === Role.ARTIST ? user.id : artistId ?? null;

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      artistId: resolvedArtistId,
      sessions: await Promise.all(rows.map((r) => this.enrichWithDocuments(user, r))),
    };
  }

  /** @deprecated alias — FR-28 admin */
  async adminCalendar(user: AuthUser, fromIso: string, toIso: string, artistId?: string) {
    return this.studioCalendar(user, fromIso, toIso, artistId);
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
    if (row.deletedAt) {
      throw new BadRequestException('Sesja jest w archiwum — przywróć ją albo usuń trwale');
    }
    this.assertCanChangeOrCancel(user, row, 'anulować');

    await this.payments.markExpiredOnCancel(id);

    const updated = await this.prisma.tattooSession.update({
      where: { id },
      data: { status: SessionStatus.CANCELLED },
      include: sessionInclude,
    });
    await postSubmissionSystemEvents(this.prisma, row.submissionId, user.id, [
      row.sessionIndex > 1
        ? `Anulowano sesję ${row.sessionIndex} (${formatSessionWhen(row.startsAt, row.endsAt)}).`
        : `Anulowano rezerwację (${formatSessionWhen(row.startsAt, row.endsAt)}).`,
    ]);
    return this.enrichWithDocuments(user, updated);
  }

  /** FR-17 — zmiana terminu tego samego rekordu (EXCLUDE + sloty) */
  async reschedule(user: AuthUser, id: string, dto: RescheduleSessionDto) {
    const row = await this.prisma.tattooSession.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    if (row.deletedAt) {
      throw new BadRequestException('Sesja jest w archiwum — przywróć ją przed zmianą terminu');
    }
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
      endsAt.getTime() === row.endsAt.getTime() &&
      row.status !== SessionStatus.COMPLETED &&
      row.status !== SessionStatus.CANCELLED &&
      row.status !== SessionStatus.NO_SHOW
    ) {
      throw new BadRequestException('Podaj inny termin niż obecny');
    }

    // Admin / przywracanie: zmiana terminu z terminalnego statusu → z powrotem CONFIRMED
    const reopen =
      user.role === Role.ADMIN &&
      (row.status === SessionStatus.COMPLETED ||
        row.status === SessionStatus.CANCELLED ||
        row.status === SessionStatus.NO_SHOW);

    try {
      const updated = await this.prisma.tattooSession.update({
        where: { id },
        data: {
          startsAt,
          endsAt,
          ...(reopen ? { status: SessionStatus.CONFIRMED } : {}),
        },
        include: sessionInclude,
      });
      const when = formatSessionWhen(startsAt, endsAt);
      await postSubmissionSystemEvents(this.prisma, row.submissionId, user.id, [
        row.sessionIndex > 1
          ? `Zmieniono termin sesji ${row.sessionIndex}: ${when}.`
          : `Zmieniono termin rezerwacji: ${when}.`,
      ]);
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

  /** Admin: przywróć zakończoną / anulowaną sesję do CONFIRMED */
  async reopen(user: AuthUser, id: string) {
    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException('Tylko administrator może przywracać sesje');
    }
    const row = await this.prisma.tattooSession.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    this.assertCanView(user, row.clientId, row.artistId);
    if (row.deletedAt) {
      throw new BadRequestException('Sesja jest w archiwum — użyj przywrócenia z archiwum');
    }
    if (
      row.status !== SessionStatus.COMPLETED &&
      row.status !== SessionStatus.CANCELLED &&
      row.status !== SessionStatus.NO_SHOW
    ) {
      throw new BadRequestException('Przywrócić można tylko sesję zakończoną, anulowaną lub nieobecną');
    }
    const updated = await this.prisma.tattooSession.update({
      where: { id },
      data: { status: SessionStatus.CONFIRMED },
      include: sessionInclude,
    });
    return this.enrichWithDocuments(user, updated);
  }

  /** Admin: aktywna → archiwum; z archiwum → trwałe usunięcie */
  async remove(user: AuthUser, id: string, mode?: 'archive' | 'hard') {
    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException('Tylko administrator może usuwać sesje');
    }
    const row = await this.prisma.tattooSession.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    this.assertCanView(user, row.clientId, row.artistId);

    const archived = Boolean(row.deletedAt);
    const resolved: 'archive' | 'hard' =
      mode === 'archive' || mode === 'hard' ? mode : archived ? 'hard' : 'archive';

    if (resolved === 'archive') {
      if (archived) {
        throw new BadRequestException('Sesja jest już w archiwum');
      }
      const updated = await this.prisma.tattooSession.update({
        where: { id },
        data: { deletedAt: new Date() },
        include: sessionInclude,
      });
      return {
        message: 'Sesja przeniesiona do archiwum',
        mode: 'archive' as const,
        session: await this.enrichWithDocuments(user, updated),
      };
    }

    if (!archived) {
      throw new BadRequestException(
        'Najpierw przenieś sesję do archiwum, dopiero stamtąd usuń na zawsze',
      );
    }
    await this.prisma.tattooSession.delete({ where: { id } });
    return { message: 'Sesja trwale usunięta', mode: 'hard' as const, id };
  }

  /** Admin: przywróć sesję z archiwum */
  async restoreFromArchive(user: AuthUser, id: string) {
    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException('Tylko administrator może przywracać sesje z archiwum');
    }
    const row = await this.prisma.tattooSession.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Nie znaleziono sesji');
    this.assertCanView(user, row.clientId, row.artistId);
    if (!row.deletedAt) {
      throw new BadRequestException('Sesja nie jest w archiwum');
    }
    try {
      const updated = await this.prisma.tattooSession.update({
        where: { id },
        data: { deletedAt: null },
        include: sessionInclude,
      });
      return this.enrichWithDocuments(user, updated);
    } catch (err) {
      const msg = String(err);
      if (msg.includes('TattooSession_no_overlap') || msg.includes('23P01')) {
        throw new ConflictException(
          'Nie można przywrócić — termin koliduje z inną aktywną rezerwacją',
        );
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
    await postSubmissionSystemEvents(this.prisma, row.submissionId, user.id, [
      row.sessionIndex > 1
        ? `Sesja ${row.sessionIndex} potwierdzona ręcznie przez studio.`
        : 'Rezerwacja potwierdzona ręcznie przez studio.',
    ]);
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
    const flags = this.policyFlags(user, row);
    if (!flags.canComplete) {
      throw new BadRequestException('Można zakończyć tylko potwierdzoną sesję');
    }
    const updated = await this.prisma.tattooSession.update({
      where: { id },
      data: { status: SessionStatus.COMPLETED },
      include: sessionInclude,
    });
    await postSubmissionSystemEvents(this.prisma, row.submissionId, user.id, [
      row.sessionIndex > 1
        ? `Sesja ${row.sessionIndex} oznaczona jako zakończona.`
        : 'Sesja oznaczona jako zakończona.',
    ]);
    return this.enrichWithDocuments(user, updated);
  }

  async projectProgress(user: AuthUser, submissionId: string) {
    const submission = await this.prisma.submission.findFirst({
      where: { id: submissionId, deletedAt: null },
      include: {
        sessions: {
          where: { deletedAt: null },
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

    if (await this.payments.hasPaidDepositForSubmission(submission.id)) {
      await this.payments.reconcilePaidProjectDeposit(submission.id);
      submission.sessions = await this.prisma.tattooSession.findMany({
        where: { submissionId: submission.id, deletedAt: null },
        orderBy: { sessionIndex: 'asc' },
        include: sessionInclude,
      });
    }

    const planned = submission.sessionCount ?? 1;
    const active = submission.sessions.filter((s) => s.status !== SessionStatus.CANCELLED);
    const completed = active.filter((s) => s.status === SessionStatus.COMPLETED).length;
    const used = new Set(active.map((s) => s.sessionIndex));
    let nextSessionIndex: number | null = null;
    for (let i = 1; i <= planned; i += 1) {
      if (!used.has(i)) {
        nextSessionIndex = i;
        break;
      }
    }

    return {
      submissionId,
      plannedSessions: planned,
      bookedSessions: active.length,
      completedSessions: completed,
      remainingSessions: Math.max(0, planned - active.length),
      nextSessionIndex,
      canBookMore: active.length < planned && submission.status === SubmissionStatus.ACCEPTED,
      // Anulowane nie wiszą na liście — slot wraca do „do umówienia”
      sessions: await Promise.all(active.map((s) => this.enrichWithDocuments(user, s))),
    };
  }

  private async nextSessionIndex(submissionId: string, sessionCount: number | null) {
    const planned = sessionCount && sessionCount > 0 ? sessionCount : 1;
    const active = await this.prisma.tattooSession.findMany({
      where: {
        submissionId,
        deletedAt: null,
        status: { not: SessionStatus.CANCELLED },
      },
      select: { sessionIndex: true },
      orderBy: { sessionIndex: 'asc' },
    });
    if (active.length >= planned) {
      throw new BadRequestException(
        `Wszystkie zaplanowane sesje (${planned}) są już zarezerwowane`,
      );
    }
    // Najniższy wolny numer 1..planned (po anulowaniu sesji 1 wraca slot „1”)
    const used = new Set(active.map((s) => s.sessionIndex));
    for (let i = 1; i <= planned; i += 1) {
      if (!used.has(i)) return i;
    }
    return active.length + 1;
  }

  private async hasSiblingSessions(submissionId: string, excludeId: string) {
    const count = await this.prisma.tattooSession.count({
      where: {
        submissionId,
        deletedAt: null,
        id: { not: excludeId },
      },
    });
    return count > 0;
  }

  private assertCanView(user: AuthUser, clientId: string, artistId: string) {
    if (user.role === Role.ADMIN) return;
    if (user.role === Role.CLIENT && user.id === clientId) return;
    if (user.role === Role.ARTIST && user.id === artistId) return;
    throw new ForbiddenException('Brak dostępu do sesji');
  }
}
