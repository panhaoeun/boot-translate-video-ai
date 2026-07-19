# Deployment Guide

## Docker Compose (Production Profile)

```bash
docker compose -f infra/compose/docker-compose.yml --profile app up -d
```

Services: `postgres`, `redis`, `api`, `web`, `workers`

## Environment Variables

See [env.md](env.md) for full list. Critical production vars:

- `JWT_SECRET` — strong random string
- `DATABASE_URL` — production PostgreSQL connection
- `REDIS_URL` — production Redis
- `CLOUDINARY_URL` or `CLOUDINARY_*` — Cloudinary API credentials (URL form preferred: `cloudinary://key:secret@cloud_name`)
- `CORS_ORIGINS` — production frontend URL

## Kubernetes (Phase 5)

Helm charts in `infra/k8s/`:

```bash
helm install voxstudio infra/k8s/voxstudio -f infra/k8s/values.prod.yaml
```

Features:
- HPA for API and workers
- Blue/green deployment via Argo Rollouts
- Persistent volumes for PostgreSQL

## Terraform (Phase 5)

Infrastructure in `infra/terraform/`:

```bash
cd infra/terraform
terraform init
terraform plan -var-file=prod.tfvars
terraform apply -var-file=prod.tfvars
```

Provisions: VPC, RDS PostgreSQL, ElastiCache Redis, S3 bucket, EKS cluster.

## Monitoring

Prometheus + Grafana + Loki configs in `infra/monitoring/`:

```bash
docker compose -f infra/monitoring/docker-compose.monitoring.yml up -d
```

- Prometheus scrapes `/metrics` from API
- Grafana dashboards for job throughput, API latency
- Loki collects structured JSON logs

## Health Checks

- API: `GET /health`
- Workers: Redis connection + queue depth
- Database: Prisma connection on startup

## Scaling

| Component | Strategy |
|-----------|----------|
| API | Horizontal (stateless), 2+ replicas |
| Workers | Scale by queue depth, GPU nodes for VoxCPM |
| PostgreSQL | Read replicas for analytics |
| Redis | Cluster mode for high throughput |
| Cloudinary | Built-in CDN + transformations |
