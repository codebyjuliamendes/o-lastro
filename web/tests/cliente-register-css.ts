// Hook de teste: imports de .css viram objeto vazio. Precisa ser o PRIMEIRO import do teste.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ModuleCliente = require('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
const loadCliente = ModuleCliente._load;
ModuleCliente._load = function (request: string, ...rest: unknown[]) {
  if (typeof request === 'string' && request.endsWith('.css')) return {};
  return loadCliente.call(this, request, ...rest);
};

export {};
