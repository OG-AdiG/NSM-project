import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateArtistDto } from './dto/create-artist.dto';
import { UpdateArtistDto } from './dto/update-artist.dto';

@Injectable()
export class AdminArtistsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  listAll() {
    return this.prisma.user.findMany({
      where: { role: Role.ARTIST },
      orderBy: [{ artistProfile: { displayName: 'asc' } }, { email: 'asc' }],
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        emailVerifiedAt: true,
        createdAt: true,
        artistProfile: {
          select: {
            id: true,
            displayName: true,
            styles: true,
            bio: true,
            hourlyRatePln: true,
            active: true,
            updatedAt: true,
          },
        },
      },
    });
  }

  async create(dto: CreateArtistDto) {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Konto z tym adresem e-mail już istnieje');
    }

    const plainPassword =
      dto.password?.trim() ||
      `Ns${randomBytes(4).toString('hex')}!${randomBytes(2).toString('hex')}`;
    const passwordHash = await argon2.hash(plainPassword, { type: argon2.argon2id });

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        role: Role.ARTIST,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        emailVerifiedAt: new Date(),
        artistProfile: {
          create: {
            displayName: dto.displayName.trim(),
            styles: (dto.styles ?? []).map((s) => s.trim()).filter(Boolean),
            bio: dto.bio?.trim() || null,
            hourlyRatePln: dto.hourlyRatePln ?? null,
            active: true,
          },
        },
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        emailVerifiedAt: true,
        createdAt: true,
        artistProfile: true,
      },
    });

    // Domyślny grafik pon–pt 10–18
    await this.prisma.weeklyAvailability.createMany({
      data: [1, 2, 3, 4, 5].map((weekday) => ({
        artistId: user.id,
        weekday,
        startMin: 10 * 60,
        endMin: 18 * 60,
      })),
    });

    const webUrl = this.config.get<string>('WEB_URL', 'http://localhost:3000');
    try {
      await this.mail.send(
        email,
        'Konto artysty – NSM Studio',
        `<p>Witaj ${this.escape(dto.firstName)},</p>
         <p>Utworzono dla Ciebie konto artysty w systemie NSM.</p>
         <p>E-mail: <strong>${this.escape(email)}</strong><br/>
         Hasło startowe: <strong>${this.escape(plainPassword)}</strong></p>
         <p>Zaloguj się: <a href="${webUrl}/logowanie">${webUrl}/logowanie</a></p>
         <p>Po zalogowaniu ustaw swój grafik w panelu.</p>`,
      );
    } catch {
      // konto już utworzone — hasło zwrócimy w odpowiedzi deweloperskiej
    }

    return {
      ...user,
      temporaryPassword: dto.password ? undefined : plainPassword,
      message: dto.password
        ? 'Konto artysty utworzone.'
        : 'Konto artysty utworzone. Hasło startowe wysłano e-mailem (i zwrócono poniżej w trybie deweloperskim).',
    };
  }

  async update(userId: string, dto: UpdateArtistDto) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, role: Role.ARTIST },
      include: { artistProfile: true },
    });
    if (!user || !user.artistProfile) {
      throw new NotFoundException('Nie znaleziono artysty');
    }

    const [updatedUser] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          ...(dto.firstName != null ? { firstName: dto.firstName.trim() } : {}),
          ...(dto.lastName != null ? { lastName: dto.lastName.trim() } : {}),
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          emailVerifiedAt: true,
          createdAt: true,
        },
      }),
      this.prisma.artistProfile.update({
        where: { userId },
        data: {
          ...(dto.displayName != null ? { displayName: dto.displayName.trim() } : {}),
          ...(dto.styles != null
            ? { styles: dto.styles.map((s) => s.trim()).filter(Boolean) }
            : {}),
          ...(dto.bio !== undefined ? { bio: dto.bio?.trim() || null } : {}),
          ...(dto.hourlyRatePln !== undefined ? { hourlyRatePln: dto.hourlyRatePln } : {}),
          ...(dto.active != null ? { active: dto.active } : {}),
        },
      }),
    ]);

    const profile = await this.prisma.artistProfile.findUniqueOrThrow({
      where: { userId },
    });

    return { ...updatedUser, artistProfile: profile };
  }

  private escape(value: string) {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
