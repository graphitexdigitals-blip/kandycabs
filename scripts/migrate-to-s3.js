/**
 * Safe Migration Script: Existing Base64 / Supabase / Local Uploads -> Amazon S3
 *
 * Usage:
 *   Dry run (default, no DB or S3 writes):
 *     node scripts/migrate-to-s3.js
 *
 *   Apply migration (requires DATABASE_URL, AWS_REGION, AWS_S3_BUCKET, and IAM Role/creds):
 *     node scripts/migrate-to-s3.js --apply
 *
 * Never deletes existing Supabase Storage objects during migration.
 */

const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

const APPLY = process.argv.includes('--apply');
const prisma = new PrismaClient();

function isBase64DataUri(val) {
  return typeof val === 'string' && /^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/.test(val);
}

function isS3Key(val) {
  return (
    typeof val === 'string' &&
    (val.startsWith('temporary/') || val.startsWith('permanent/') || val.startsWith('invoices/'))
  );
}

async function uploadToS3(s3, bucket, key, buffer, contentType) {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    })
  );
  return key;
}

async function resolveBuffer(val) {
  if (isBase64DataUri(val)) {
    const match = val.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
    return { mime: match[1], buffer: Buffer.from(match[2], 'base64') };
  }
  if (typeof val === 'string' && val.startsWith('/uploads/')) {
    const localPath = path.join(process.cwd(), 'apps', 'api', 'public', val.replace(/^\//, ''));
    if (fs.existsSync(localPath)) {
      const ext = path.extname(localPath).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return { mime, buffer: fs.readFileSync(localPath) };
    }
  }
  if (typeof val === 'string' && (val.startsWith('http://') || val.startsWith('https://'))) {
    const res = await fetch(val);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    const mime = res.headers.get('content-type') || 'image/jpeg';
    return { mime, buffer: Buffer.from(arr) };
  }
  return null;
}

async function main() {
  const bucket = process.env.AWS_S3_BUCKET;
  const region = process.env.AWS_REGION || 'ap-south-1';

  if (APPLY && !bucket) {
    throw new Error('AWS_S3_BUCKET is required when running with --apply');
  }

  const s3 = APPLY ? new S3Client({ region }) : null;
  let migratedCount = 0;

  console.log(`=== Kandy Cabs S3 Migration (${APPLY ? 'APPLY' : 'DRY-RUN'}) ===`);

  const drivers = await prisma.driver.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      profilePhotoUrl: true,
      licenseDocUrl: true,
      rcDocUrl: true,
      insuranceDocUrl: true,
      vehiclePhotos: true,
    },
  });

  for (const d of drivers) {
    const updates = {};
    const fields = [
      ['profilePhotoUrl', 'permanent/driver-profiles'],
      ['licenseDocUrl', 'temporary/verification'],
      ['rcDocUrl', 'temporary/verification'],
      ['insuranceDocUrl', 'temporary/verification'],
    ];

    for (const [field, folder] of fields) {
      const val = d[field];
      if (!val || isS3Key(val)) continue;
      if (APPLY) {
        const resolved = await resolveBuffer(val);
        if (resolved) {
          const ext = resolved.mime.includes('pdf') ? 'pdf' : resolved.mime.includes('png') ? 'png' : 'jpg';
          const key = `${folder}/${d.id}/${field}_${Date.now()}.${ext}`;
          await uploadToS3(s3, bucket, key, resolved.buffer, resolved.mime);
          updates[field] = key;
          migratedCount++;
        }
      } else {
        console.log(`[DRY-RUN] Driver ${d.id}.${field} -> ${folder}/${d.id}/...`);
        migratedCount++;
      }
    }

    if (APPLY && Object.keys(updates).length > 0) {
      await prisma.driver.update({ where: { id: d.id }, data: updates });
    }
  }

  console.log(`=== Completed (${APPLY ? 'Migrated' : 'Would migrate'}: ${migratedCount} asset(s)) ===`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
