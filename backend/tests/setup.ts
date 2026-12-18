import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { ddb } from '../src/lib/db';

// Opt-in for lenient DynamoDB stand-ins that do not isolate concurrent transactions. Real DynamoDB (and DynamoDB Local)
// serialize them already, so this is off by default and the suite runs unchanged against the real thing.
if (process.env.SERIALIZE_TXN === '1') {
  let tail: Promise<unknown> = Promise.resolve();
  const original = ddb.send.bind(ddb) as (cmd: unknown) => Promise<unknown>;
  (ddb as { send: unknown }).send = (cmd: unknown) => {
    if (!(cmd instanceof TransactWriteCommand)) return original(cmd);
    const run = tail.then(() => original(cmd));
    tail = run.catch(() => undefined);
    return run;
  };
}
