import { setupServer } from 'msw/node';
import { handlers } from './handlers';

/**
 * Node-side MSW server for integration tests. Tests own the lifecycle:
 *
 *   beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
 *   afterEach(() => server.resetHandlers());
 *   afterAll(() => server.close());
 *
 * Browser-side MSW worker (for Playwright E2E) is wired in Plan 02-03.
 */
export const server = setupServer(...handlers);
