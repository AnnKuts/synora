#!/usr/bin/env node
import { runCli } from './cli/cli.js';
import { processOutput } from './cli/process-output.js';

process.exitCode = await runCli(
  process.argv.slice(2),
  processOutput(process.stdout, process.stderr),
);
