export interface Logger {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export function createConsoleLogger({ verbose = false }: { verbose?: boolean } = {}): Logger {
  const write = (level: string, message: string): void => {
    process.stderr.write(`[${new Date().toISOString()}] ${level.padEnd(5)} ${message}\n`);
  };
  return {
    debug: (message) => {
      if (verbose) write('DEBUG', message);
    },
    info: (message) => write('INFO', message),
    warn: (message) => write('WARN', message),
    error: (message) => write('ERROR', message),
  };
}

export const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};
