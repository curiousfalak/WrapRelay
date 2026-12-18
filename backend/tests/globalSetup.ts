import { DynamoDBClient, ListTablesCommand } from '@aws-sdk/client-dynamodb';

const ATTEMPTS = 10;
const DELAY_MS = 1000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs once before the suite. Without DynamoDB Local every test fails with a bare ECONNREFUSED,
// so check the endpoint up front (retrying briefly, since a container needs a moment to start)
// and fail once with an actionable message instead.
export default async function setup(): Promise<void> {
  const endpoint = process.env.DYNAMODB_ENDPOINT ?? 'http://localhost:8000';
  const client = new DynamoDBClient({
    region: 'ap-south-1',
    endpoint,
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    maxAttempts: 1,
  });

  let reason = 'unknown error';
  try {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        await client.send(new ListTablesCommand({ Limit: 1 }), { abortSignal: AbortSignal.timeout(3000) });
        return;
      } catch (err) {
        reason = err instanceof Error ? err.message : String(err);
        if (attempt < ATTEMPTS) await sleep(DELAY_MS);
      }
    }
  } finally {
    client.destroy();
  }

  throw new Error(
    [
      `DynamoDB Local is not reachable at ${endpoint} (${reason}).`,
      'The backend tests run against DynamoDB Local, never real AWS. Start it with:',
      '  npm run db:up',
      'or without Docker:',
      '  java -Djava.library.path=./DynamoDBLocal_lib -jar DynamoDBLocal.jar -inMemory -sharedDb',
    ].join('\n'),
  );
}
