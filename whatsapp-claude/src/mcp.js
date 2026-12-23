#!/usr/bin/env node
// What Claude Desktop launches on a computer.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { call, ensureService } from './client.js';
import { buildMcpServer } from './mcp-server.js';

const server = buildMcpServer(async (name, args) => {
  await ensureService();
  return call(name, args);
});
await server.connect(new StdioServerTransport());
