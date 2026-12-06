import { describe, it, expect, vi, beforeEach } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/**
 * Verifies path + method + body/params shape for CRUD + module-specific action
 * tools in the Primary IPs module. Sibling files cover cross-cutting surfaces:
 *   - `change-protection.test.ts` — hetzner_change_primary_ip_protection
 *   - `list-actions.test.ts`      — hetzner_list_primary_ip_actions
 */

let mockRequest: ReturnType<typeof vi.fn>;

async function loadFreshServer(): Promise<{ McpServerCls: typeof McpServer }> {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.stubEnv('HETZNER_API_TOKEN', 'test-token');

  mockRequest = vi.fn().mockResolvedValue({ data: { primary_ip: { id: 1 } } });

  vi.doMock('axios', async (importOriginal) => {
    const actual = await importOriginal<typeof import('axios')>();
    return {
      ...actual,
      default: {
        ...actual.default,
        create: () => ({
          interceptors: { response: { use: vi.fn() } },
          request: mockRequest,
        }),
      },
    };
  });

  const { McpServer: Cls } = await import('@modelcontextprotocol/sdk/server/mcp.js');
  return { McpServerCls: Cls };
}

interface RegisteredToolEntry {
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}

async function callTool(server: McpServer, name: string, args: Record<string, unknown>): Promise<unknown> {
  const registry = (server as unknown as { _registeredTools: Record<string, RegisteredToolEntry> })._registeredTools;
  const entry = registry[name];
  if (!entry) throw new Error(`Tool not registered: ${name}`);
  return entry.handler(args);
}

function sentBody(): unknown {
  expect(mockRequest).toHaveBeenCalledTimes(1);
  return mockRequest.mock.calls[0][0].data;
}

async function setupServer(): Promise<McpServer> {
  const { McpServerCls } = await loadFreshServer();
  const { registerPrimaryIpTools } = await import('../../tools/primary-ips.js');
  const server = new McpServerCls({ name: 't', version: '0.0.0' });
  registerPrimaryIpTools(server);
  return server;
}

describe('Primary IPs tools — path, method, and body/params shape', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('hetzner_list_primary_ips: GET /primary_ips with filters + pagination', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_list_primary_ips', {
      name: 'web-ip',
      label_selector: 'env=prod',
      ip: '203.0.113.10',
      page: 1,
      per_page: 25,
    });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'GET',
      url: '/primary_ips',
      data: undefined,
      params: {
        name: 'web-ip',
        label_selector: 'env=prod',
        ip: '203.0.113.10',
        page: 1,
        per_page: 25,
      },
    });
  });

  it('hetzner_get_primary_ip: GET /primary_ips/{id}', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_get_primary_ip', { id: 456 });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'GET',
      url: '/primary_ips/456',
      data: undefined,
      params: undefined,
    });
  });

  it('hetzner_create_primary_ip: POST /primary_ips with location body', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_create_primary_ip', {
      type: 'ipv4',
      assignee_type: 'server',
      name: 'web-ip',
      location: 'fsn1',
      auto_delete: true,
      labels: { env: 'prod' },
    });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'POST',
      url: '/primary_ips',
      data: {
        type: 'ipv4',
        assignee_type: 'server',
        name: 'web-ip',
        location: 'fsn1',
        auto_delete: true,
        labels: { env: 'prod' },
      },
      params: undefined,
    });
  });

  it('hetzner_create_primary_ip: POST /primary_ips with assignee_id injects assignee_type "server" when omitted', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_create_primary_ip', {
      type: 'ipv4',
      name: 'web-ip',
      assignee_id: 4711,
    });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'POST',
      url: '/primary_ips',
      data: {
        type: 'ipv4',
        name: 'web-ip',
        assignee_id: 4711,
        assignee_type: 'server',
      },
      params: undefined,
    });
  });

  it('hetzner_create_primary_ip: POST /primary_ips with assignee_id and explicit assignee_type leaves it unchanged', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_create_primary_ip', {
      type: 'ipv4',
      name: 'web-ip',
      assignee_id: 4711,
      assignee_type: 'server',
    });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'POST',
      url: '/primary_ips',
      data: {
        type: 'ipv4',
        name: 'web-ip',
        assignee_id: 4711,
        assignee_type: 'server',
      },
      params: undefined,
    });
  });

  it('hetzner_update_primary_ip: PUT /primary_ips/{id} strips id from body', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_update_primary_ip', {
      id: 456,
      name: 'renamed',
      auto_delete: false,
      labels: { env: 'staging' },
    });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'PUT',
      url: '/primary_ips/456',
      data: { name: 'renamed', auto_delete: false, labels: { env: 'staging' } },
      params: undefined,
    });
  });

  it('hetzner_delete_primary_ip: DELETE /primary_ips/{id}', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_delete_primary_ip', { id: 456 });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'DELETE',
      url: '/primary_ips/456',
      data: undefined,
      params: undefined,
    });
  });

  it('hetzner_assign_primary_ip: POST /primary_ips/{id}/actions/assign with assignee body', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_assign_primary_ip', {
      id: 456,
      assignee_id: 4711,
      assignee_type: 'server',
    });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'POST',
      url: '/primary_ips/456/actions/assign',
      data: { assignee_id: 4711, assignee_type: 'server' },
      params: undefined,
    });
  });

  it('hetzner_unassign_primary_ip: POST /primary_ips/{id}/actions/unassign (no body)', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_unassign_primary_ip', { id: 456 });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'POST',
      url: '/primary_ips/456/actions/unassign',
      data: undefined,
      params: undefined,
    });
  });

  it('hetzner_change_primary_ip_rdns: POST /primary_ips/{id}/actions/change_dns_ptr with ip + dns_ptr', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_change_primary_ip_rdns', {
      id: 456,
      ip: '203.0.113.10',
      dns_ptr: 'web.example.com',
    });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'POST',
      url: '/primary_ips/456/actions/change_dns_ptr',
      data: { ip: '203.0.113.10', dns_ptr: 'web.example.com' },
      params: undefined,
    });
  });

  it('hetzner_change_primary_ip_rdns: POST with dns_ptr=null resets the entry', async () => {
    const server = await setupServer();
    await callTool(server, 'hetzner_change_primary_ip_rdns', {
      id: 456,
      ip: '203.0.113.10',
      dns_ptr: null,
    });
    expect(mockRequest).toHaveBeenCalledWith({
      method: 'POST',
      url: '/primary_ips/456/actions/change_dns_ptr',
      data: { ip: '203.0.113.10', dns_ptr: null },
      params: undefined,
    });
  });
});

describe('Primary IPs tools — create placement and assignment through MCP', () => {
  async function connect(split: 'full' | 'ips') {
    const { McpServerCls } = await loadFreshServer();
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { ALL_REGISTRARS, SPLITS } = await import('../../splits.js');
    const server = new McpServerCls({ name: 'test', version: '0.0.0' });
    for (const register of split === 'full' ? ALL_REGISTRARS : SPLITS.ips.registrars) register(server);
    const client = new Client({ name: 'test-client', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return { client, close: async () => { await client.close(); await server.close(); } };
  }

  async function create(args: Record<string, unknown>) {
    const { client, close } = await connect('ips');
    try {
      return await client.callTool({ name: 'hetzner_create_primary_ip', arguments: { type: 'ipv4', name: 'web-ip', ...args } });
    } finally {
      await close();
    }
  }

  it.each(['full', 'ips'] as const)('advertises location name or ID and both assignee types in the %s registration', async (split) => {
    const { client, close } = await connect(split);
    try {
      const tools = (await client.listTools()).tools;
      const createSchema = tools.find((entry) => entry.name === 'hetzner_create_primary_ip')!.inputSchema;
      const assignSchema = tools.find((entry) => entry.name === 'hetzner_assign_primary_ip')!.inputSchema;
      expect(createSchema.required).toEqual(['type', 'name']);

      const location = createSchema.properties!.location as { description?: string; anyOf: Record<string, unknown>[] };
      expect(location.description).toContain('numeric ID');
      expect(location.anyOf).toHaveLength(2);
      expect(location.anyOf[0]).toMatchObject({ type: 'string' });
      expect(location.anyOf[1]).toMatchObject({ type: 'integer', exclusiveMinimum: 0, maximum: Number.MAX_SAFE_INTEGER });

      const assigneeType = createSchema.properties!.assignee_type as { enum: string[]; description?: string };
      expect(assigneeType.enum).toEqual(['server', 'unassigned']);
      expect(assigneeType.description).not.toMatch(/2026-08-01/);

      expect(assignSchema.required).toEqual(['id', 'assignee_id', 'assignee_type']);
      expect((assignSchema.properties!.assignee_type as { const?: string }).const).toBe('server');
    } finally {
      await close();
    }
  });

  it.each([
    ['a numeric location ID', { location: 42 }, { location: 42 }],
    ['a location name', { location: 'fsn1' }, { location: 'fsn1' }],
    ['explicit "unassigned" at a numeric location', { location: 42, assignee_type: 'unassigned' }, { location: 42 }],
    ['explicit "unassigned" at a named location', { location: 'fsn1', assignee_type: 'unassigned' }, { location: 'fsn1' }],
    ['assignee_id without a type', { assignee_id: 4711 }, { assignee_id: 4711, assignee_type: 'server' }],
    ['assignee_id with "server"', { assignee_id: 4711, assignee_type: 'server' }, { assignee_id: 4711, assignee_type: 'server' }],
    ['"server" at a location without assignee_id', { location: 'fsn1', assignee_type: 'server' }, { location: 'fsn1', assignee_type: 'server' }],
  ])('sends %s', async (_label, args, expected) => {
    const result = await create(args);
    expect(result.isError).toBeFalsy();
    expect(sentBody()).toStrictEqual({ type: 'ipv4', name: 'web-ip', ...expected });
    expect(mockRequest.mock.calls[0][0]).toMatchObject({ method: 'POST', url: '/primary_ips' });
  });

  it.each([
    ['location 0', { location: 0 }],
    ['a negative location', { location: -1 }],
    ['a fractional location', { location: 1.5 }],
    ['a location above the safe integer range', { location: Number.MAX_SAFE_INTEGER + 1 }],
    ['an unknown assignee type', { location: 'fsn1', assignee_type: 'load_balancer' }],
    ['"unassigned" with assignee_id', { assignee_id: 4711, assignee_type: 'unassigned' }],
    ['"unassigned" with location and assignee_id', { location: 'fsn1', assignee_id: 4711, assignee_type: 'unassigned' }],
    ['"unassigned" without location', { assignee_type: 'unassigned' }],
  ])('rejects %s before any request', async (_label, args) => {
    const result = await create(args);
    expect(result.isError).toBe(true);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('keeps the assign action server-only', async () => {
    const { client, close } = await connect('ips');
    try {
      const rejected = await client.callTool({
        name: 'hetzner_assign_primary_ip',
        arguments: { id: 456, assignee_id: 4711, assignee_type: 'unassigned' },
      });
      expect(rejected.isError).toBe(true);
      expect(mockRequest).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });
});
