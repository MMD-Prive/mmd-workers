export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'cloudflare:workers') {
    return {
      shortCircuit: true,
      url: 'data:text/javascript,export class WorkerEntrypoint {}; export class DurableObject {}',
    };
  }
  return nextResolve(specifier, context);
}
