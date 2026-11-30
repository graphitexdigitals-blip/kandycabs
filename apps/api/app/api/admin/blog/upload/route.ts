import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json(
        { success: false, error: 'No image file provided' },
        { status: 400 }
      );
    }

    // Check size limit: 10MB max
    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Image exceeds 10MB limit' },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Clean extension
    const originalExt = file.name ? file.name.split('.').pop()?.toLowerCase() : 'jpg';
    const ext = ['png', 'jpg', 'jpeg', 'webp', 'avif'].includes(originalExt || '')
      ? originalExt
      : 'jpg';

    const filename = `blog-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    // Target upload directories in both apps/web and apps/admin public folders
    const webUploadsDir = path.resolve(process.cwd(), '..', 'web', 'public', 'uploads');
    const adminUploadsDir = path.resolve(process.cwd(), '..', 'admin', 'public', 'uploads');

    if (!fs.existsSync(webUploadsDir)) {
      fs.mkdirSync(webUploadsDir, { recursive: true });
    }
    if (!fs.existsSync(adminUploadsDir)) {
      fs.mkdirSync(adminUploadsDir, { recursive: true });
    }

    fs.writeFileSync(path.join(webUploadsDir, filename), buffer);
    try {
      fs.writeFileSync(path.join(adminUploadsDir, filename), buffer);
    } catch {
      // ignore secondary admin copy error
    }

    const publicUrl = `/uploads/${filename}`;
    return NextResponse.json({
      success: true,
      url: publicUrl,
      filename,
      size: file.size,
    });
  } catch (error: any) {
    console.error('Blog image upload error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to upload image' },
      { status: 500 }
    );
  }
}
