# Blog & SEO CMS

Integrated Content Management System and search engine optimization infrastructure.

## What It Is
- **Database Model**: `BlogPost` in `packages/db/prisma/schema.prisma` stores title, slug, HTML content, excerpt, category, author, tags, metaTitle, metaDescription, keywords, targetRoute, and publication state.
- **Backend API**:
  - Public: `GET /api/blog` (paginated, categorized) & `GET /api/blog/[slug]` (increments view count, fetches related posts). Whitelisted in `apps/api/middleware.ts`.
  - Admin: `GET/POST /api/admin/blog` & `GET/PUT/DELETE /api/admin/blog/[id]` (protected with admin auth).
- **Admin Panel CMS**: Located at `apps/admin/app/blog/page.tsx`. Offers article list, live Google SERP preview, cover image picker with presets, category filtering, and status toggle.
- **Web App**:
  - Blog Index: `apps/web/app/blog/page.tsx` with category tabs and search.
  - Detail Post: `apps/web/app/blog/[slug]/page.tsx` with dynamic `generateMetadata`, JSON-LD `Article` and `BreadcrumbList` schema, and embedded booking CTA.
  - SEO Tools: `apps/web/app/sitemap.ts` (dynamic sitemap including all live articles) and `apps/web/app/robots.ts`.

## Constraints & Notes
- Public blog routes must stay in `PUBLIC_PATHS` in `apps/api/middleware.ts`.
- Slugs are auto-generated from titles and enforced unique at DB level.
