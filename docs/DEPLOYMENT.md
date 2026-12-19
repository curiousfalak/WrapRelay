# Deploying WrapRelay to AWS

Architecture: **Amplify Hosting** (React/Vite frontend) -> **API Gateway HTTP API** -> **Lambda** (Node 22, arm64) -> **DynamoDB** (4 tables, pay-per-request). Everything is defined in `backend/template.yaml` and `amplify.yml`. At demo scale this stays inside the AWS Free Tier.

## Prerequisites

- An AWS account and credentials configured locally (`aws configure`), with permission to create CloudFormation, Lambda, API Gateway, DynamoDB, IAM roles and CloudWatch log groups.
- [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) and Node.js 22+.
- Region used throughout: `ap-southeast-2` (Sydney). Change it in the `deploy:*` scripts in `backend/package.json` if you prefer another.

## 1. Deploy the backend

```bash
cd backend
npm ci
npm run deploy:demo    # sam build + sam deploy, DemoMode=true
```

`DemoMode=true` enables `POST /reset` and `POST /demo/expire-claim/{id}`, which the in-app Demo drawer uses. Without it those routes return 404.

Read the API URL from the stack outputs:

```bash
aws cloudformation describe-stacks --stack-name wraprelay --region ap-southeast-2 \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text
```

Seed the tables once (the same call the "Reset Demo Data" button makes):

```bash
curl -X POST <ApiUrl>/reset
curl <ApiUrl>/state      # should return hubs, shelters and claims
```

## 2. Deploy the frontend (Amplify Hosting)

1. Amplify console -> **Create new app** -> **GitHub** -> pick this repo and branch.
2. Tick **My app is a monorepo** and set the app root to `frontend`. `amplify.yml` already defines the build.
3. Under **Environment variables** add `VITE_API_URL` = the `ApiUrl` from step 1 (no trailing slash).
   Vite inlines this at **build** time, so set it before the first build, or redeploy after adding it. If it is missing, the site falls back to `localhost:3001` and cannot reach the API.
4. Save and deploy. Note the app URL (`https://<branch>.<id>.amplifyapp.com`).

## 3. Lock down CORS (recommended)

The template defaults `AllowedOrigin` to `*`. Once you have the Amplify URL:

```bash
cd backend
sam build && sam deploy --stack-name wraprelay --region ap-southeast-2 --resolve-s3 \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset \
  --parameter-overrides DemoMode=true AllowedOrigin=https://<branch>.<id>.amplifyapp.com
```

## 4. After the demo

```bash
# Pass the same AllowedOrigin so CORS stays locked to your Amplify domain
sam build && sam deploy --stack-name wraprelay --region ap-southeast-2 --resolve-s3 \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset \
  --parameter-overrides DemoMode=false AllowedOrigin=https://<branch>.<id>.amplifyapp.com
```

To remove everything: `sam delete --stack-name wraprelay --region ap-southeast-2`, then delete the Amplify app.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `sam build`: "Cannot find esbuild" | esbuild must be a **dependency** (not devDependency) of `backend`, and `CodeUri` must be `./`. Both are set in the repo; run `npm ci` in `backend` first. |
| Site shows "Cannot reach the API" | `VITE_API_URL` missing or wrong at build time, or CORS `AllowedOrigin` does not match the site's origin. |
| `POST /reset` returns 404 | Stack was deployed with `DemoMode=false`. Run `npm run deploy:demo`. |
| `npm test` fails with ECONNREFUSED :8000 | DynamoDB Local is not running. `npm run db:up`. Tests never touch real AWS. |
