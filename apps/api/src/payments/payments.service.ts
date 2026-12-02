import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  DepositPaymentStatus,
  Role,
  SessionStatus,
} from '@prisma/client';
import Stripe from 'stripe';
import { AuthUser } from '../auth/types';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { estimateDepositPln } from './deposit-amount';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly stripe: Stripe | null;
  private readonly webhookSecret: string;
  private readonly webUrl: string;
  private readonly depositPercent: number;
  private readonly depositMinPln: number;
  private readonly holdMinutes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {
    const key = this.config.get<string>('STRIPE_SECRET_KEY', '');
    this.stripe = key && !key.includes('xxx') ? new Stripe(key) : null;
    this.webhookSecret = this.config.get<string>('STRIPE_WEBHOOK_SECRET', '');
    this.webUrl = this.config.get<string>('WEB_URL', 'http://localhost:3000').replace(/\/$/, '');
    this.depositPercent = Number(this.config.get<string>('DEPOSIT_PERCENT', '30'));
    this.depositMinPln = Number(this.config.get<string>('DEPOSIT_MIN_PLN', '100'));
    this.holdMinutes = Number(this.config.get<string>('DEPOSIT_HOLD_MINUTES', '60'));
  }

  private assertStripe(): Stripe {
    if (!this.stripe) {
      throw new ServiceUnavailableException(
        'Płatności Stripe nie są skonfigurowane. Ustaw STRIPE_SECRET_KEY.',
      );
    }
    return this.stripe;
  }

  computeDepositAmount(finalPricePln: number | null | undefined) {
    return estimateDepositPln(finalPricePln, this.depositPercent, this.depositMinPln);
  }

  holdExpiresAt(from = new Date()) {
    return new Date(from.getTime() + this.holdMinutes * 60 * 1000);
  }

  /** Tworzy rekord PENDING zaraz po rezerwacji terminu */
  async createPendingForSession(
    sessionId: string,
    finalPricePln: number | null | undefined,
  ) {
    const amountPln = this.computeDepositAmount(finalPricePln);
    const expiresAt = this.holdExpiresAt();
    return this.prisma.depositPayment.create({
      data: {
        sessionId,
        amountPln,
        currency: 'pln',
        status: DepositPaymentStatus.PENDING,
        expiresAt,
      },
    });
  }

  async createCheckout(user: AuthUser, sessionId: string) {
    const stripe = this.assertStripe();

    const session = await this.prisma.tattooSession.findUnique({
      where: { id: sessionId },
      include: {
        client: { select: { id: true, email: true } },
        submission: { select: { id: true, style: true, bodyPart: true, finalPricePln: true } },
        deposits: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!session) throw new NotFoundException('Nie znaleziono sesji');

    if (user.role === Role.CLIENT && session.clientId !== user.id) {
      throw new ForbiddenException('Brak dostępu do tej rezerwacji');
    }
    if (user.role !== Role.CLIENT && user.role !== Role.ADMIN) {
      throw new ForbiddenException('Zadatek opłaca klient');
    }
    if (session.status !== SessionStatus.AWAITING_DEPOSIT) {
      throw new BadRequestException('Ta sesja nie oczekuje na zadatek');
    }

    let payment = session.deposits.find((d) => d.status === DepositPaymentStatus.PENDING);
    if (!payment) {
      payment = await this.createPendingForSession(
        session.id,
        session.submission?.finalPricePln,
      );
    }

    if (payment.expiresAt.getTime() <= Date.now()) {
      await this.expirePayment(payment.id, payment.stripeCheckoutSessionId);
      throw new BadRequestException(
        'Czas na wpłatę zadatku minął — termin został zwolniony. Umów nową sesję.',
      );
    }

    if (payment.stripeCheckoutSessionId) {
      try {
        const existing = await stripe.checkout.sessions.retrieve(payment.stripeCheckoutSessionId);
        if (existing.status === 'open' && existing.url) {
          return {
            url: existing.url,
            amountPln: payment.amountPln,
            expiresAt: payment.expiresAt.toISOString(),
          };
        }
      } catch {
        this.logger.warn(`Nie odczytano Checkout ${payment.stripeCheckoutSessionId}`);
      }
    }

    const label = session.submission
      ? `Zadatek – ${session.submission.style} / ${session.submission.bodyPart}`
      : 'Zadatek – sesja NSM';

    const expiresAtUnix = Math.floor(payment.expiresAt.getTime() / 1000);
    const minExpire = Math.floor(Date.now() / 1000) + 30 * 60;
    const maxExpire = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
    const stripeExpiresAt = Math.min(maxExpire, Math.max(minExpire, expiresAtUnix));

    const checkout = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: session.client.email,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'pln',
            unit_amount: payment.amountPln * 100,
            product_data: {
              name: label,
              description: `Zadatek potwierdzający rezerwację (ważny do ${payment.expiresAt.toLocaleString('pl-PL')})`,
            },
          },
        },
      ],
      success_url: `${this.webUrl}/rezerwacje?deposit=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${this.webUrl}/rezerwacje?deposit=cancel`,
      expires_at: stripeExpiresAt,
      metadata: {
        tattooSessionId: session.id,
        depositPaymentId: payment.id,
      },
      payment_intent_data: {
        metadata: {
          tattooSessionId: session.id,
          depositPaymentId: payment.id,
        },
      },
    });

    if (!checkout.url) {
      throw new ServiceUnavailableException('Stripe nie zwrócił adresu płatności');
    }

    await this.prisma.depositPayment.update({
      where: { id: payment.id },
      data: { stripeCheckoutSessionId: checkout.id },
    });

    return {
      url: checkout.url,
      amountPln: payment.amountPln,
      expiresAt: payment.expiresAt.toISOString(),
    };
  }

  async handleWebhook(rawBody: Buffer, signature: string | undefined) {
    const stripe = this.assertStripe();
    if (!this.webhookSecret || this.webhookSecret.includes('xxx')) {
      throw new ServiceUnavailableException('Brak STRIPE_WEBHOOK_SECRET');
    }
    if (!signature) {
      throw new BadRequestException('Brak nagłówka Stripe-Signature');
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    } catch (err) {
      this.logger.warn(
        `Nieprawidłowy podpis webhooka: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new BadRequestException('Nieprawidłowy podpis webhooka Stripe');
    }

    if (event.type === 'checkout.session.completed') {
      await this.onCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
    } else if (event.type === 'checkout.session.expired') {
      await this.onCheckoutExpired(event.data.object as Stripe.Checkout.Session);
    }

    return { received: true };
  }

  private async onCheckoutCompleted(checkout: Stripe.Checkout.Session) {
    const depositId = checkout.metadata?.depositPaymentId;
    const sessionId = checkout.metadata?.tattooSessionId;
    if (!depositId || !sessionId) {
      this.logger.warn('Webhook completed bez metadata deposit/session');
      return;
    }

    const payment = await this.prisma.depositPayment.findUnique({ where: { id: depositId } });
    if (!payment) return;
    if (payment.status === DepositPaymentStatus.PAID) return;

    const paymentIntentId =
      typeof checkout.payment_intent === 'string'
        ? checkout.payment_intent
        : checkout.payment_intent?.id ?? null;

    await this.prisma.$transaction(async (tx) => {
      await tx.depositPayment.update({
        where: { id: depositId },
        data: {
          status: DepositPaymentStatus.PAID,
          paidAt: new Date(),
          stripeCheckoutSessionId: checkout.id,
          stripePaymentIntentId: paymentIntentId,
        },
      });
      await tx.tattooSession.update({
        where: { id: sessionId },
        data: { status: SessionStatus.CONFIRMED },
      });
    });

    const session = await this.prisma.tattooSession.findUnique({
      where: { id: sessionId },
      include: { client: { select: { email: true } } },
    });
    if (session?.client.email) {
      try {
        await this.mail.send(
          session.client.email,
          'Zadatek opłacony – NSM Studio',
          `<p>Dziękujemy. Zadatek został przyjęty — rezerwacja jest potwierdzona.</p>
           <p><a href="${this.webUrl}/rezerwacje">Zobacz rezerwacje</a></p>`,
        );
      } catch {
        this.logger.warn('Nie wysłano maila o opłaceniu zadatku');
      }
    }
  }

  private async onCheckoutExpired(checkout: Stripe.Checkout.Session) {
    const depositId = checkout.metadata?.depositPaymentId;
    if (!depositId) return;
    const payment = await this.prisma.depositPayment.findUnique({ where: { id: depositId } });
    if (!payment || payment.status !== DepositPaymentStatus.PENDING) return;
    await this.expirePayment(payment.id, checkout.id);
  }

  private async expirePayment(paymentId: string, stripeCheckoutSessionId: string | null) {
    const payment = await this.prisma.depositPayment.findUnique({
      where: { id: paymentId },
      include: { session: { include: { client: { select: { email: true } } } } },
    });
    if (!payment || payment.status !== DepositPaymentStatus.PENDING) return;

    await this.prisma.$transaction(async (tx) => {
      await tx.depositPayment.update({
        where: { id: paymentId },
        data: { status: DepositPaymentStatus.EXPIRED },
      });
      if (payment.session.status === SessionStatus.AWAITING_DEPOSIT) {
        await tx.tattooSession.update({
          where: { id: payment.sessionId },
          data: { status: SessionStatus.CANCELLED },
        });
      }
    });

    if (stripeCheckoutSessionId && this.stripe) {
      try {
        await this.stripe.checkout.sessions.expire(stripeCheckoutSessionId);
      } catch {
        // sesja mogła już wygasnąć w Stripe
      }
    }

    if (payment.session.client.email) {
      try {
        await this.mail.send(
          payment.session.client.email,
          'Termin zwolniony – brak zadatku – NSM Studio',
          `<p>Nie otrzymaliśmy zadatku w wymaganym czasie. Rezerwacja została anulowana, a termin zwolniony.</p>
           <p><a href="${this.webUrl}/rezerwacje">Umów nowy termin</a></p>`,
        );
      } catch {
        this.logger.warn('Nie wysłano maila o wygaśnięciu zadatku');
      }
    }
  }

  /** Co minutę zwalnia terminy bez wpłaty po holdzie */
  @Cron(CronExpression.EVERY_MINUTE)
  async expireOverdueDeposits() {
    const overdue = await this.prisma.depositPayment.findMany({
      where: {
        status: DepositPaymentStatus.PENDING,
        expiresAt: { lt: new Date() },
      },
      take: 50,
    });
    for (const row of overdue) {
      try {
        await this.expirePayment(row.id, row.stripeCheckoutSessionId);
      } catch (err) {
        this.logger.error(
          `Expire deposit ${row.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  async markExpiredOnCancel(sessionId: string) {
    const pending = await this.prisma.depositPayment.findMany({
      where: { sessionId, status: DepositPaymentStatus.PENDING },
    });
    for (const p of pending) {
      await this.prisma.depositPayment.update({
        where: { id: p.id },
        data: { status: DepositPaymentStatus.EXPIRED },
      });
      if (p.stripeCheckoutSessionId && this.stripe) {
        try {
          await this.stripe.checkout.sessions.expire(p.stripeCheckoutSessionId);
        } catch {
          // ignore
        }
      }
    }
  }
}
