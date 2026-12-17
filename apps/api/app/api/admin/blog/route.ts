import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { resolveImageUrlAsync } from '@/lib/resolveImageUrl';

export const dynamic = 'force-dynamic';

function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[\s\W-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function calculateReadTime(content: string): number {
  const words = content.replace(/<[^>]*>/g, '').trim().split(/\s+/).length;
  return Math.max(1, Math.round(words / 200));
}

// GET /api/admin/blog
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search')?.trim();
    const status = searchParams.get('status')?.toUpperCase();
    const category = searchParams.get('category')?.trim();

    const where: any = {};

    if (status === 'PUBLISHED') {
      where.published = true;
    } else if (status === 'DRAFT') {
      where.published = false;
    }

    if (category && category !== 'ALL') {
      where.category = { equals: category, mode: 'insensitive' };
    }

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
        { excerpt: { contains: search, mode: 'insensitive' } },
        { keywords: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [posts, totalPublished, totalDrafts] = await Promise.all([
      prisma.blogPost.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.blogPost.count({ where: { published: true } }),
      prisma.blogPost.count({ where: { published: false } }),
    ]);

    const resolvedPosts = await Promise.all(
      posts.map(async (p) => ({
        ...p,
        coverImage: p.coverImage
          ? (await resolveImageUrlAsync(p.coverImage)) || p.coverImage
          : p.coverImage,
      }))
    );

    return NextResponse.json({
      success: true,
      posts: resolvedPosts,
      total: resolvedPosts.length,
      counts: {
        all: totalPublished + totalDrafts,
        published: totalPublished,
        drafts: totalDrafts,
      },
    });
  } catch (error: any) {
    console.error('Admin blog list error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to list blog posts' },
      { status: 500 }
    );
  }
}

// POST /api/admin/blog
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      title,
      slug: userSlug,
      excerpt,
      content,
      coverImage,
      author,
      category,
      tags,
      metaTitle,
      metaDescription,
      keywords,
      targetRoute,
      published,
    } = body;

    if (!title || !title.trim()) {
      return NextResponse.json(
        { success: false, error: 'Title is required' },
        { status: 400 }
      );
    }

    if (!content || !content.trim()) {
      return NextResponse.json(
        { success: false, error: 'Content is required' },
        { status: 400 }
      );
    }

    let finalSlug = slugify(userSlug || title);
    if (!finalSlug) {
      finalSlug = `post-${Date.now()}`;
    }

    // Ensure unique slug
    const existing = await prisma.blogPost.findUnique({
      where: { slug: finalSlug },
    });
    if (existing) {
      finalSlug = `${finalSlug}-${Date.now().toString().slice(-4)}`;
    }

    const isPublished = Boolean(published);
    const readTime = calculateReadTime(content);

    const post = await prisma.blogPost.create({
      data: {
        title: title.trim(),
        slug: finalSlug,
        excerpt: excerpt?.trim() || null,
        content: content.trim(),
        coverImage: coverImage?.trim() || '/images/banner-airport.jpg',
        author: author?.trim() || 'Kandy Cabs Team',
        category: category?.trim() || 'Travel Guide',
        tags: Array.isArray(tags) ? tags : typeof tags === 'string' ? tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
        metaTitle: metaTitle?.trim() || title.trim(),
        metaDescription: metaDescription?.trim() || excerpt?.trim() || title.trim(),
        keywords: keywords?.trim() || null,
        targetRoute: targetRoute?.trim() || null,
        published: isPublished,
        publishedAt: isPublished ? new Date() : null,
        readTimeMinutes: readTime,
      },
    });

    return NextResponse.json({ success: true, post });
  } catch (error: any) {
    console.error('Admin blog create error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to create blog post' },
      { status: 500 }
    );
  }
}
