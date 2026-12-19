import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand, type ScanCommandOutput } from '@aws-sdk/lib-dynamodb';

const endpoint = process.env.DYNAMODB_ENDPOINT;

const client = new DynamoDBClient({
  region: process.env.AWS_REGION ?? 'ap-southeast-2',
  ...(endpoint ? { endpoint } : {}),
});

export const ddb = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

export const dbClient = client;

export const TABLES = {
  hubs: process.env.HUBS_TABLE ?? 'Hubs',
  shelters: process.env.SHELTERS_TABLE ?? 'Shelters',
  claims: process.env.CLAIMS_TABLE ?? 'Claims',
  requests: process.env.REQUESTS_TABLE ?? 'Requests',
} as const;

export const INDEXES = {
  openNeeds: 'GSI_OpenNeeds',
  byShelter: 'GSI_ByShelter',
} as const;

export async function scanAll<T>(TableName: string): Promise<T[]> {
  const items: T[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res: ScanCommandOutput = await ddb.send(
      new ScanCommand({ TableName, ...(startKey ? { ExclusiveStartKey: startKey } : {}) }),
    );
    items.push(...((res.Items ?? []) as T[]));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return items;
}
