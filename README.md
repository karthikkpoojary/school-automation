# School & College Automation Platform (India)

A production-oriented, multi-tenant SaaS mobile and backend operations platform implementing **141 documented automation opportunities** (47 Level 1, 57 Level 2, 37 Level 3) across Indian schools and colleges.

## Repository Structure

```text
/school-automation
├── /mobile                 # React Native + Expo + TypeScript + Expo Router + NativeWind
├── /backend                # NestJS Modular Monolith + BullMQ + Temporal Client + Prisma
├── /ai-services            # Python FastAPI + RAG (pgvector) + OCR + OR-Tools + ML + Speech
├── /database               # Prisma schema, migrations, SQL RLS policies, multi-tenant seed
├── /docs                   # Database, Security/DPDP, and Mobile UX architecture specs
├── /infrastructure         # Docker Compose, AWS Terraform, GitHub Actions CI/CD
├── /tests                  # Cross-service integration, tenant-isolation, k6 load & AI evals
├── REQUIREMENTS.md         # Verbatim 141-item research specification
├── ARCHITECTURE.md         # End-to-end system & workflow architecture
├── IMPLEMENTATION_PLAN.md  # 6-phase delivery plan
├── AUTOMATION_TRACKER.md   # Live completion checklist for all 141 workflows
├── API_DOCUMENTATION.md    # Versioned REST, Webhook & AI service contracts
└── .env.example            # Environment configuration placeholders
```

## Quick Start (Local Development)

### 1. Environment Setup
```bash
cp .env.example .env
```

### 2. Start Backing Infrastructure (PostgreSQL+pgvector, Redis, MinIO, Temporal)
Using Docker:
```bash
docker compose -f infrastructure/docker/docker-compose.yml up -d
```
Or locally via Homebrew on macOS (`postgresql@16`, `pgvector`, `redis`) configured to match `DATABASE_URL` and `REDIS_*` in `.env`.

### 3. Initialize Database & Demo Tenants
```bash
cd backend
npm install
npx prisma migrate deploy --schema=../database/prisma/schema.prisma
npx prisma db seed --schema=../database/prisma/schema.prisma
```
This creates two isolated demo institutions (**Vidya Bharati Public School** and **Navodaya Institute of Engineering & Technology**) with demo accounts across all 9 roles.

### 4. Start Backend API & Workers
```bash
cd backend
npm run start:dev
# Swagger / OpenAPI docs: http://localhost:4000/api/docs
```

### 5. Start Python AI & Solver Services
```bash
cd ai-services
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8001
```

### 6. Start Mobile Application (Android & iOS via Expo)
```bash
cd mobile
npm install
npx expo start
```

## Mobile Production Builds (Android & iOS)
- **Android (`.aab` / `.apk`):** `cd mobile && npx eas build --platform android --profile production`
- **iOS (`.ipa`):** `cd mobile && npx eas build --platform ios --profile production`

## Automated Testing
- **Backend Unit, API & Multi-Tenant Isolation Tests:** `cd backend && npm test`
- **AI Service Tests:** `cd ai-services && pytest`
- **Mobile Component & Navigation Tests:** `cd mobile && npm test`
