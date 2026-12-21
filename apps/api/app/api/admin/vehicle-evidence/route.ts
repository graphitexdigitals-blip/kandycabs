import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import {
  normalizePhoneNumber,
  UserRole,
  DriverVerificationStatus,
  VehicleCategory,
  FuelType,
} from '@kandy-cabs/shared';
import { getExpiringDocuments } from '@/lib/documentExpiry';
import { resolveStoredAssetUrl } from '@/lib/supabase-storage';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || 'ALL';

    const whereClause: any = {
      deletedAt: null,
    };
    if (status === 'PENDING') {
      whereClause.OR = [
        { verificationStatus: DriverVerificationStatus.PENDING },
        { payoutStatus: 'PENDING' },
      ];
    } else if (status === 'ONLINE') {
      whereClause.onlineStatus = true;
    } else if (status !== 'ALL' && status !== 'EXPIRING') {
      whereClause.verificationStatus = status;
    }

    const drivers = await prisma.driver.findMany({
      where: whereClause,
      orderBy: { user: { createdAt: 'desc' } },
      include: {
        user: { select: { fullName: true, phone: true, createdAt: true } },
        vehicles: {
          where: { deletedAt: null },
          select: {
            id: true,
            category: true,
            fuelType: true,
            seatCount: true,
            plateNumber: true,
          },
        },
      },
    });

    const formattedDrivers = await Promise.all(drivers.map(async (d) => {
      let docDates: Record<string, any> = {};
      let extraDocs: Record<string, any> = {};

      let carModel: string | null = null;
      let carriageCapacity: string | null = null;

      if (d.adminNotes) {
        const modelMatch = d.adminNotes.match(/\[Car Model:\s*([^\]]+)\]/);
        if (modelMatch && modelMatch[1]) carModel = modelMatch[1].trim();

        const carriageMatch = d.adminNotes.match(/\[Luggage\/Carriage:\s*([^\]]+)\]/);
        if (carriageMatch && carriageMatch[1]) carriageCapacity = carriageMatch[1].trim();

        const datesMatch = d.adminNotes.match(/\[DocDates:\s*(\{.*?\})\]/);
        if (datesMatch && datesMatch[1]) {
          try {
            docDates = JSON.parse(datesMatch[1]);
          } catch {}
        }

        const extraMatch = d.adminNotes.match(/\[ExtraDocs:\s*(\{.*?\})\]/);
        if (extraMatch && extraMatch[1]) {
          try {
            extraDocs = JSON.parse(extraMatch[1]);
            if (!docDates || Object.keys(docDates).length === 0) {
              if (extraDocs.docDates) docDates = extraDocs.docDates;
            }
          } catch {}
        }
      }

      let multiVehicles: any[] = [];
      let profileExtra: Record<string, any> = {};
      if (d.adminNotes) {
        const multiMatch = d.adminNotes.match(/\[MultiVehicles:\s*(\[[\s\S]*?\])\]/);
        if (multiMatch && multiMatch[1]) {
          try {
            multiVehicles = JSON.parse(multiMatch[1]);
          } catch {}
        }

        const profileMatch = d.adminNotes.match(/\[ProfileExtra:\s*(\{.*?\})\]/);
        if (profileMatch && profileMatch[1]) {
          try {
            profileExtra = JSON.parse(profileMatch[1]);
          } catch {}
        }
      }

      let languages: string[] = [];
      if (d.adminNotes) {
        const langMatch = d.adminNotes.match(/\[Languages:\s*(\[[\s\S]*?\])\]/);
        if (langMatch && langMatch[1]) {
          try {
            const parsed = JSON.parse(langMatch[1]);
            if (Array.isArray(parsed)) languages = parsed;
          } catch {}
        }
      }
      if (languages.length === 0 && Array.isArray(profileExtra.languages)) {
        languages = profileExtra.languages;
      }

      const expiringDocuments = getExpiringDocuments(docDates, 5);

      const [
        signedProfilePhotoUrl,
        signedLicenseDocUrl,
        signedRcDocUrl,
        signedInsuranceDocUrl,
        signedAadhaarDocUrl,
        signedPanDocUrl,
        signedFitnessDocUrl,
        signedTaxDocUrl,
        signedPermitDocUrl,
        signedPucDocUrl,
        signedVehiclePhotos,
      ] = await Promise.all([
        resolveStoredAssetUrl(d.profilePhotoUrl),
        resolveStoredAssetUrl(d.licenseDocUrl),
        resolveStoredAssetUrl(d.rcDocUrl),
        resolveStoredAssetUrl(d.insuranceDocUrl),
        resolveStoredAssetUrl(extraDocs.aadhaarDocUrl || null),
        resolveStoredAssetUrl(extraDocs.panDocUrl || null),
        resolveStoredAssetUrl(extraDocs.fitnessDocUrl || null),
        resolveStoredAssetUrl(extraDocs.taxDocUrl || null),
        resolveStoredAssetUrl(extraDocs.permitDocUrl || null),
        resolveStoredAssetUrl(extraDocs.pucDocUrl || null),
        Promise.all((d.vehiclePhotos || []).map((p) => resolveStoredAssetUrl(p).then((u) => u || ''))),
      ]);

      return {
        driverId: d.id,
        userId: d.userId,
        fullName: d.user.fullName,
        phone: d.user.phone,
        languages,
        email: profileExtra.email || null,
        altPhone: profileExtra.altPhone || profileExtra.emergencyContact || null,
        emergencyContact: profileExtra.emergencyContact || profileExtra.altPhone || null,
        city: profileExtra.city || null,
        address: profileExtra.address || null,
        experienceYears: profileExtra.experienceYears || null,
        licenseNumber: d.licenseNumber,
        profilePhotoUrl: signedProfilePhotoUrl,
        licenseDocUrl: signedLicenseDocUrl,
        rcDocUrl: signedRcDocUrl,
        insuranceDocUrl: signedInsuranceDocUrl,
        aadhaarDocUrl: signedAadhaarDocUrl,
        panDocUrl: signedPanDocUrl,
        fitnessDocUrl: signedFitnessDocUrl,
        taxDocUrl: signedTaxDocUrl,
        permitDocUrl: signedPermitDocUrl,
        pucDocUrl: signedPucDocUrl,
        vehiclePhotos: signedVehiclePhotos,
        verificationStatus: d.verificationStatus,
        adminNotes: d.adminNotes,
        onlineStatus: d.onlineStatus,
        payoutMethod: d.payoutMethod || 'BANK',
        bankAccountHolderName: d.bankAccountHolderName || null,
        bankAccountNumber: d.bankAccountNumber || null,
        bankIfsc: d.bankIfsc || null,
        bankName: d.bankName || null,
        payoutUpiId: d.payoutUpiId || null,
        payoutPhone: d.payoutPhone || null,
        payoutEmail: d.payoutEmail || null,
        payoutStatus: d.payoutStatus || 'PENDING',
        carModel,
        carriageCapacity,
        vehicle: d.vehicles[0] || null,
        vehicles: d.vehicles,
        vehiclesList: multiVehicles.length > 0 ? multiVehicles : (d.vehicles.length > 0 ? d.vehicles.map((v, i) => ({
          id: v.id || `veh-${i + 1}`,
          plateNumber: v.plateNumber && v.plateNumber !== 'PENDING' && !v.plateNumber.startsWith('KA 01 TR 0000') ? v.plateNumber : '',
          category: v.category || 'SEDAN',
          carModel: carModel || '',
          fuelType: v.fuelType || 'DIESEL',
          carriageCapacity: carriageCapacity || 'No',
          rcDocUrl: signedRcDocUrl || null,
          insuranceDocUrl: signedInsuranceDocUrl || null,
          fitnessDocUrl: signedFitnessDocUrl || null,
          taxDocUrl: signedTaxDocUrl || null,
          permitDocUrl: signedPermitDocUrl || null,
          pucDocUrl: signedPucDocUrl || null,
          docDates: (docDates && Object.keys(docDates).length > 0) ? docDates : (extraDocs.docDates || {}),
        })) : []),
        docDates,
        expiringDocuments,
        hasExpiringDocs: expiringDocuments.length > 0,
        createdAt: d.user.createdAt.toISOString(),
      };
    }));

    // Only show drivers in Vehicle & Driver KYC Review who have actually submitted their name, phone & KYC/vehicle details
    // (or are already APPROVED / REJECTED). Hide incomplete login-only placeholder accounts ("Driver Partner").
    const PLACEHOLDER_NAMES = new Set([
      'driver partner',
      'kandy driver',
      'driver',
      'new driver',
      'kandy customer',
      'valued customer',
      'customer',
    ]);

    const submittedDrivers = formattedDrivers.filter((d) => {
      if (d.verificationStatus === 'APPROVED' || d.verificationStatus === 'REJECTED') {
        return true;
      }
      const nameClean = (d.fullName || '').trim().toLowerCase();
      const hasRealName = nameClean.length > 0 && !PLACEHOLDER_NAMES.has(nameClean);
      const hasPhone = Boolean((d.phone || '').replace(/\D/g, '').length >= 10);
      const hasAnyUploadedDoc = Boolean(
        d.licenseDocUrl ||
          d.rcDocUrl ||
          d.insuranceDocUrl ||
          d.aadhaarDocUrl ||
          d.panDocUrl ||
          d.profilePhotoUrl ||
          (Array.isArray(d.vehiclePhotos) && d.vehiclePhotos.length > 0)
      );
      const hasRealLicense = Boolean(
        d.licenseNumber &&
          d.licenseNumber.trim().length > 0 &&
          d.licenseNumber.trim().toUpperCase() !== 'PENDING'
      );
      const hasRealPlate = Boolean(
        d.vehiclesList?.some(
          (v: any) =>
            v?.plateNumber &&
            String(v.plateNumber).trim().length > 0 &&
            String(v.plateNumber).trim().toUpperCase() !== 'PENDING' &&
            String(v.plateNumber).trim().toUpperCase() !== 'KA 19 2025'
        )
      );

      return hasRealName && hasPhone && hasAnyUploadedDoc && (hasRealLicense || hasRealPlate);
    });

    const counts = {
      all: submittedDrivers.length,
      online: submittedDrivers.filter((d) => Boolean(d.onlineStatus)).length,
      pending: submittedDrivers.filter(
        (d) => d.verificationStatus === 'PENDING' || d.payoutStatus === 'PENDING'
      ).length,
      approved: submittedDrivers.filter((d) => d.verificationStatus === 'APPROVED').length,
      rejected: submittedDrivers.filter((d) => d.verificationStatus === 'REJECTED').length,
      expiringSoon: submittedDrivers.filter((d) => d.hasExpiringDocs).length,
    };

    const finalDrivers = status === 'EXPIRING'
      ? submittedDrivers.filter((d) => d.hasExpiringDocs)
      : status === 'ONLINE'
      ? submittedDrivers.filter((d) => Boolean(d.onlineStatus))
      : submittedDrivers;

    return NextResponse.json({
      success: true,
      counts,
      drivers: finalDrivers,
    });
  } catch (error: any) {
    console.error('Error fetching vehicle evidence:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to fetch vehicle evidence' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { fullName, phone, licenseNumber, category, carModel, plateNumber, fuelType } = body;

    if (!fullName || !phone) {
      return NextResponse.json(
        { error: 'Full name and mobile number are required' },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePhoneNumber(phone);

    // 1. Create or update User
    const user = await prisma.user.upsert({
      where: { phone: normalizedPhone },
      update: {
        fullName,
        roles: { set: [UserRole.DRIVER] },
      },
      create: {
        phone: normalizedPhone,
        fullName,
        roles: [UserRole.DRIVER],
      },
    });

    // 2. Create or update Driver in PENDING status for document upload
    const trimmedCarModel = typeof carModel === 'string' ? carModel.trim() : '';
    const existingDriver = await prisma.driver.findUnique({
      where: { userId: user.id },
      select: { adminNotes: true },
    });
    let nextAdminNotes = existingDriver?.adminNotes || '';
    if (trimmedCarModel) {
      if (/\[Car Model:\s*[^\]]*\]/.test(nextAdminNotes)) {
        nextAdminNotes = nextAdminNotes.replace(/\[Car Model:\s*[^\]]*\]/, `[Car Model: ${trimmedCarModel}]`);
      } else {
        nextAdminNotes = `${nextAdminNotes ? `${nextAdminNotes} ` : ''}[Car Model: ${trimmedCarModel}]`;
      }
    }

    const driver = await prisma.driver.upsert({
      where: { userId: user.id },
      update: {
        licenseNumber: licenseNumber?.trim() || 'PENDING',
        verificationStatus: DriverVerificationStatus.PENDING,
        onlineStatus: false,
        ...(trimmedCarModel ? { adminNotes: nextAdminNotes } : {}),
      },
      create: {
        userId: user.id,
        licenseNumber: licenseNumber?.trim() || 'PENDING',
        verificationStatus: DriverVerificationStatus.PENDING,
        onlineStatus: false,
        ...(trimmedCarModel ? { adminNotes: nextAdminNotes } : {}),
      },
    });

    // 3. Create or attach Vehicle only if category, carModel, or plateNumber was provided by admin
    if (category || trimmedCarModel || plateNumber) {
      const vehicleCat = (category as VehicleCategory) || VehicleCategory.SEDAN;
      const vehicleFuel = (fuelType as FuelType) || FuelType.DIESEL;

      const fleetConfig = await prisma.fleetCategory.findUnique({
        where: { category: vehicleCat },
      });

      const baseFare = fleetConfig
        ? vehicleFuel === FuelType.CNG
          ? fleetConfig.cngRate
          : vehicleFuel === FuelType.PETROL
          ? fleetConfig.petrolRate
          : fleetConfig.dieselRate
        : 13.0;

      await prisma.vehicle.create({
        data: {
          driverId: driver.id,
          category: vehicleCat,
          fuelType: vehicleFuel,
          seatCount: fleetConfig?.seatCount || (vehicleCat === VehicleCategory.SUV_PREMIUM ? 7 : vehicleCat === VehicleCategory.SUV ? 6 : 4),
          baseFarePerKm: baseFare || 14.0,
          extraKmRate: fleetConfig?.extraKmRate || 14.0,
          driverAllowance: fleetConfig?.driverAllowance || 300.0,
          plateNumber: plateNumber?.trim() ? plateNumber.trim().toUpperCase() : null,
        },
      });
    }

    return NextResponse.json({
      success: true,
      message: 'Driver account registered in Pending state. Driver can now log into the Driver App and upload documents.',
      driverId: driver.id,
    });
  } catch (error: any) {
    console.error('Error adding driver:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to add driver' },
      { status: 500 }
    );
  }
}
