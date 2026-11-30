import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';

export const dynamic = 'force-dynamic';

// GET /api/blog
// Query params: page, limit, category, search, tag
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get('slug');

    // If slug is provided as query param, return single post
    if (slug) {
      const post = await prisma.blogPost.findUnique({
        where: { slug },
      });

      if (!post || !post.published) {
        return NextResponse.json(
          { success: false, error: 'Post not found or unpublished' },
          { status: 404 }
        );
      }

      // Increment view count asynchronously
      try {
        await prisma.blogPost.update({
          where: { id: post.id },
          data: { views: { increment: 1 } },
        });
      } catch {
        // ignore view increment error
      }

      return NextResponse.json({ success: true, post });
    }

    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '9', 10)));
    const skip = (page - 1) * limit;
    const category = searchParams.get('category')?.trim();
    const search = searchParams.get('search')?.trim();
    const tag = searchParams.get('tag')?.trim();

    const where: any = {
      published: true,
    };

    if (category && category !== 'ALL') {
      where.category = { equals: category, mode: 'insensitive' };
    }

    if (tag) {
      where.tags = { has: tag };
    }

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { excerpt: { contains: search, mode: 'insensitive' } },
        { content: { contains: search, mode: 'insensitive' } },
        { keywords: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [posts, total, categoriesCount] = await Promise.all([
      prisma.blogPost.findMany({
        where,
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          title: true,
          slug: true,
          excerpt: true,
          coverImage: true,
          author: true,
          category: true,
          tags: true,
          metaTitle: true,
          metaDescription: true,
          readTimeMinutes: true,
          views: true,
          publishedAt: true,
          createdAt: true,
        },
      }),
      prisma.blogPost.count({ where }),
      prisma.blogPost.groupBy({
        by: ['category'],
        where: { published: true },
        _count: true,
      }),
    ]);

    const categories = categoriesCount.map((c) => ({
      name: c.category,
      count: c._count,
    }));

    return NextResponse.json({
      success: true,
      posts,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      categories,
    });
  } catch (error: any) {
    console.error('Failed to fetch blog posts:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
