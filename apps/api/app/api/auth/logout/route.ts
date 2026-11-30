import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { setCorsHeaders, handleOptions } from '@/lib/cors';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function POST() {
  try {
    const cookieStore = cookies();
    cookieStore.delete('kandy_session');
  } catch (_) {
    // ignore
  }

  const response = NextResponse.json(
    { success: true, message: 'Logged out successfully' },
    { status: 200 }
  );

  try {
    response.cookies.set('kandy_session', '', {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    });
  } catch (_) {
    // ignore
  }

  return setCorsHeaders(response);
}
