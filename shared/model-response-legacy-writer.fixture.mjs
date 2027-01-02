import {readFileSync} from 'node:fs';
// Exercise the actual writer in this checkout rather than a historical copy.
// Fail closed if the extraction boundaries change; never silently use stale code.
const source=readFileSync(new URL('../admin-worker/src/index.js',import.meta.url),'utf8');
const startMarker='async function handleModelSessionAction(req, env, webJob = null) {';
const endMarker='\nfunction schemaPatchError(';
const helpersStart=source.indexOf('const MODEL_COMPLETION_ACTIONS = ');
const helpersEnd=source.indexOf('async function resolveModelSessionContext(',helpersStart);
const start=source.indexOf(startMarker);
const end=source.indexOf(endMarker,start);
if(helpersStart<0||helpersEnd<0||start<0||end<0||source.indexOf(startMarker,start+1)!==-1) {
 throw new Error('Model response writer fixture boundaries changed; review current source');
}
export const legacyHandlerSource=source.slice(helpersStart,helpersEnd)+source.slice(start,end).trimEnd()+'\n';
