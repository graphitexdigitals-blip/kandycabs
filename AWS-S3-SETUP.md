# KANDY CABS – Amazon S3 Storage & Lifecycle Setup

## 1. Bucket Configuration
- **Region:** `ap-south-1` (Mumbai) — lowest latency to Indian users and Supabase.
- **Public Access:** **Block ALL public access** (`BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets` = ON).
- **Encryption:** SSE-S3 (`AES256`) enabled by default.

## 2. Folder / Object Key Hierarchy
```text
s3://<kandy-cabs-storage-bucket>/
├── temporary/                    # Auto-deleted after 7 days via S3 Lifecycle Rule
│   ├── trip-images/
│   ├── odometer-photos/
│   ├── verification/
│   └── temporary-documents/
├── permanent/                    # Never deleted by lifecycle rule
│   ├── customer-profiles/
│   ├── driver-profiles/
│   ├── vehicle-images/
│   └── blog/
└── invoices/                     # Never deleted by lifecycle rule
```

## 3. S3 Lifecycle Rule (7-Day Auto-Deletion)
Create **one** Lifecycle Rule in the S3 Console:
- **Rule name:** `expire-temporary-uploads-7-days`
- **Scope:** Limit the scope of this rule using one or more filters -> Prefix: `temporary/`
- **Action:** Expire current versions of objects -> **7** days after object creation.
- **Noncurrent / incomplete multipart uploads:** Abort incomplete multipart uploads after **1** day.

> Because the filter is strictly `temporary/`, objects under `permanent/` and `invoices/` are **never** touched.

## 4. IAM Policy for Backend EC2 Instance Role
Attach an IAM Role (e.g., `kandy-backend-ec2-role`) to the **Backend EC2** instance with this least-privilege policy (replace `<BUCKET_NAME>`):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "KandyCabsS3ObjectAccess",
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:DeleteObject"
      ],
      "Resource": "arn:aws:s3:::<BUCKET_NAME>/*"
    },
    {
      "Sid": "KandyCabsS3BucketList",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::<BUCKET_NAME>"
    }
  ]
}
```

> Do **not** embed `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` in source code, `.env` files on Frontend EC2, or mobile app builds. The AWS SDK v3 on Backend EC2 automatically uses the attached EC2 IAM Instance Role.

## 5. Bucket CORS Configuration (For Direct Presigned PUT Uploads)
```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedOrigins": [
      "https://kandycabs.in",
      "https://admin.kandycabs.in"
    ],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```
*(Mobile apps send direct `PUT` requests to presigned URLs without browser CORS headers.)*
