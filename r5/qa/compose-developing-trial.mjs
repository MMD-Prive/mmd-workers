// Apply to the existing v25 release only. No changes to the live profile or jobs API.
export function composeTrial(source) {
  const anchor='      const fold = await foldJobPage';
  if(source.split(anchor).length!==2 || !source.includes('return ownerReview.fetch') ||
      source.includes('trialRoute(')) throw Error('Unexpected QA release');
  return "import {trialRoute} from './developing-request.mjs';\n"+source.replace(anchor,
    "      const trial = await trialRoute(request,env,ctx,readSession,foldJobPage);\n      if (trial) return trial;\n"+anchor);
}
