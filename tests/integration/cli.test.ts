import { spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const PROJECT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TSX_CLI = path.join(PROJECT_DIR, 'node_modules/tsx/dist/cli.mjs');
const CLI_ENTRY = path.join(PROJECT_DIR, 'src/cli.ts');
const VALID_PAYLOAD = { high_risk_patients: ['DEMO002'], fever_patients: ['DEMO005'], data_quality_issues: [] };

interface CliResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

let workDir: string;

function cleanEnvironment(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('KSENSE_')),
  ) as NodeJS.ProcessEnv;
  return { ...environment, ...overrides };
}

function runCli(args: string[], environment: Record<string, string> = {}): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TSX_CLI, CLI_ENTRY, ...args], {
      cwd: workDir,
      env: cleanEnvironment(environment),
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (exitCode) => resolve({ exitCode, stdout, stderr }));
  });
}

function writeOutputFile(fileName: string, contents: string): void {
  mkdirSync(path.join(workDir, 'output'), { recursive: true });
  writeFileSync(path.join(workDir, 'output', fileName), contents);
}

function outputFiles(): string[] {
  const outputDir = path.join(workDir, 'output');
  return existsSync(outputDir) ? readdirSync(outputDir).sort() : [];
}

/** Local stand-in for the API. Every request body it receives is kept in `receivedBodies`. */
function startServer(body: unknown): Promise<{ server: Server; receivedBodies: string[] }> {
  const receivedBodies: string[] = [];
  const server = createServer((request, response) => {
    let requestBody = '';
    request.on('data', (chunk: Buffer) => (requestBody += chunk.toString()));
    request.on('end', () => {
      receivedBodies.push(requestBody);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, receivedBodies })));
}

function baseUrlOf(server: Server): string {
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
}

beforeEach(() => {
  workDir = mkdtempSync(path.join(tmpdir(), 'ksense-cli-'));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('cli', () => {
  it('rejects an unknown command with usage text, without needing an API key', async () => {
    const result = await runCli(['help']);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Unknown command "help"');
    expect(result.stderr).toContain('Usage:');
    expect(result.stderr).not.toContain('KSENSE_API_KEY');
  });

  it('reports an unreadable .env as a config error (exit 2), not a crash', async () => {
    mkdirSync(path.join(workDir, '.env'));
    const result = await runCli(['analyze']);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Could not read .env');
  });

  it('shows a dry run of the payload without needing an API key', async () => {
    writeOutputFile('submission.json', JSON.stringify(VALID_PAYLOAD));
    const result = await runCli(['submit']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('High-risk patients   (1): DEMO002');
    expect(result.stdout).toContain('Dry run: nothing was submitted');
  });

  it('accepts a submission.json saved with a UTF-8 byte-order mark (e.g. by Notepad)', async () => {
    writeOutputFile('submission.json', `\uFEFF${JSON.stringify(VALID_PAYLOAD)}`);
    const result = await runCli(['submit']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Dry run: nothing was submitted');
  });

  it('submits exactly the three lists, records the response, and never sends extra keys', async () => {
    writeOutputFile('submission.json', JSON.stringify({ ...VALID_PAYLOAD, note: 'hand-edited extra key' }));
    const { server, receivedBodies } = await startServer({ success: true, results: { score: 100 } });
    try {
      const result = await runCli(['submit', '--confirm'], {
        KSENSE_API_KEY: 'test-key',
        KSENSE_BASE_URL: baseUrlOf(server),
      });
      expect(result.exitCode).toBe(0);
      expect(receivedBodies).toHaveLength(1);
      expect(JSON.parse(receivedBodies[0]!)).toEqual(VALID_PAYLOAD);

      const records = outputFiles().filter((fileName) => fileName.startsWith('submission-result-'));
      expect(records).toHaveLength(1);
      const savedRecord = JSON.parse(readFileSync(path.join(workDir, 'output', records[0]!), 'utf8'));
      expect(savedRecord).toEqual({
        status: 'submitted',
        submitted: VALID_PAYLOAD,
        response: { success: true, results: { score: 100 } },
      });
    } finally {
      server.close();
    }
  });

  it('reports a corrupt submission.json clearly instead of a stack trace', async () => {
    writeOutputFile('submission.json', '{"high_risk_patients": ["DEMO0');
    const result = await runCli(['submit']);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('is not valid JSON in the expected shape');
    expect(result.stderr).not.toContain('SyntaxError');
  });

  it('refuses --confirm when an earlier submission is on record, unless --force is given', async () => {
    writeOutputFile('submission.json', JSON.stringify(VALID_PAYLOAD));
    writeOutputFile('submission-result-2026-01-01T00-00-00-000Z.json', '{"status":"submitted"}');
    const result = await runCli(['submit', '--confirm'], {
      KSENSE_API_KEY: 'test-key',
      KSENSE_BASE_URL: 'http://127.0.0.1:9/api',
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('an earlier attempt is on record');
    expect(outputFiles()).toEqual(['submission-result-2026-01-01T00-00-00-000Z.json', 'submission.json']);
  });

  it('records a failed submission attempt so it is not forgotten', async () => {
    writeOutputFile('submission.json', JSON.stringify(VALID_PAYLOAD));
    const result = await runCli(['submit', '--confirm'], {
      KSENSE_API_KEY: 'test-key',
      KSENSE_BASE_URL: 'http://127.0.0.1:9/api',
      KSENSE_TIMEOUT_MS: '2000',
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('The server may still have counted it as an attempt');
    const records = outputFiles().filter((fileName) => fileName.startsWith('submission-result-'));
    expect(records).toHaveLength(1);
  });

  it('keeps the real error and warning when the failed record cannot be written', async () => {
    if (process.getuid?.() === 0) return; // root ignores read-only files, so this cannot be simulated
    writeOutputFile('submission.json', JSON.stringify(VALID_PAYLOAD));
    let recordPath = '';
    const server = createServer((_request, response) => {
      // Lock the pending record before answering, so marking it "failed" will fail.
      const record = outputFiles().find((fileName) => fileName.startsWith('submission-result-'));
      recordPath = path.join(workDir, 'output', record!);
      chmodSync(recordPath, 0o444);
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end('{"error":"boom"}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const result = await runCli(['submit', '--confirm'], {
        KSENSE_API_KEY: 'test-key',
        KSENSE_BASE_URL: baseUrlOf(server),
      });
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('as failed (it still says "pending")');
      expect(result.stderr).toContain('The server may still have counted it as an attempt');
      expect(result.stderr).toContain('POST /submit-assessment failed (HTTP 500');
      expect(JSON.parse(readFileSync(recordPath, 'utf8')).status).toBe('pending');
    } finally {
      if (recordPath) chmodSync(recordPath, 0o644);
      server.close();
    }
  });

  it('still shows the score when a successful submission cannot be saved to its record', async () => {
    if (process.getuid?.() === 0) return; // root ignores read-only files, so this cannot be simulated
    writeOutputFile('submission.json', JSON.stringify(VALID_PAYLOAD));
    let recordPath = '';
    const server = createServer((_request, response) => {
      const record = outputFiles().find((fileName) => fileName.startsWith('submission-result-'));
      recordPath = path.join(workDir, 'output', record!);
      chmodSync(recordPath, 0o444);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"success":true,"results":{"score":100}}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const result = await runCli(['submit', '--confirm'], {
        KSENSE_API_KEY: 'test-key',
        KSENSE_BASE_URL: baseUrlOf(server),
      });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('"score": 100');
      expect(result.stderr).toContain('The submission SUCCEEDED');
      expect(result.stderr).toContain('Do not submit again');
    } finally {
      if (recordPath) chmodSync(recordPath, 0o644);
      server.close();
    }
  });

  it('removes old results when a new analyze run fails before producing any', async () => {
    writeOutputFile('submission.json', JSON.stringify(VALID_PAYLOAD));
    writeOutputFile('analysis.json', '{"generatedAt":"old run"}');
    const result = await runCli(['analyze'], {
      KSENSE_API_KEY: 'test-key',
      KSENSE_BASE_URL: 'http://127.0.0.1:9/api',
      KSENSE_MAX_RETRIES: '0',
      KSENSE_TIMEOUT_MS: '2000',
    });
    expect(result.exitCode).toBe(1);
    expect(outputFiles()).toEqual([]);
  });

  it('removes an old submission.json when a new analyze run is incomplete', async () => {
    writeOutputFile('submission.json', JSON.stringify(VALID_PAYLOAD));
    const { server } = await startServer({
      data: [{ patient_id: 'DEMO001', blood_pressure: '120/80', temperature: 98.6, age: 45 }],
      pagination: { page: 1, limit: 20, total: 5, totalPages: 1, hasNext: false },
    });
    try {
      const result = await runCli(['analyze'], {
        KSENSE_API_KEY: 'test-key',
        KSENSE_BASE_URL: baseUrlOf(server),
        KSENSE_MAX_RETRIES: '0',
      });
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('API reported 5 patients but 1 distinct patients were received');
      expect(outputFiles()).toEqual(['analysis.json']);
    } finally {
      server.close();
    }
  });
});
