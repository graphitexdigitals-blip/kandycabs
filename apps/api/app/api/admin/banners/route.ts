import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { prisma } from '@kandy-cabs/db';

export const dynamic = 'force-dynamic';

export interface BannerItem {
  id: string;
  badge?: string;
  tagline?: string;
  subTagline?: string;
  image: string;
  btnText?: string;
  redirectType?: 'NONE' | 'TRANSFER' | 'URL';
  category?: 'ONEWAY' | 'ROUND' | 'AIRPORT' | 'LOCAL' | 'CORPORATE' | 'TOUR' | '';
  bannerType?: 'APP_BANNER' | 'PROMO_GRAPHIC';
  showTextOverlay?: boolean;
  showCtaButton?: boolean;
  linkUrl?: string;
  isActive: boolean;
  order: number;
  createdAt: string;
}

const DEFAULT_BANNERS: BannerItem[] = [
  {
    id: 'banner-ev-cab',
    tagline: 'EV Cab Service - Coming Soon',
    image: '/images/banner-ev-cab.jpg',
    btnText: '',
    redirectType: 'NONE',
    category: '',
    bannerType: 'PROMO_GRAPHIC',
    showTextOverlay: false,
    showCtaButton: false,
    linkUrl: '',
    isActive: true,
    order: 1,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'banner-2',
    tagline: 'Mangaluru & Bengaluru Airports',
    image: '/images/banner-airport.jpg',
    btnText: '',
    redirectType: 'TRANSFER',
    category: 'AIRPORT',
    bannerType: 'PROMO_GRAPHIC',
    showTextOverlay: false,
    showCtaButton: false,
    linkUrl: '',
    isActive: true,
    order: 2,
    createdAt: new Date().toISOString(),
  },
];

const ROOT_DATA_FILE = path.join(process.cwd(), '..', '..', '.banners_store.json');
const ADMIN_DATA_FILE = path.join(process.cwd(), '.banners_store.json');
const WEB_DATA_FILE = path.join(process.cwd(), '..', 'web', '.banners_store.json');
const TMP_DATA_FILE = path.join('/tmp', '.banners_store.json');

async function getStoredBanners(): Promise<BannerItem[]> {
  // 1. Try Supabase Postgres via Prisma
  try {
    const setting = await prisma.systemSetting.findUnique({
      where: { key: 'banners' },
    });
    if (setting && Array.isArray(setting.value) && (setting.value as any[]).length > 0) {
      return setting.value as unknown as BannerItem[];
    }
  } catch (err) {
    console.error('Error reading banners from systemSetting DB:', err);
  }

  // 2. Fallback to local files
  const possiblePaths = [TMP_DATA_FILE, ROOT_DATA_FILE, ADMIN_DATA_FILE, WEB_DATA_FILE];
  for (const p of possiblePaths) {
    try {
      if (fs.existsSync(p)) {
        const data = fs.readFileSync(p, 'utf-8');
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (err) {
      console.error(`Error reading banner store from ${p}:`, err);
    }
  }
  return DEFAULT_BANNERS;
}

async function saveStoredBanners(banners: BannerItem[]) {
  // 1. Save to Supabase Postgres via Prisma
  try {
    await prisma.systemSetting.upsert({
      where: { key: 'banners' },
      update: { value: banners as any },
      create: { key: 'banners', value: banners as any },
    });
  } catch (err) {
    console.error('Error saving banners to systemSetting DB:', err);
  }

  // 2. Save to local files
  const jsonStr = JSON.stringify(banners, null, 2);
  const targets = [TMP_DATA_FILE, ROOT_DATA_FILE, ADMIN_DATA_FILE, WEB_DATA_FILE];
  for (const target of targets) {
    try {
      const dir = path.dirname(target);
      if (!fs.existsSync(dir)) {
        try {
          fs.mkdirSync(dir, { recursive: true });
        } catch {}
      }
      if (fs.existsSync(dir)) {
        fs.writeFileSync(target, jsonStr, 'utf-8');
      }
    } catch (err) {
      console.error(`Error saving banner file store to ${target}:`, err);
    }
  }
}

// GET /api/admin/banners
export async function GET(req: NextRequest) {
  try {
    const banners = await getStoredBanners();
    const sorted = [...banners].sort((a, b) => (a.order || 0) - (b.order || 0));
    return NextResponse.json({ banners: sorted }, { status: 200 });
  } catch (error) {
    console.error('Error fetching banners:', error);
    return NextResponse.json({ banners: DEFAULT_BANNERS }, { status: 200 });
  }
}

// POST /api/admin/banners (Create or Update)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, tagline, image, redirectType, category, linkUrl, isActive, order } = body;

    if (!image) {
      return NextResponse.json(
        { error: 'Banner image is required.' },
        { status: 400 }
      );
    }

    let banners = await getStoredBanners();
    const rawLinkUrl = (linkUrl || '').trim();
    const resolvedRedirectType: 'NONE' | 'TRANSFER' | 'URL' =
      redirectType === 'NONE' || redirectType === 'TRANSFER' || redirectType === 'URL'
        ? redirectType
        : rawLinkUrl
        ? 'URL'
        : category
        ? 'TRANSFER'
        : 'NONE';

    if (resolvedRedirectType === 'URL' && !rawLinkUrl) {
      return NextResponse.json(
        { error: 'Please enter a website URL link for this banner.' },
        { status: 400 }
      );
    }

    const resolvedCategory: BannerItem['category'] =
      resolvedRedirectType === 'TRANSFER' ? (category || 'ONEWAY') : '';
    const resolvedLinkUrl = resolvedRedirectType === 'URL' ? rawLinkUrl : '';

    if (id) {
      // Update existing
      const index = banners.findIndex((b) => b.id === id);
      if (index !== -1) {
        banners[index] = {
          ...banners[index],
          tagline: tagline !== undefined ? tagline : banners[index].tagline,
          image: image || banners[index].image,
          btnText: '',
          redirectType: resolvedRedirectType,
          category: resolvedCategory,
          bannerType: 'PROMO_GRAPHIC',
          showTextOverlay: false,
          showCtaButton: false,
          linkUrl: resolvedLinkUrl,
          isActive: isActive !== undefined ? isActive : banners[index].isActive,
          order: order !== undefined ? Number(order) : banners[index].order,
        };
      } else {
        banners.push({
          id,
          tagline: tagline || '',
          image,
          btnText: '',
          redirectType: resolvedRedirectType,
          category: resolvedCategory,
          bannerType: 'PROMO_GRAPHIC',
          showTextOverlay: false,
          showCtaButton: false,
          linkUrl: resolvedLinkUrl,
          isActive: isActive !== undefined ? isActive : true,
          order: order !== undefined ? Number(order) : banners.length + 1,
          createdAt: new Date().toISOString(),
        });
      }
    } else {
      // Create new
      const newBanner: BannerItem = {
        id: `banner-${Date.now()}`,
        tagline: tagline || '',
        image,
        btnText: '',
        redirectType: resolvedRedirectType,
        category: resolvedCategory,
        bannerType: 'PROMO_GRAPHIC',
        showTextOverlay: false,
        showCtaButton: false,
        linkUrl: resolvedLinkUrl,
        isActive: isActive !== undefined ? isActive : true,
        order: order !== undefined ? Number(order) : banners.length + 1,
        createdAt: new Date().toISOString(),
      };
      banners.push(newBanner);
    }

    await saveStoredBanners(banners);
    return NextResponse.json({ success: true, banners }, { status: 200 });
  } catch (error: any) {
    console.error('Error saving banner:', error);
    return NextResponse.json({ error: error.message || 'Failed to save banner' }, { status: 500 });
  }
}

// DELETE /api/admin/banners
export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Banner ID is required' }, { status: 400 });
    }

    let banners = await getStoredBanners();
    banners = banners.filter((b) => b.id !== id);
    await saveStoredBanners(banners);

    return NextResponse.json({ success: true, banners }, { status: 200 });
  } catch (error: any) {
    console.error('Error deleting banner:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete banner' }, { status: 500 });
  }
}
