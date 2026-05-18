// GET /api/documents — Get documents for current worker
// POST /api/documents — Upload a new document

import { NextRequest, NextResponse } from 'next/server';
import { DocumentType, VerificationStatus, SubjectType } from '@prisma/client';
import { db } from '@/lib/db';

export async function GET(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type');

  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Only workers can have documents
  if (userType !== SubjectType.WORKER) {
    return NextResponse.json({ error: 'Documents only available for workers' }, { status: 403 });
  }

  // Get all documents for this worker
  const documents = await db.document.findMany({
    where: { workerId: userId },
    orderBy: { uploadedAt: 'desc' },
  });

  // Transform to frontend format
  const formattedDocs = documents.map(doc => ({
    id: doc.id,
    type: doc.type.toLowerCase(),
    imageUrl: doc.fileUrl,
    uploadDate: doc.uploadedAt.toISOString(),
    verificationStatus: doc.verificationStatus.toLowerCase(),
    verifiedAt: doc.verifiedAt?.toISOString(),
    rejectionReason: doc.rejectionReason,
  }));

  return NextResponse.json({
    documents: formattedDocs,
  });
}

export async function POST(req: NextRequest) {
  const userId = req.headers.get('x-user-id');
  const userType = req.headers.get('x-user-type');

  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (userType !== SubjectType.WORKER) {
    return NextResponse.json({ error: 'Documents only available for workers' }, { status: 403 });
  }

  let body: {
    type: string;
    fileUrl?: string;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body.type) {
    return NextResponse.json({ error: 'Document type is required' }, { status: 400 });
  }

  // Map string type to enum
  const typeMap: Record<string, DocumentType> = {
    passport: DocumentType.PASSPORT,
    work_permit: DocumentType.WORK_PERMIT,
    driver_license: DocumentType.DRIVER_LICENSE,
    other: DocumentType.OTHER,
  };

  const docType = typeMap[body.type.toLowerCase()];
  if (!docType) {
    return NextResponse.json({ error: 'Invalid document type' }, { status: 400 });
  }

  // Upsert document (replace if exists)
  const document = await db.document.upsert({
    where: {
      workerId_type: {
        workerId: userId,
        type: docType,
      },
    },
    update: {
      fileUrl: body.fileUrl,
      verificationStatus: VerificationStatus.PENDING,
      verifiedAt: null,
      rejectionReason: null,
    },
    create: {
      workerId: userId,
      type: docType,
      fileUrl: body.fileUrl,
      verificationStatus: VerificationStatus.PENDING,
    },
  });

  return NextResponse.json({
    success: true,
    document: {
      id: document.id,
      type: document.type.toLowerCase(),
      verificationStatus: document.verificationStatus.toLowerCase(),
      uploadDate: document.uploadedAt.toISOString(),
    },
  });
}
