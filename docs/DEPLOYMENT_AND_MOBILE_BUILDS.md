# Deployment, Disaster Recovery & Mobile Release Guide

## 1. AWS Production Topology (`ap-south-1` Mumbai — DPDP Data Residency)

1. **Compute:** AWS ECS Fargate services in private subnets behind an HTTPS Application Load Balancer (`infrastructure/terraform/main.tf`):
   - `eduops-backend` (NestJS API + BullMQ outbox workers)
   - `eduops-ai-services` (Python FastAPI + OR-Tools + scikit-learn, internal ALB/CloudMap target only; never publicly exposed)
2. **Data Tier:**
   - **Amazon RDS PostgreSQL 16** (Multi-AZ, KMS-encrypted at rest, automated 35-day point-in-time recovery). Ensure the application DB user runs as `NOSUPERUSER NOBYPASSRLS` so PostgreSQL `FORCE ROW LEVEL SECURITY` remains enforced even during coding regressions.
   - **Amazon ElastiCache Redis 7** (TLS in transit, auth token enabled).
   - **Amazon S3 Private Bucket** (`BlockPublicAcls=true`, SSE-KMS, versioning enabled, accessed exclusively via short-lived pre-signed URLs).
3. **Secrets & Observability:**
   - Store `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `TENANT_SECRETS_ENCRYPTION_KEY`, `QR_SIGNING_PRIVATE_KEY`, `INTERNAL_AI_HMAC_SECRET`, LLM provider API keys, and payment gateway secrets in **AWS Secrets Manager** (never commit credentials to Git).
   - Export structured correlation-ID logs to CloudWatch / OpenTelemetry and attach `SENTRY_DSN` for exception alerting.

## 2. Automated Database Backup & Recovery Drill

1. Verify automated RDS snapshot & PITR retention (`>= 30 days`) or run scheduled encrypted `pg_dump`:
   ```bash
   pg_dump "$DIRECT_DATABASE_URL" --format=custom --no-owner --file=eduops_backup.dump
   aws s3 cp eduops_backup.dump "s3://${BACKUP_BUCKET}/postgres/$(date +%F)/eduops_backup.dump" --sse aws:kms
   ```
2. Quarterly restore drill onto an isolated staging database:
   ```bash
   pg_restore --dbname="$STAGING_DIRECT_DATABASE_URL" --clean --if-exists eduops_backup.dump
   cd /Users/karthikk/school-automation/backend && npx prisma migrate deploy --schema=../database/prisma/schema.prisma
   ```
3. Run the tenant-isolation E2E suite against staging after every schema migration or restore drill.

## 3. Android Production & Preview Builds (EAS)

```bash
cd /Users/karthikk/school-automation/mobile
npx expo install --check
# Internal pilot APK
eas build --platform android --profile preview
# Google Play Store signed Android App Bundle (.aab)
EXPO_PUBLIC_API_URL=https://api.your-domain.in/api/v1 eas build --platform android --profile production
```

## 4. iOS Production Build (EAS / TestFlight)

Requires an active Apple Developer Program team & App Store Connect API key configured via `eas credentials`:

```bash
cd /Users/karthikk/school-automation/mobile
EXPO_PUBLIC_API_URL=https://api.your-domain.in/api/v1 eas build --platform ios --profile production
eas submit --platform ios --latest
```

## 5. Third-Party & Hardware Dependency Readiness

Integrations requiring merchant/institution keys remain explicitly `AWAITING_CREDENTIALS` until configured via environment variables or tenant integration settings:
- External LLM completions (`LLM_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`)
- Razorpay / payment gateway (`PAYMENT_WEBHOOK_SECRET_RAZORPAY`, merchant key)
- WhatsApp Business Cloud API & SMS DLT templates
- Campus Biometric/RFID terminals & bus GPS hardware trackers (device HMAC webhook ingest endpoints & simulators are built and tested)
