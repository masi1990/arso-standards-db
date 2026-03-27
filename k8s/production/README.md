## Production Kubernetes manifests

Apply in order (example):

```bash
kubectl apply -f k8s/production/namespace.yaml
kubectl apply -n arso-prod -f k8s/production/configmap.yaml
kubectl apply -n arso-prod -f k8s/production/secrets.yaml
kubectl apply -n arso-prod -f k8s/production/postgres.yaml
kubectl apply -n arso-prod -f k8s/production/redis.yaml
kubectl apply -n arso-prod -f k8s/production/backend.yaml
kubectl apply -n arso-prod -f k8s/production/frontend.yaml
kubectl apply -n arso-prod -f k8s/production/network-policies.yaml
kubectl apply -n arso-prod -f k8s/production/pdb.yaml
kubectl apply -n arso-prod -f k8s/production/ingress.yaml
kubectl apply -n arso-prod -f k8s/production/service-monitor.yaml
```

Notes:
- Replace image references `arso/backend:latest` and `arso/frontend:latest` with your registry images.
- Update the Ingress host (`arso.example.com`) + TLS secret/issuer annotations for your environment.
- Secrets are a template; set real values before applying.

