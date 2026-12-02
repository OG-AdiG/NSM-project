import { PrismaService } from '../prisma/prisma.service';

/** Osobna wiadomość systemowa = osobny kafelek w wątku zgłoszenia. */
export async function postSubmissionSystemEvents(
  prisma: PrismaService,
  submissionId: string | null | undefined,
  authorId: string,
  events: string[],
) {
  if (!submissionId) return;
  for (const body of events) {
    const trimmed = body.trim();
    if (!trimmed) continue;
    await prisma.submissionMessage.create({
      data: {
        submissionId,
        authorId,
        body: trimmed,
        system: true,
      },
    });
  }
}

export function formatSessionWhen(startsAt: Date, endsAt: Date) {
  const day = startsAt.toLocaleDateString('pl-PL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const from = startsAt.toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const to = endsAt.toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${day}, ${from}–${to}`;
}
