const { PassThrough } = require('stream');
const Docker = require('dockerode');

const docker = new Docker();
const MAX_LOG_BYTES = 5000;
const EXECUTION_TIMEOUT_MS = 5000;

async function executeSandbox({ code, language = 'javascript', testScript }) {
  if (language !== 'javascript') {
    throw new Error(`Unsupported language: ${language}`);
  }

  const startTime = Date.now();
  let container;
  let stream;
  let timeoutHandle;
  let timedOut = false;
  let totalBytes = 0;
  let logs = '';

  const appendChunk = (chunk) => {
    if (totalBytes >= MAX_LOG_BYTES) return;
    const remaining = MAX_LOG_BYTES - totalBytes;
    const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
    totalBytes += slice.length;
    logs += slice.toString('utf8');
  };

  try {
    container = await docker.createContainer({
      Image: 'node:20-alpine',
      Cmd: ['node', '-e', `${code}\n${testScript}`],
      NetworkDisabled: true,
      HostConfig: {
        Memory: 128 * 1024 * 1024,     // 128 MB RAM limit
        MemorySwap: 128 * 1024 * 1024, // Disable swap (strict 128 MB total cap)
        NanoCpus: 500000000,       // 0.5 CPU limit
        PidsLimit: 64,             // Fork-bomb protection
        NetworkMode: 'none',
        ReadonlyRootfs: true,
        Tmpfs: { '/tmp': 'rw,noexec,nosuid,size=16m' },
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
        AutoRemove: false
      },
      StopTimeout: 5
    });

    stream = await container.attach({ stream: true, stdout: true, stderr: true });
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    stdout.on('data', appendChunk);
    stderr.on('data', appendChunk);
    docker.modem.demuxStream(stream, stdout, stderr);

    const streamEnded = new Promise((resolve) => {
      stream.once('end', resolve);
      stream.once('close', resolve);
      stream.once('error', resolve);
    });

    await container.start();

    timeoutHandle = setTimeout(() => {
      timedOut = true;
      container.kill().catch(() => {});
    }, EXECUTION_TIMEOUT_MS);

    const data = await container.wait();
    clearTimeout(timeoutHandle);
    timeoutHandle = undefined;

    await Promise.race([
      streamEnded,
      new Promise((resolve) => setTimeout(resolve, 250))
    ]);

    const executionTime = Date.now() - startTime;
    const outputLogs = timedOut
      ? `${logs}\n[Execution timed out after ${EXECUTION_TIMEOUT_MS}ms]`.trim()
      : logs;

    return {
      passed: !timedOut && data.StatusCode === 0,
      logs: outputLogs,
      executionTime,
      timedOut
    };
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (stream && !stream.destroyed) stream.destroy();
    if (container) {
      await container.remove({ force: true }).catch(() => {});
    }
  }
}

module.exports = { executeSandbox };
