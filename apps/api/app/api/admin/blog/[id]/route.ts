import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';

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

// GET /api/admin/blog/[id]
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const post = await prisma.blogPost.findUnique({
      where: { id: params.id },
    });

    if (!post) {
      return NextResponse.json(
        { success: false, error: 'Post not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, post });
  } catch (error: any) {
    console.error('Admin blog get error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to get post' },
      { status: 500 }
    );
  }
}

// PUT /api/admin/blog/[id]
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const body = await req.json();
    const existing = await prisma.blogPost.findUnique({
      where: { id: params.id },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Post not found' },
        { status: 404 }
      );
    }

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

    let finalSlug = existing.slug;
    if (userSlug && userSlug.trim() && userSlug !== existing.slug) {
      finalSlug = slugify(userSlug);
      // check clash
      const clash = await prisma.blogPost.findFirst({
        where: { slug: finalSlug, id: { not: existing.id } },
      });
      if (clash) {
        finalSlug = `${finalSlug}-${Date.now().toString().slice(-4)}`;
      }
    }

    const isPublished = published !== undefined ? Boolean(published) : existing.published;
    const finalContent = content !== undefined ? content.trim() : existing.content;
    const readTime = calculateReadTime(finalContent);

    // If publishing for the first time
    const publishedAt =
      isPublished && !existing.publishedAt ? new Date() : isPublished ? existing.publishedAt : null;

    const updated = await prisma.blogPost.update({
      where: { id: params.id },
      data: {
        title: title !== undefined ? title.trim() : existing.title,
        slug: finalSlug,
        excerpt: excerpt !== undefined ? excerpt?.trim() : existing.excerpt,
        content: finalContent,
        coverImage: coverImage !== undefined ? coverImage?.trim() : existing.coverImage,
        author: author !== undefined ? author?.trim() : existing.author,
        category: category !== undefined ? category?.trim() : existing.category,
        tags:
          tags !== undefined
            ? Array.isArray(tags)
              ? tags
              : typeof tags === 'string'
              ? tags.split(',').map((t: string) => t.trim()).filter(Boolean)
              : []
            : existing.tags,
        metaTitle: metaTitle !== undefined ? metaTitle?.trim() : existing.metaTitle,
        metaDescription:
          metaDescription !== undefined ? metaDescription?.trim() : existing.metaDescription,
        keywords: keywords !== undefined ? keywords?.trim() : existing.keywords,
        targetRoute: targetRoute !== undefined ? targetRoute?.trim() : existing.targetRoute,
        published: isPublished,
        publishedAt,
        readTimeMinutes: readTime,
      },
    });

    return NextResponse.json({ success: true, post: updated });
  } catch (error: any) {
    console.error('Admin blog update error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update post' },
      { status: 500 }
    );
  }
}

// DELETE /api/admin/blog/[id]
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await prisma.blogPost.delete({
      where: { id: params.id },
    });

    return NextResponse.json({ success: true, message: 'Post deleted successfully' });
  } catch (error: any) {
    console.error('Admin blog delete error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to delete post' },
      { status: 500 }
    );
  }
}
