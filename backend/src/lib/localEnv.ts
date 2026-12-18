// Local-only defaults. Import this first in local entry points so db.ts targets DynamoDB Local, never a real AWS account.
process.env.DYNAMODB_ENDPOINT ||= 'http://localhost:8000';
process.env.DEMO_MODE ||= 'true';
process.env.AWS_REGION ||= 'ap-south-1';
process.env.AWS_ACCESS_KEY_ID = 'local';
process.env.AWS_SECRET_ACCESS_KEY = 'local';
delete process.env.AWS_SESSION_TOKEN;
delete process.env.AWS_PROFILE;
