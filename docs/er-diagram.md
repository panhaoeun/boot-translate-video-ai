# Entity Relationship Diagram

## Core Entities

```mermaid
erDiagram
  User ||--o{ Session : has
  User ||--o{ Organization : owns
  Organization ||--o{ Workspace : contains
  Organization ||--o{ Team : contains
  Workspace ||--o{ Project : contains
  Project ||--o{ Video : contains
  Project ||--o{ Translation : contains
  Project ||--o{ Timeline : has
  Project ||--o{ Job : has
  Video ||--o{ Asset : has
  Video ||--o{ Subtitle : has
  Translation ||--o{ Subtitle : generates
  Voice ||--o{ Translation : used_by
  User ||--o{ CreditLedger : has
  User ||--o{ ApiKey : has
  User ||--o{ AuditLog : creates
```

## Key Tables

| Table | Purpose |
|-------|---------|
| `users` | User accounts with role (USER/ADMIN) |
| `sessions` | Refresh token sessions |
| `organizations` | Top-level tenant |
| `workspaces` | Project grouping within org |
| `projects` | Video project container |
| `videos` | Video assets with processing status |
| `assets` | S3-stored files (original, proxy, audio, etc.) |
| `jobs` | Async job tracking with BullMQ |
| `translations` | Translation pipeline state |
| `subtitles` | Subtitle content and segments |
| `voices` | Voice library (cloned, designed, preset) |
| `timelines` | Versioned timeline JSON documents |
| `upload_sessions` | Chunked upload state |
| `credit_ledger` | Billing credit transactions |
| `audit_logs` | Admin audit trail |
| `api_keys` | Programmatic API access |
| `webhooks` | Event notification endpoints |

See `packages/database/prisma/schema.prisma` for full schema definition.
