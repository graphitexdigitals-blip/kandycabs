import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@kandy-cabs/db';
import {
  normalizePhoneNumber,
  isValidIndianPhoneNumber,
  verifyOtpHash,
  canBypassOtp,
  signAuthToken,
  UserRole,
} from '@kandy-cabs/shared';
import { setCorsHeaders, handleOptions } from '@/lib/cors';
import { invalidateDriverSessionCacheForUser } from '@/lib/driver-auth';
import { RealtimeEvents } from '@/lib/realtime-events';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return handleOptions();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { phone, otp, fullName, role, deviceId, forceLogoutOtherDevice } = body;

    if (!phone || !otp) {
      const res = NextResponse.json(
        { success: false, message: 'Phone number and OTP are required' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    if (!isValidIndianPhoneNumber(phone)) {
      const res = NextResponse.json(
        { success: false, message: 'Invalid phone number format' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    const normalizedPhone = normalizePhoneNumber(phone);
    const isMasterAdmin = normalizedPhone === '+919999999999' || normalizedPhone === '9999999999';

    // Retrieve active OTP record (unexpired and unused)
    const otpRecord = await prisma.otpVerification.findFirst({
      where: {
        phone: normalizedPhone,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    // 1234 / 0000 only work outside production, or for test accounts when ALLOW_TEST_ACCOUNTS=true
    const isDevBypass = canBypassOtp(normalizedPhone, otp);

    let isValid = false;
    if (isDevBypass) {
      isValid = true;
    } else if (otpRecord) {
      isValid = await verifyOtpHash(otp.trim(), otpRecord.otpHash);
    }

    if (!isValid) {
      const res = NextResponse.json(
        { success: false, message: 'Incorrect OTP. Please try again.' },
        { status: 400 }
      );
      return setCorsHeaders(res);
    }

    // Find or create User
    const existingUser = await prisma.user.findUnique({
      where: { phone: normalizedPhone },
      include: {
        customer: true,
        driver: true,
      },
    });

    const isDriverRole = role === 'DRIVER';

    // Check for single-device login conflict ONLY for Driver App logins
    // Customer App is allowed to be logged in on multiple devices simultaneously.
    // Note: Do this BEFORE marking the OTP as used so "Log In Here" (forceLogoutOtherDevice=true) can reuse the same OTP.
    if (isDriverRole && deviceId && existingUser && !isMasterAdmin) {
      if (
        existingUser.activeDeviceId &&
        existingUser.activeDeviceId !== deviceId &&
        !forceLogoutOtherDevice
      ) {
        const res = NextResponse.json(
          {
            success: false,
            code: 'ALREADY_LOGGED_IN_OTHER_DEVICE',
            message: 'This account is already logged in on another device. Do you want to log out the other device and continue here?',
          },
          { status: 409 }
        );
        return setCorsHeaders(res);
      }
    }

    // Mark OTP as used now that verification & device checks passed
    if (otpRecord) {
      await prisma.otpVerification.update({
        where: { id: otpRecord.id },
        data: { usedAt: new Date() },
      });
    }

    const isNewUser = !existingUser;
    const hasRegisteredName = !!(
      existingUser?.fullName &&
      existingUser.fullName !== 'Kandy Customer' &&
      existingUser.fullName.trim().length > 0
    );

    let user = existingUser;

    if (!user) {
      user = await prisma.user.create({
        data: {
          phone: normalizedPhone,
          fullName: isMasterAdmin ? 'Master Admin' : (fullName?.trim() || (isDriverRole ? 'New Driver Partner' : '')),
          roles: isMasterAdmin ? [UserRole.ADMIN] : (isDriverRole ? [UserRole.DRIVER] : [UserRole.CUSTOMER]),
          activeDeviceId: isDriverRole ? (deviceId || null) : null,
          sessionVersion: 1,
          customer: isMasterAdmin || isDriverRole
            ? undefined
            : {
                create: {},
              },
          driver: isDriverRole
            ? {
                create: {
                  licenseNumber: 'PENDING',
                  verificationStatus: 'PENDING',
                },
              }
            : undefined,
        },
        include: {
          customer: true,
          driver: true,
        },
      });
    } else if (isMasterAdmin && !user.roles.includes(UserRole.ADMIN)) {
      // Ensure Master Admin has ADMIN role
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          roles: [...user.roles, UserRole.ADMIN],
        },
        include: {
          customer: true,
          driver: true,
        },
      });
    } else if (isDriverRole) {
      // Ensure driver role and driver record exist
      if (!user.roles.includes(UserRole.DRIVER)) {
        await prisma.user.update({
          where: { id: user.id },
          data: { roles: [...user.roles, UserRole.DRIVER] },
        });
      }
      if (!user.driver) {
        await prisma.driver.create({
          data: {
            userId: user.id,
            licenseNumber: 'PENDING',
            verificationStatus: 'PENDING',
          },
        });
      }
      user = await prisma.user.findUnique({
        where: { id: user.id },
        include: { customer: true, driver: true },
      });
    } else if (!user.customer && user.roles.includes(UserRole.CUSTOMER)) {
      // Ensure customer record exists
      await prisma.customer.create({
        data: { userId: user.id },
      });
      user = await prisma.user.findUnique({
        where: { id: user.id },
        include: { customer: true, driver: true },
      });
    }

    if (!user) {
      const res = NextResponse.json(
        { success: false, message: 'Failed to retrieve or create user' },
        { status: 500 }
      );
      return setCorsHeaders(res);
    }

    // Track active devices:
    // - Drivers: single-device only -> ALWAYS increment sessionVersion (and update activeDeviceId) to invalidate old devices immediately
    // - Customers: multi-device allowed -> keep activeDevices list in customer.savedAddresses and do not invalidate old devices
    if (!isMasterAdmin) {
      if (isDriverRole) {
        const nextSessionVersion = (user.sessionVersion || 0) + 1;
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            ...(deviceId ? { activeDeviceId: deviceId } : {}),
            sessionVersion: nextSessionVersion,
          },
          include: {
            customer: true,
            driver: true,
          },
        });
        invalidateDriverSessionCacheForUser(user.id);
        if (user.driver?.id) {
          RealtimeEvents.kickDriverSession(user.driver.id, nextSessionVersion);
        }
      } else if (deviceId) {
        if (user.customer) {
          const existingSaved = (user.customer.savedAddresses as any) || {};
          const prevDevices: string[] = Array.isArray(existingSaved.activeDevices)
            ? existingSaved.activeDevices
            : [];
          const nextDevices = prevDevices.includes(deviceId)
            ? prevDevices
            : [...prevDevices, deviceId];
          await prisma.customer.update({
            where: { id: user.customer.id },
            data: {
              savedAddresses: {
                ...existingSaved,
                activeDevices: nextDevices,
              },
            },
          });
        }
        // NOTE: Do NOT touch user.activeDeviceId or user.sessionVersion here —
        // those are reserved exclusively for Driver App single-device enforcement
        // so logging into Customer App with the same phone never logs out Driver App.
      }
    }

    // Generate JWT token
    const token = await signAuthToken({
      userId: user.id,
      phone: user.phone,
      roles: user.roles as UserRole[],
      customerId: user.customer?.id || null,
      driverId: user.driver?.id || null,
      activeDeviceId: user.activeDeviceId || null,
      sessionVersion: user.sessionVersion || 1,
    });

    const userProfile = {
      id: user.id,
      phone: user.phone,
      fullName: user.fullName,
      preferredLanguage: ((user.customer?.savedAddresses as any)?.preferredLanguage) || null,
      roles: user.roles as UserRole[],
      createdAt: user.createdAt,
      customer: user.customer
        ? {
            id: user.customer.id,
            email: user.customer.email,
            savedAddresses: user.customer.savedAddresses,
          }
        : null,
      driver: user.driver
        ? {
            id: user.driver.id,
            licenseNumber: user.driver.licenseNumber,
            verificationStatus: user.driver.verificationStatus,
            onlineStatus: user.driver.onlineStatus,
            profilePhotoUrl: user.driver.profilePhotoUrl,
            licenseDocUrl: user.driver.licenseDocUrl,
            rcDocUrl: user.driver.rcDocUrl,
            insuranceDocUrl: user.driver.insuranceDocUrl,
            currentLat: user.driver.currentLat,
            currentLng: user.driver.currentLng,
          }
        : null,
    };

    const response = NextResponse.json(
      {
        success: true,
        token,
        user: userProfile,
        isNewUser,
        hasRegisteredName,
      },
      { status: 200 }
    );

    // Set httpOnly session cookie
    try {
      const cookieStore = cookies();
      cookieStore.set('kandy_session', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 30 * 24 * 60 * 60, // 30 days
      });
    } catch (_) {
      if (response.cookies && typeof response.cookies.set === 'function') {
        response.cookies.set({
          name: 'kandy_session',
          value: token,
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: 30 * 24 * 60 * 60, // 30 days
        });
      }
    }

    return setCorsHeaders(response);
  } catch (error: any) {
    console.error('Error in POST /api/auth/verify-otp:', error);
    const res = NextResponse.json(
      { success: false, message: error.message || 'Verification failed' },
      { status: 500 }
    );
    return setCorsHeaders(res);
  }
}
