import { Role, SubmissionStatus } from '@prisma/client';

/** Spójne z @nsm/shared — wycena/odrzucenie osobnymi endpointami */
const TRANSITIONS: Record<
  Role,
  Partial<Record<SubmissionStatus, readonly SubmissionStatus[]>>
> = {
  CLIENT: {
    NEW: [SubmissionStatus.CANCELLED],
    QUOTED: [SubmissionStatus.ACCEPTED, SubmissionStatus.CANCELLED],
  },
  ARTIST: {
    ACCEPTED: [SubmissionStatus.COMPLETED],
  },
  ADMIN: {
    NEW: [SubmissionStatus.CANCELLED],
    QUOTED: [SubmissionStatus.ACCEPTED, SubmissionStatus.CANCELLED],
    ACCEPTED: [SubmissionStatus.COMPLETED, SubmissionStatus.CANCELLED],
    REJECTED: [SubmissionStatus.NEW],
    CANCELLED: [SubmissionStatus.NEW],
  },
};

export function allowedNextStatuses(role: Role, current: SubmissionStatus): SubmissionStatus[] {
  return [...(TRANSITIONS[role][current] ?? [])];
}

export function canEditPhotos(status: SubmissionStatus): boolean {
  return status === SubmissionStatus.NEW;
}

/** Soft-delete → archiwum — tylko admin, tylko aktywne */
export function canArchive(
  role: Role,
  _status: SubmissionStatus,
  isArchived = false,
): boolean {
  return role === Role.ADMIN && !isArchived;
}

/** Trwałe usunięcie — tylko admin i tylko z archiwum */
export function canHardDelete(
  role: Role,
  _status: SubmissionStatus,
  isArchived = false,
): boolean {
  return role === Role.ADMIN && isArchived;
}

export function canDeleteOrArchive(
  role: Role,
  status: SubmissionStatus,
  isArchived = false,
): boolean {
  return canArchive(role, status, isArchived) || canHardDelete(role, status, isArchived);
}
