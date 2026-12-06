export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'cloudflare:workers') {
    return {
      shortCircuit: true,
      url: 'data:text/javascript,export class WorkerEntrypoint {}',
    };
  }
  return nextResolve(specifier, context);
}
