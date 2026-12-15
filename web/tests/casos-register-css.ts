// Hook de teste: imports de .css viram objeto vazio (o bundler real injeta o CSS). Precisa ser o PRIMEIRO import do teste.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
const load = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  if (typeof request === 'string' && request.endsWith('.css')) return {};
  return load.call(this, request, ...rest);
};

export {};
