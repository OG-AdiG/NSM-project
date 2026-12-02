-- Akceptacja / odrzucenie dokumentów wgranych online przez artystę
ALTER TYPE "SessionDocumentStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
ALTER TYPE "SessionDocumentStatus" ADD VALUE IF NOT EXISTS 'REJECTED';
