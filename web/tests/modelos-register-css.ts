// Hook de teste: imports de .css viram objeto vazio. Precisa ser o PRIMEIRO import do teste.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ModuleRef = require('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
const originalLoad = ModuleRef._load;
ModuleRef._load = function (request: string, ...rest: unknown[]) {
  if (typeof request === 'string' && request.endsWith('.css')) return {};
  return originalLoad.call(this, request, ...rest);
};
export {};
