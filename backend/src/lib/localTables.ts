import { CreateTableCommand, ResourceInUseException, type CreateTableCommandInput } from '@aws-sdk/client-dynamodb';
import { dbClient, INDEXES, TABLES } from './db';

const s = (AttributeName: string) => ({ AttributeName, AttributeType: 'S' as const });
const key = (AttributeName: string, KeyType: 'HASH' | 'RANGE') => ({ AttributeName, KeyType });

const DEFINITIONS: CreateTableCommandInput[] = [
  {
    TableName: TABLES.hubs,
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [s('hubId'), s('itemType')],
    KeySchema: [key('hubId', 'HASH'), key('itemType', 'RANGE')],
  },
  {
    TableName: TABLES.shelters,
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [s('shelterId'), s('itemType'), s('cityItemPk')],
    KeySchema: [key('shelterId', 'HASH'), key('itemType', 'RANGE')],
    GlobalSecondaryIndexes: [
      {
        IndexName: INDEXES.openNeeds,
        KeySchema: [key('cityItemPk', 'HASH'), key('shelterId', 'RANGE')],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
  },
  {
    TableName: TABLES.claims,
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [s('claimId'), s('shelterId'), s('itemTypeStatus')],
    KeySchema: [key('claimId', 'HASH')],
    GlobalSecondaryIndexes: [
      {
        IndexName: INDEXES.byShelter,
        KeySchema: [key('shelterId', 'HASH'), key('itemTypeStatus', 'RANGE')],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
  },
  {
    TableName: TABLES.requests,
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [s('requestKey')],
    KeySchema: [key('requestKey', 'HASH')],
  },
];

export async function ensureTables(): Promise<void> {
  if (!process.env.DYNAMODB_ENDPOINT) {
    throw new Error('ensureTables only runs against DynamoDB Local. Set DYNAMODB_ENDPOINT; AWS tables are created by SAM.');
  }
  for (const def of DEFINITIONS) {
    try {
      await dbClient.send(new CreateTableCommand(def));
    } catch (err) {
      if (!(err instanceof ResourceInUseException)) throw err;
    }
  }
}
