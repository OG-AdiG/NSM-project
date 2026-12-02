import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';
import { escapeHtml, renderMail, type MailContent } from './mail-templates';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly webUrl: string;

  constructor(private readonly config: ConfigService) {
    this.from = this.config.get<string>('SMTP_FROM', 'NSM Studio <noreply@localhost>');
    this.webUrl = this.config.get<string>('WEB_URL', 'http://localhost:3000');
    this.transporter = nodemailer.createTransport({
      host: this.config.get<string>('SMTP_HOST', 'localhost'),
      port: Number(this.config.get<string>('SMTP_PORT', '1025')),
      secure: false,
      auth: this.config.get('SMTP_USER')
        ? {
            user: this.config.get<string>('SMTP_USER'),
            pass: this.config.get<string>('SMTP_PASS'),
          }
        : undefined,
    });
  }

  /** @deprecated używaj escapeHtml z mail-templates — zostawione dla admin-artists */
  escapeHtml(value: string) {
    return escapeHtml(value);
  }

  async send(to: string, subject: string, html: string, text?: string) {
    try {
      await this.transporter.sendMail({
        from: this.from,
        to,
        subject,
        html,
        text: text ?? html.replace(/<[^>]+>/g, ' '),
      });
    } catch (err) {
      this.logger.error(`Nie udało się wysłać e-maila do ${to}`, err);
      throw err;
    }
  }

  private async sendTemplate(to: string, subject: string, content: MailContent) {
    const { html, text } = renderMail(content);
    await this.send(to, subject, html, text);
  }

  async sendVerificationEmail(to: string, link: string) {
    await this.sendTemplate(to, 'Potwierdź adres e-mail – NSM Studio', {
      preheader: 'Aktywuj konto w NSM Studio — link ważny 24 godziny.',
      eyebrow: 'Konto',
      title: 'Potwierdź adres e-mail',
      intro: 'Dziękujemy za rejestrację. Aby aktywować konto, potwierdź swój adres e-mail.',
      paragraphs: ['Link jest ważny przez 24 godziny. Po potwierdzeniu możesz się zalogować.'],
      cta: { label: 'Potwierdź e-mail', url: link },
      secondaryNote: 'Jeśli nie zakładałeś konta w NSM Studio, zignoruj tę wiadomość.',
    });
  }

  async sendPasswordResetEmail(to: string, link: string) {
    await this.sendTemplate(to, 'Reset hasła – NSM Studio', {
      preheader: 'Link do resetu hasła — ważny 1 godzinę.',
      eyebrow: 'Bezpieczeństwo',
      title: 'Reset hasła',
      intro: 'Otrzymaliśmy prośbę o zresetowanie hasła do Twojego konta.',
      paragraphs: ['Kliknij przycisk poniżej, aby ustawić nowe hasło. Link jest ważny przez 1 godzinę.'],
      cta: { label: 'Ustaw nowe hasło', url: link },
      secondaryNote: 'Jeśli to nie Ty — zignoruj tę wiadomość. Hasło nie zostanie zmienione.',
      callout: {
        tone: 'warning',
        label: 'Ważne',
        body: 'Nikt ze studia nie prosi o hasło e-mailem. Nie udostępniaj tego linku.',
      },
    });
  }

  async sendUnassignedSubmissionEmail(to: string, link: string, summary: string) {
    await this.sendTemplate(to, 'Nowe zgłoszenie bez artysty – NSM Studio', {
      preheader: 'Zgłoszenie w puli do przypisania.',
      eyebrow: 'Admin',
      title: 'Nowe zgłoszenie bez artysty',
      intro: 'Wpłynęło zgłoszenie bez preferowanego artysty — czeka w puli do przypisania.',
      callout: { label: 'Podsumowanie', body: escapeHtml(summary), tone: 'neutral' },
      cta: { label: 'Otwórz zgłoszenie', url: link },
    });
  }

  async sendAssignedSubmissionEmail(to: string, link: string, summary: string) {
    await this.sendTemplate(to, 'Nowe zgłoszenie przypisane do Ciebie – NSM Studio', {
      preheader: 'Masz nowe zgłoszenie projektu.',
      eyebrow: 'Artysta',
      title: 'Nowe zgłoszenie dla Ciebie',
      intro: 'Klient wybrał Cię (lub zostałeś przypisany) do nowego projektu.',
      callout: { label: 'Podsumowanie', body: escapeHtml(summary), tone: 'success' },
      paragraphs: ['Otwórz zgłoszenie, przygotuj wycenę albo napisz pytanie w wątku.'],
      cta: { label: 'Otwórz zgłoszenie', url: link },
    });
  }

  async sendQuoteEmail(
    to: string,
    link: string,
    pricePln: number,
    note: string | null,
    sessionCount?: number | null,
  ) {
    const details: Array<{ label: string; value: string }> = [
      { label: 'Wycena', value: `${pricePln} zł` },
    ];
    if (sessionCount != null && sessionCount > 0) {
      details.push({
        label: 'Liczba sesji',
        value: String(sessionCount),
      });
    }

    await this.sendTemplate(to, 'Wycena Twojego zgłoszenia – NSM Studio', {
      preheader: `Wycena: ${pricePln} zł — zobacz i zaakceptuj.`,
      eyebrow: 'Wycena',
      title: 'Wycena gotowa',
      intro: 'Artysta przygotował wycenę Twojego zgłoszenia.',
      details,
      callout: note
        ? { label: 'Notatka od artysty', body: escapeHtml(note), tone: 'neutral' }
        : undefined,
      paragraphs: ['Zaakceptuj wycenę w aplikacji, żeby umówić termin i opłacić zadatek projektu.'],
      cta: { label: 'Zobacz i zaakceptuj', url: link },
    });
  }

  async sendRejectionEmail(to: string, link: string, reason: string) {
    await this.sendTemplate(to, 'Zgłoszenie odrzucone – NSM Studio', {
      preheader: 'Twoje zgłoszenie zostało odrzucone.',
      eyebrow: 'Zgłoszenie',
      title: 'Zgłoszenie odrzucone',
      intro: 'Niestety studio nie może przyjąć tego zgłoszenia w obecnej formie.',
      callout: { label: 'Powód', body: escapeHtml(reason), tone: 'danger' },
      paragraphs: ['Możesz napisać w wątku albo złożyć nowe zgłoszenie z poprawionymi danymi.'],
      cta: { label: 'Zobacz szczegóły', url: link },
    });
  }

  async sendSubmissionMessageEmail(to: string, link: string, preview: string) {
    await this.sendTemplate(to, 'Nowa wiadomość w zgłoszeniu – NSM Studio', {
      preheader: preview.slice(0, 90),
      eyebrow: 'Wiadomości',
      title: 'Nowa wiadomość',
      intro: 'W wątku Twojego zgłoszenia pojawiła się nowa wiadomość.',
      callout: { label: 'Podgląd', body: escapeHtml(preview), tone: 'neutral' },
      cta: { label: 'Odpowiedz w aplikacji', url: link },
    });
  }

  async sendDepositPaidEmail(to: string, reservationsUrl?: string) {
    const url = reservationsUrl ?? `${this.webUrl}/rezerwacje`;
    await this.sendTemplate(to, 'Zadatek opłacony – NSM Studio', {
      preheader: 'Zadatek przyjęty — rezerwacje są potwierdzone.',
      eyebrow: 'Płatność',
      title: 'Zadatek opłacony',
      intro: 'Dziękujemy. Jednorazowy zadatek projektu został przyjęty.',
      callout: {
        tone: 'success',
        label: 'Status',
        body: 'Rezerwacje w ramach tego zgłoszenia są potwierdzone. Kolejne sesje projektu nie wymagają ponownej wpłaty.',
      },
      paragraphs: [
        'Przed sesją uzupełnij zgodę na zabieg i ankietę zdrowotną (online albo na miejscu).',
      ],
      cta: { label: 'Zobacz rezerwacje', url },
    });
  }

  async sendDepositExpiredEmail(to: string, reservationsUrl?: string) {
    const url = reservationsUrl ?? `${this.webUrl}/rezerwacje`;
    await this.sendTemplate(to, 'Termin zwolniony – brak zadatku – NSM Studio', {
      preheader: 'Brak zadatku w terminie — rezerwacja anulowana.',
      eyebrow: 'Rezerwacja',
      title: 'Termin zwolniony',
      intro: 'Nie otrzymaliśmy zadatku w wymaganym czasie.',
      callout: {
        tone: 'warning',
        label: 'Co się stało',
        body: 'Rezerwacja została anulowana, a slot wrócił do grafiku. Możesz umówić nowy termin w aplikacji.',
      },
      cta: { label: 'Umów nowy termin', url },
    });
  }

  async sendArtistWelcomeEmail(
    to: string,
    firstName: string,
    temporaryPassword: string,
    loginUrl?: string,
  ) {
    const url = loginUrl ?? `${this.webUrl}/logowanie`;
    await this.sendTemplate(to, 'Konto artysty – NSM Studio', {
      preheader: 'Utworzono dla Ciebie konto artysty w NSM Studio.',
      eyebrow: 'Konto artysty',
      title: `Witaj, ${firstName}`,
      intro: 'Utworzono dla Ciebie konto artysty w systemie NSM Studio.',
      details: [
        { label: 'E-mail', value: to },
        { label: 'Hasło startowe', value: temporaryPassword },
      ],
      callout: {
        tone: 'warning',
        label: 'Bezpieczeństwo',
        body: 'Po pierwszym logowaniu zmień hasło i uzupełnij grafik oraz profil.',
      },
      cta: { label: 'Zaloguj się', url },
      paragraphs: ['W panelu ustaw dni pracy i nieobecności, żeby klienci mogli rezerwować terminy.'],
    });
  }
}
