import type { APIGatewayProxyEventV2 } from 'aws-lambda';

export interface EventInput {
  method: string;
  routeKey: string;
  path: string;
  pathParameters?: Record<string, string> | undefined;
  headers?: Record<string, string> | undefined;
  body?: unknown;
}

export function makeEvent(input: EventInput): APIGatewayProxyEventV2 {
  const body = input.body === undefined ? undefined : typeof input.body === 'string' ? input.body : JSON.stringify(input.body);
  return {
    version: '2.0',
    routeKey: input.routeKey,
    rawPath: input.path,
    rawQueryString: '',
    headers: { 'content-type': 'application/json', ...(input.headers ?? {}) },
    pathParameters: input.pathParameters,
    body,
    isBase64Encoded: false,
    requestContext: { http: { method: input.method, path: input.path } },
  } as unknown as APIGatewayProxyEventV2;
}
