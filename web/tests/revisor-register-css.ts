// Hook de teste: imports de .css viram objeto vazio. Precisa ser o PRIMEIRO import do teste.
/* eslint-disable @typescript-eslint/no-require-imports */
const RevModule = require('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
const revLoad = RevModule._load;
RevModule._load = function (request: string, ...rest: unknown[]) {
  if (typeof request === 'string' && request.endsWith('.css')) return {};
  return revLoad.call(this, request, ...rest);
};
export {};
