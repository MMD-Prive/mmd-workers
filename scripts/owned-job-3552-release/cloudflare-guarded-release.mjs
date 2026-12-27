// Generate auditable Cloudflare connector code. This module performs no network calls.
// Every mutation is a separately invoked, baseline-pinned operation; it never retries.
export function buildReleaseCode(plan, action = 'preflight', candidateVersion = '') {
  if (!['preflight', 'upload', 'promote', 'readback'].includes(action)) throw new Error('Unknown release action');
  if (!['payments-worker', 'member-pages-worker', 'member-dashboard-chat-worker'].includes(plan?.worker)) throw new Error('Unexpected worker');
  if (!/^[a-f0-9]{40}$/.test(plan?.commit || '')) throw new Error('A reviewed commit is required');
  if (!Number.isInteger(plan.pr) || plan.pr < 1) throw new Error('A reviewed PR is required');
  if (!Array.isArray(plan.baseline?.modules) || !Array.isArray(plan.candidateModules) || !Array.isArray(plan.patches)) throw new Error('Missing module contract');
  if (['promote', 'readback'].includes(action) && !/^[a-f0-9-]{36}$/.test(candidateVersion)) throw new Error('Uploaded candidate version is required');
  return `async()=>{return (${releaseInCloud.toString()})(${JSON.stringify(plan)},${JSON.stringify(action)},${JSON.stringify(candidateVersion)});}`;
}

async function releaseInCloud(plan, action, candidateVersion) {
  const path = '/accounts/' + accountId + '/workers/scripts/' + plan.worker;
  const encode = value => new TextEncoder().encode(value);
  const sha = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof value === 'string' ? encode(value) : value))).map(x => x.toString(16).padStart(2, '0')).join('');
  const canon = value => Array.isArray(value) ? value.map(canon) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canon(value[key])])) : value;
  const digest = value => sha(JSON.stringify(canon(value)));
  const sorted = (values, key) => [...values].sort((a, b) => String(a[key]) < String(b[key]) ? -1 : String(a[key]) > String(b[key]) ? 1 : 0);
  function config(settings) {
    const { annotations, ...value } = settings;
    value.bindings = sorted(value.bindings || [], 'name');
    if (value.tags) value.tags = [...value.tags].sort();
    if (value.tail_consumers) value.tail_consumers = sorted(value.tail_consumers, 'service');
    return value;
  }
  function handlers(resources) {
    return {
      handlers: [...(resources.script.handlers || [])].sort(),
      named_handlers: sorted((resources.script.named_handlers || []).map(item => ({ ...item, handlers: [...item.handlers].sort() })), 'name'),
    };
  }
  function parseModules(raw) {
    if (typeof raw !== 'string') throw new Error('Expected textual multipart modules');
    const boundary = raw.split('\r\n')[0];
    if (!boundary.startsWith('--')) throw new Error('Missing multipart boundary');
    const modules = [];
    for (const part of raw.split(boundary).slice(1)) {
      const split = part.indexOf('\r\n\r\n');
      if (split < 0) continue;
      const header = part.slice(0, split);
      const name = header.match(/name="([^"]+)"/)?.[1];
      if (!name) continue;
      const content_type = header.match(/Content-Type:\s*([^\r\n]+)/i)?.[1];
      if (!content_type || modules.some(module => module.name === name)) throw new Error('Invalid module inventory');
      modules.push({ name, content_type, content: part.slice(split + 4).replace(/\r\n$/, '') });
    }
    return sorted(modules, 'name');
  }
  async function inventory(modules) {
    return Promise.all(modules.map(async module => ({ name: module.name, content_type: module.content_type, bytes: encode(module.content).length, sha256: await sha(module.content) })));
  }
  function assertClosed(settings) {
    const bindings = settings.bindings || [];
    const global = bindings.find(binding => binding.name === 'OWNED_JOB_CHECKOUT_ENABLED');
    const pilot = bindings.find(binding => binding.name === 'OWNED_JOB_CHECKOUT_TEST_SCOPE');
    if (global && global.text !== 'false' && global.text !== '') throw new Error('Global checkout must remain disabled');
    if (pilot) throw new Error('Pilot binding must remain absent for this code-only release');
  }
  async function readState() {
    const [deployments, versions, settings, content, schedules, subdomain, routes] = await Promise.all([
      cloudflare.request({ method: 'GET', path: path + '/deployments', query: { per_page: 1 } }),
      cloudflare.request({ method: 'GET', path: path + '/versions', query: { per_page: 1 } }),
      cloudflare.request({ method: 'GET', path: path + '/settings' }),
      cloudflare.request({ method: 'GET', path: path + '/content/v2' }),
      cloudflare.request({ method: 'GET', path: path + '/schedules' }),
      cloudflare.request({ method: 'GET', path: path + '/subdomain' }),
      cloudflare.request({ method: 'GET', path: '/zones/' + plan.zone + '/workers/routes' }),
    ]);
    const deployment = deployments.result.deployments[0];
    const version = versions.result.items[0];
    if (!deployment || !version) throw new Error('Missing live version');
    const detail = await cloudflare.request({ method: 'GET', path: path + '/versions/' + version.id });
    const modules = parseModules(content);
    assertClosed(settings.result);
    return {
      deployment, version, settings: settings.result, resources: detail.result.resources, modules,
      inventory: await inventory(modules),
      settingsHash: await digest(config(settings.result)),
      bindingsHash: await digest(sorted(detail.result.resources.bindings || [], 'name')),
      runtimeHash: await digest(detail.result.resources.script_runtime),
      handlersHash: await digest(handlers(detail.result.resources)),
      schedulesHash: await digest(sorted(schedules.result.schedules || [], 'cron')),
      subdomainHash: await digest(subdomain.result),
      routesHash: await digest(sorted(routes.result.filter(route => route.script === plan.worker), 'id')),
    };
  }
  async function check(state, latestVersion, activeVersion, expectedModules, expectedDeployment) {
    if (state.version.id !== latestVersion) throw new Error('Latest uploaded version drift');
    if (state.deployment.versions.length !== 1 || state.deployment.versions[0].version_id !== activeVersion || state.deployment.versions[0].percentage !== 100) throw new Error('Active deployment drift');
    if (expectedDeployment && state.deployment.id !== expectedDeployment) throw new Error('Deployment ID drift');
    for (const key of ['settingsHash', 'bindingsHash', 'runtimeHash', 'handlersHash', 'schedulesHash', 'subdomainHash', 'routesHash']) {
      if (state[key] !== plan.baseline[key]) throw new Error('Preservation check failed: ' + key);
    }
    if (await digest(state.inventory) !== await digest(expectedModules)) throw new Error('Module inventory drift');
  }
  async function patchModules(modules) {
    const values = modules.map(module => ({ ...module }));
    for (const patch of plan.patches) {
      const module = values.find(item => item.name === patch.module);
      if (!module || await sha(module.content) !== patch.baseline_sha256) throw new Error('Patch baseline drift: ' + patch.module);
      const original = module.content;
      for (const edit of patch.edits) {
        if (!edit.before || !edit.after) throw new Error('Empty replacement is not allowed');
        const index = module.content.indexOf(edit.before);
        if (index < 0 || module.content.indexOf(edit.before, index + edit.before.length) !== -1) throw new Error('Patch preimage is not unique');
        module.content = module.content.slice(0, index) + edit.after + module.content.slice(index + edit.before.length);
      }
      if (await sha(module.content) !== patch.candidate_sha256) throw new Error('Candidate hash mismatch');
      let inverse = module.content;
      for (const edit of [...patch.edits].reverse()) {
        const index = inverse.indexOf(edit.after);
        if (index < 0 || inverse.indexOf(edit.after, index + edit.after.length) !== -1) throw new Error('Patch inverse is not unique');
        inverse = inverse.slice(0, index) + edit.before + inverse.slice(index + edit.after.length);
      }
      if (inverse !== original) throw new Error('Bytes outside patch were changed');
    }
    if (await digest(await inventory(values)) !== await digest(plan.candidateModules)) throw new Error('Candidate inventory mismatch');
    return values;
  }
  const state = await readState();
  if (action === 'readback') {
    await check(state, candidateVersion, candidateVersion, plan.candidateModules);
    return { worker: plan.worker, version: candidateVersion, deployment: state.deployment.id, percentage: 100, preserved: true, checkout_enabled: false, pilot_configured: false, modules: state.inventory };
  }
  if (action === 'promote') {
    await check(state, candidateVersion, plan.baseline.version, plan.candidateModules, plan.baseline.deployment);
    const promoted = await cloudflare.request({ method: 'POST', path: path + '/deployments', body: {
      strategy: 'percentage', versions: [{ version_id: candidateVersion, percentage: 100 }],
      annotations: { 'workers/message': 'Owner-approved #' + plan.pr + ': port #3552; customer checkout remains OFF; real two-LINE acceptance pending.' },
    } });
    return { worker: plan.worker, version: candidateVersion, deployment: promoted.result, next: 'readback' };
  }
  await check(state, plan.baseline.version, plan.baseline.version, plan.baseline.modules, plan.baseline.deployment);
  const modules = await patchModules(state.modules);
  if (action === 'preflight') return { worker: plan.worker, baseline: state.version.id, reviewed_commit: plan.commit, preserved: true, checkout_enabled: false, pilot_configured: false, candidate: await inventory(modules) };
  // Recheck the mutable latest-upload pointer before inheriting its bindings.
  const fresh = await readState();
  await check(fresh, plan.baseline.version, plan.baseline.version, plan.baseline.modules, plan.baseline.deployment);
  const metadata = {
    main_module: plan.mainModule,
    compatibility_date: state.settings.compatibility_date,
    compatibility_flags: state.settings.compatibility_flags || [],
    usage_model: state.settings.usage_model,
    bindings: state.settings.bindings.map(binding => ({ name: binding.name, type: 'inherit' })),
    annotations: {
      'workers/message': 'Owner-approved #' + plan.pr + ': exact-live #3552 overlay; checkout OFF; real LINE acceptance pending.',
      'workers/commit_sha': plan.commit,
      'workers/pull_request_number': String(plan.pr),
      'workers/pull_request_url': 'https://github.com/MMD-Prive/mmd-workers/pull/' + plan.pr,
      'workers/repository_url': 'https://github.com/MMD-Prive/mmd-workers',
    },
  };
  const body = new FormData();
  body.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  for (const module of modules) body.append(module.name, new Blob([module.content], { type: module.content_type }), module.name);
  const uploaded = await cloudflare.request({ method: 'POST', path: path + '/versions', query: { bindings_inherit: 'strict' }, body });
  return { worker: plan.worker, uploaded_version: uploaded.result.id, active_version: plan.baseline.version, promoted: false, next: 'verify candidate and promote separately' };
}
