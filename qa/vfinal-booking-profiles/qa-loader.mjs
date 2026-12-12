import {registerHooks} from 'node:module';
registerHooks({resolve(specifier,context,next){
 if(specifier==='cloudflare:workers')return {shortCircuit:true,url:'data:text/javascript,export class WorkerEntrypoint{};export class DurableObject{}'};
 return next(specifier,context);
}});
globalThis.fetch = async () => { throw Error('Network disabled for fixture tests'); };
