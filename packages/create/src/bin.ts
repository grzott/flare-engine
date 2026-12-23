#!/usr/bin/env node
import { buildProgram } from './cli.js';

buildProgram()
  .parseAsync(process.argv)
  .catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    // scaffoldApp's errors carry the prefix already, for callers that use it without this bin.
    process.stderr.write(
      msg.startsWith('[flare-create] ') ? `${msg}\n` : `[flare-create] ${msg}\n`,
    );
    process.exit(1);
  });
