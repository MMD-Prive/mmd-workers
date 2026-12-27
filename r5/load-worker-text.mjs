// Match the Worker Text-module imports when running the local mock under Node.
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';

const workerDirectory = new URL('./worker/', import.meta.url).href;
registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith(workerDirectory) && /\.(html|txt)$/.test(url)) {
      const contents = readFileSync(new URL(url), 'utf8');
      return {format:'module',source:'export default '+JSON.stringify(contents),shortCircuit:true};
    }
    return nextLoad(url, context);
  },
});
